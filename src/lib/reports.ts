// Phase 5B: báo cáo. Data is read from existing tables (database rules decide what each person sees) and added up
// here; the adding up is pure and unit tested. Report date of a vehicle = its delivery time (Vietnam day);
// a vehicle not delivered yet counts on its booking date. Cancelled bookings / vehicles are left out.
import { canSeeBuyPrice } from './rates'
import { isOffline, needSpan, offlineSpans } from './offlineData'
import { supabase } from './supabase'
import { addDays, splitVn, vnDayStart } from './time'
import { weekStart } from './calendar'
import { KINDS, KIND_LABEL, MAIN_KINDS } from './reminders'
import type { ReminderKind } from './database.types'

export type Period = 'day' | 'week' | 'month'
export const PERIOD_LABEL: Record<Period, string> = { day: 'Ngày', week: 'Tuần', month: 'Tháng' }

export interface RUnit {
  id: string; bookingId: string; bookingCode: string; day: string; customer: string; supplier: string; route: string
  delivered: boolean; sell: number | null; buy: number | null
}

/** Key of the period a day ("YYYY-MM-DD") falls in; label for the table */
export function periodKey(p: Period, day: string): string {
  return p === 'day' ? day : p === 'week' ? weekStart(day) : day.slice(0, 7)
}
export function periodLabel(p: Period, key: string): string {
  const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
  if (p === 'month') return `${key.slice(5, 7)}/${key.slice(0, 4)}`
  if (p === 'week') return `${dmy(key).slice(0, 5)} – ${dmy(addDays(key, 6))}`
  return dmy(key)
}

/** Mọi kỳ từ ngày đầu đến ngày cuối, kể cả kỳ không có hàng (cho biểu đồ) */
export function periodsBetween(p: Period, from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) { const k = periodKey(p, d); if (out[out.length - 1] !== k) out.push(k) }
  return out
}

export interface VolumeRow { key: string; label: string; bookings: number; units: number }
/** Bookings (distinct) and vehicles per group, biggest first (periods: in time order) */
export function volumeBy(units: RUnit[], keyOf: (u: RUnit) => string, labelOf: (k: string) => string = (k) => k, timeOrder = false): VolumeRow[] {
  const m = new Map<string, { b: Set<string>; n: number }>()
  for (const u of units) {
    const k = keyOf(u) || '(chưa có)'
    const x = m.get(k) ?? { b: new Set<string>(), n: 0 }
    x.b.add(u.bookingId); x.n++
    m.set(k, x)
  }
  const rows = [...m].map(([key, x]) => ({ key, label: labelOf(key), bookings: x.b.size, units: x.n }))
  return timeOrder ? rows.sort((a, b) => a.key.localeCompare(b.key)) : rows.sort((a, b) => b.units - a.units || a.label.localeCompare(b.label, 'vi'))
}

export interface MoneyRow { key: string; label: string; units: number; sell: number; buy: number; profit: number; missing: number }
/** Selling / buying / profit per group; vehicles without both prices are counted in "missing" and left out of money */
export function moneyBy(units: RUnit[], keyOf: (u: RUnit) => string, labelOf: (k: string) => string = (k) => k, timeOrder = false): MoneyRow[] {
  const m = new Map<string, MoneyRow>()
  for (const u of units) {
    const k = keyOf(u) || '(chưa có)'
    const x = m.get(k) ?? { key: k, label: labelOf(k), units: 0, sell: 0, buy: 0, profit: 0, missing: 0 }
    x.units++
    if (u.sell === null || u.buy === null) x.missing++
    else { x.sell += u.sell; x.buy += u.buy; x.profit += u.sell - u.buy }
    m.set(k, x)
  }
  const rows = [...m.values()]
  return timeOrder ? rows.sort((a, b) => a.key.localeCompare(b.key)) : rows.sort((a, b) => b.sell - a.sell || a.label.localeCompare(b.label, 'vi'))
}

export interface BrotexCont { unitId: string; bookingCode: string; containerNo: string | null; day: string; anchorDays: number | null }
export interface BrotexRow { key: string; label: string; conts: number; avgDays: number; maxDays: number; longest: string }
export function brotexBy(conts: BrotexCont[], p: Period): BrotexRow[] {
  const m = new Map<string, BrotexCont[]>()
  for (const c of conts) { const k = periodKey(p, c.day); m.set(k, [...(m.get(k) ?? []), c]) }
  return [...m].sort((a, b) => a[0].localeCompare(b[0])).map(([key, list]) => {
    const withDays = list.filter((c) => c.anchorDays !== null)
    const max = withDays.reduce<BrotexCont | null>((best, c) => (!best || c.anchorDays! > best.anchorDays! ? c : best), null)
    return {
      key, label: periodLabel(p, key), conts: list.length,
      avgDays: withDays.length ? Math.round((withDays.reduce((s, c) => s + c.anchorDays!, 0) / withDays.length) * 10) / 10 : 0,
      maxDays: max?.anchorDays ?? 0, longest: max && max.anchorDays! > 0 ? `${max.containerNo ?? '?'} (${max.bookingCode})` : '',
    }
  })
}

export interface RRem { kind: string; status: string; due: string; completedAt: string | null }
export interface OnTimeRow { kind: string; label: string; total: number; late: number; onTimePct: number }
/** Late = completed after the Deadline, or still open after it. Cancelled reminders are left out. */
export function isLate(r: RRem, now = Date.now()): boolean {
  if (r.status === 'done') return !!r.completedAt && Date.parse(r.completedAt) > Date.parse(r.due)
  return r.status === 'open' && Date.parse(r.due) < now
}
const pct = (total: number, late: number) => (total ? Math.round(((total - late) / total) * 100) : 0)
/** One row per reminder type (full name, main types first) + "Tổng cộng" last */
export function onTimeByKind(rems: RRem[], now = Date.now()): OnTimeRow[] {
  const m = new Map<string, { total: number; late: number }>()
  for (const r of rems) {
    if (r.status === 'cancelled') continue
    const x = m.get(r.kind) ?? { total: 0, late: 0 }
    x.total++
    if (isLate(r, now)) x.late++
    m.set(r.kind, x)
  }
  const order = [...MAIN_KINDS, ...KINDS.filter((k) => !MAIN_KINDS.includes(k))] as string[]
  const rows = [...m].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
    .map(([kind, x]) => ({ kind, label: KIND_LABEL[kind as ReminderKind] ?? kind, total: x.total, late: x.late, onTimePct: pct(x.total, x.late) }))
  const total = rows.reduce((s, r) => s + r.total, 0), late = rows.reduce((s, r) => s + r.late, 0)
  return rows.length ? [...rows, { kind: 'all', label: 'Tổng cộng', total, late, onTimePct: pct(total, late) }] : []
}

// ---------- Data access ---------------------------------------------------------

type UJ = {
  id: string; booking_id: string; status: string; delivery_at: string | null; delivered_at?: string | null; sell_price?: number | null
  bookings: { booking_code: string; booking_date: string; customer_name: string; supplier_name: string | null; pickup_location: string | null; delivery_location: string | null; status: string }
}
const U_COLS = 'id, booking_id, status, delivery_at, delivered_at, sell_price, bookings!inner(booking_code, booking_date, customer_name, supplier_name, pickup_location, delivery_location, status)'

/** Vehicles of [from, to] (report date), with prices when the person may see buy prices */
export async function loadReportUnits(orgId: string, from: string, to: string, withBuy = true): Promise<{ units: RUnit[]; money: boolean }> {
  const s = offlineSpans().report
  if (isOffline() && (from !== s.from || to !== s.to)) {
    needSpan(s, from, to)
    const w = await loadReportUnits(orgId, s.from, s.to)
    return { units: w.units.filter((u) => u.day >= from && u.day <= to), money: false } // tiền / lãi không giữ trên máy
  }
  const start = vnDayStart(from), end = vnDayStart(addDays(to, 1))
  const [a, b, money] = await Promise.all([
    // Dang 22/12: ngày giao thực tế nếu đã giao, chưa có thì ngày giao kế hoạch
    supabase.from('booking_units').select(U_COLS).eq('org_id', orgId)
      .or(`and(delivered_at.gte.${start},delivered_at.lt.${end}),and(delivered_at.is.null,delivery_at.gte.${start},delivery_at.lt.${end})`)
      .neq('bookings.status', 'Cancelled').limit(10000),
    supabase.from('booking_units').select(U_COLS).eq('org_id', orgId).is('delivery_at', null).is('delivered_at', null)
      .gte('bookings.booking_date', from).lte('bookings.booking_date', to).neq('bookings.status', 'Cancelled').limit(10000),
    isOffline() || !withBuy ? false : canSeeBuyPrice(orgId).catch(() => false),
  ])
  if (a.error) throw a.error
  if (b.error) throw b.error
  const rows = ([...(a.data ?? []), ...(b.data ?? [])] as unknown as UJ[]).filter((u) => u.status !== 'Cancelled')
  const buy = new Map<string, number>()
  if (money && rows.length) {
    for (let i = 0; i < rows.length; i += 300) {
      const ids = rows.slice(i, i + 300).map((u) => u.id)
      const { data, error } = await supabase.from('unit_buy_prices' as never).select('unit_id, buy_price').in('unit_id', ids)
      if (error) throw error
      for (const p of (data ?? []) as { unit_id: string; buy_price: number | null }[]) {
        if (p.buy_price !== null) buy.set(p.unit_id, (buy.get(p.unit_id) ?? 0) + Number(p.buy_price))
      }
    }
  }
  const units = rows.map((u) => ({
    id: u.id, bookingId: u.booking_id, bookingCode: u.bookings.booking_code,
    day: (u.delivered_at ?? u.delivery_at) ? splitVn((u.delivered_at ?? u.delivery_at) as string).date : u.bookings.booking_date,
    customer: u.bookings.customer_name, supplier: u.bookings.supplier_name ?? '',
    route: [u.bookings.pickup_location, u.bookings.delivery_location].filter(Boolean).join(' → '),
    delivered: !!u.delivered_at || ['Delivered', 'Completed'].includes(u.status), sell: u.sell_price === null || u.sell_price === undefined ? null : Number(u.sell_price),
    buy: buy.has(u.id) ? buy.get(u.id)! : null,
  }))
  return { units, money: !!money }
}

/** Brotex containers delivered (else packed) in [from, to] */
export async function loadBrotexConts(orgId: string, from: string, to: string): Promise<BrotexCont[]> {
  const { data, error } = await supabase.from('brotex_containers_v' as never)
    .select('unit_id, booking_code, container_no, packed_at, delivered_at, anchor_days').eq('org_id', orgId).limit(10000)
  if (error) throw error
  return ((data ?? []) as { unit_id: string; booking_code: string; container_no: string | null; packed_at: string | null; delivered_at: string | null; anchor_days: number | null }[])
    .map((c) => ({ unitId: c.unit_id, bookingCode: c.booking_code, containerNo: c.container_no, anchorDays: c.anchor_days,
      day: c.delivered_at ? splitVn(c.delivered_at).date : c.packed_at ? splitVn(c.packed_at).date : '' }))
    .filter((c) => c.day >= from && c.day <= to)
}

export async function loadReportReminders(orgId: string, from: string, to: string): Promise<RRem[]> {
  const s = offlineSpans().report
  if (isOffline() && (from !== s.from || to !== s.to)) {
    needSpan(s, from, to)
    return (await loadReportReminders(orgId, s.from, s.to)).filter((r) => { const d = splitVn(r.due).date; return d >= from && d <= to })
  }
  const { data, error } = await supabase.from('reminders').select('kind, status, due_at, completed_at').eq('org_id', orgId)
    .gte('due_at', vnDayStart(from)).lt('due_at', vnDayStart(addDays(to, 1))).limit(10000)
  if (error) throw error
  return (data ?? []).map((r) => ({ kind: r.kind, status: r.status, due: r.due_at!, completedAt: r.completed_at }))
}

/** One sheet per table, as shown */
export async function exportReportExcel(fileName: string, tables: { name: string; header: string[]; rows: (string | number)[][] }[]) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Logistics Assistant'
  for (const t of tables) {
    const ws = wb.addWorksheet(t.name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] })
    ws.addRow(t.header)
    t.rows.forEach((r) => ws.addRow(r))
    ws.getRow(1).font = { bold: true }
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF4' } }
    t.header.forEach((h, i) => { ws.getColumn(i + 1).width = i === 0 ? 30 : Math.max(12, h.length + 2) })
  }
  const buf = await wb.xlsx.writeBuffer()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
