// Booking đang mở trên laptop (sổ ngay trong bảng) và New Booking: cùng một khuôn.
// Đầu booking + 4 thẻ hồ sơ. Chỗ đang sửa giữ ở edits / head / news cho tới khi máy chủ xác nhận đã lưu.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useOrg } from '../../lib/auth'
import { addUnits, blankHead, blankVals, checkUnit, createBooking, headOf, saveHead, saveUnitCard, stageOf, valsOf, type Head, type SaveCtx, type UnitVals } from '../../lib/boardSave'
import { getBooking, getHistory, setBookingNote, setBookingStatus, syncBookingStatus, updateBooking, updateUnit, vehicleMix, type Booking, type BookingUnit } from '../../lib/bookings'
import { loadBookingBrotex, setStage, type BrotexContainer, type UnitTrip } from '../../lib/brotex'
import type { AuditLogRow, ContStage } from '../../lib/database.types'
import type { Driver } from '../../lib/drivers'
import { historyRows } from '../../lib/history'
import { useOnline } from '../../lib/hooks'
import { typeLabel } from '../../lib/labels'
import type { MasterItem, MasterLists } from '../../lib/master'
import { useNotifications } from '../../lib/notifications'
import { loadBookingFees, type PortFee } from '../../lib/portFees'
import { canSeeUnitBuyPrices, loadUnitBuyPrices, type UnitBuyPrice } from '../../lib/pricing'
import { loadBookingReminders, type ReminderItem } from '../../lib/reminders'
import { errorText, supabase } from '../../lib/supabase'
import { vnToday } from '../../lib/time'
import { useToast } from '../toast'
import { ErrorBox, Loading } from '../ui'
import HeadCard from './HeadCard'
import UnitCard from './UnitCard'
import { FeesTab, OtherTab, RemindersTab } from './tabs'

interface Data { booking: Booking; units: BookingUnit[]; trips: UnitTrip[]; conts: BrotexContainer[] }
interface NewUnit { key: number; v: UnitVals; touched: boolean }
type Tab = 'xe' | 'phi' | 'nhac' | 'khac'
let nextKey = 1

export interface OpenProps {
  /** null = New Booking */
  id: string | null
  master: MasterLists; drivers: Driver[]; has21: boolean
  startEdit: boolean
  onClose: () => void
  onCreated: (id: string) => void
  /** đã lưu gì đó: tải lại bảng, danh mục */
  onChanged: () => void
  onDirty: (d: boolean) => void
}

export default function OpenBooking({ id, master, drivers, has21, startEdit, onClose, onCreated, onChanged, onDirty }: OpenProps) {
  const org = useOrg()
  const toast = useToast()
  const online = useOnline()
  const { tick } = useNotifications()
  const readOnly = !org.canEdit
  const isNew = id === null
  const [data, setData] = useState<Data | null>(null)
  const [hist, setHist] = useState<{ logs: AuditLogRow[]; users: Map<string, string> } | null>(null)
  const [rem, setRem] = useState<ReminderItem[]>([])
  const [fees, setFees] = useState<PortFee[]>([])
  const [missing, setMissing] = useState(false)
  const [buy, setBuy] = useState<UnitBuyPrice[]>([])
  const [canSeeBuy, setCanSeeBuy] = useState(false)
  const [creator, setCreator] = useState('')
  const [tab, setTab] = useState<Tab>('xe')
  const [head, setHead] = useState<Head | null>(() => (isNew ? blankHead() : null))
  const [edits, setEdits] = useState<Record<string, Partial<UnitVals>>>({})
  const [news, setNews] = useState<NewUnit[]>(() => (isNew ? [{ key: nextKey++, v: blankVals(), touched: false }] : []))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const started = useRef(false)

  const load = useCallback(async () => {
    if (!id) return
    const [d, x] = await Promise.all([getBooking(id), loadBookingBrotex(id)])
    const booking = org.canEdit && navigator.onLine ? await syncBookingStatus(d.booking, d.units) : d.booking
    setData({ booking, units: d.units, trips: x.trips, conts: x.containers })
    if (!started.current) {
      started.current = true
      if (startEdit && org.canEdit) setHead(headOf(booking))
      // Booking cũ chưa nhập xe nào: hiện sẵn đủ số thẻ xe để điền
      if (!d.units.length) setNews(Array.from({ length: Math.min(20, Math.max(1, booking.unit_count || 1)) }, () => ({ key: nextKey++, touched: false,
        v: blankVals({ vehicle_type: booking.vehicle_type ?? '', pickup_at: booking.transport_at, cutoff_at: booking.cutoff_at, empty_return_at: booking.empty_return_at, order_expiry_at: booking.order_expiry_at }) })))
    }
    // Phần phụ: lỗi ở đây không chặn việc xem / sửa xe
    getHistory(id).then(setHist).catch(() => {})
    loadBookingReminders(id).then(setRem).catch(() => {})
    loadUnitBuyPrices(id).then(setBuy).catch(() => {})
  }, [id, org.canEdit, startEdit])
  useEffect(() => { load().catch((e) => setError(errorText(e))) }, [load])
  useEffect(() => {
    if (!id) return
    loadBookingFees(id).then((r) => { setFees([...r.rows].reverse()); setMissing(r.missing) }).catch(() => {})
    canSeeUnitBuyPrices(org.orgId).then(setCanSeeBuy).catch(() => {})
  }, [id, org.orgId])
  const loadRem = useCallback(() => { if (id) loadBookingReminders(id).then(setRem).catch(() => {}) }, [id])
  useEffect(() => { if (tick > 1) loadRem() }, [tick, loadRem])
  const by = data?.booking.created_by
  useEffect(() => {
    if (by) supabase.from('profiles').select('full_name, email').eq('id', by).maybeSingle().then(({ data: p }) => setCreator(p?.full_name || p?.email || '—'))
  }, [by])

  const b = data?.booking ?? null
  const units = useMemo(() => data?.units ?? [], [data])
  const h = head ?? (b ? headOf(b) : blankHead())
  const cust = master.customer.find((x) => x.name.trim().toLowerCase() === h.customer_name.trim().toLowerCase()) as (MasterItem & { flow?: string }) | undefined
  const brxCustomer = cust?.flow === 'brotex_cotton'
  // Luật của database: luồng Brotex = khách Brotex + loại hình Nội địa
  const brotex = head ? brxCustomer && h.transport_type === 'Domestic' : (data?.conts.length ?? 0) > 0 || (brxCustomer && h.transport_type === 'Domestic')
  const ctx: SaveCtx = { orgId: org.orgId, master, drivers, brotex, has21 }

  const merged = units.map((u) => ({ u, v: { ...valsOf(u, b!, data!.trips), ...edits[u.id] } as UnitVals }))
  const headDirty = !!head && JSON.stringify(head) !== JSON.stringify(b ? headOf(b) : { ...blankHead(), booking_date: head.booking_date })
  const dirty = headDirty || Object.keys(edits).length > 0 || news.some((n) => n.touched)
  useEffect(() => { onDirty(dirty) }, [dirty, onDirty])

  const all = [...merged.map(({ u, v }) => ({ status: u.status as string, vehicle_type: v.vehicle_type, pickup_at: v.pickup_at, delivery_at: v.delivery_at })),
    ...news.map((n) => ({ status: 'New', vehicle_type: n.v.vehicle_type, pickup_at: n.v.pickup_at, delivery_at: n.v.delivery_at }))]
  const mix = vehicleMix({ unit_count: all.length, vehicle_type: b?.vehicle_type || 'loại xe' }, all as Parameters<typeof vehicleMix>[1])

  /** Chạy một việc ghi: khoá nút, báo lỗi tại chỗ, luôn tải lại dữ liệu mới nhất */
  async function run(f: () => Promise<string | void>) {
    if (busy) return
    if (!online) return setError('Không có mạng: chưa lưu được.')
    setBusy(true); setError('')
    try {
      const msg = await f()
      if (msg) toast(msg)
      onChanged()
    } catch (e) { setError(errorText(e)) }
    try { await load() } catch { /* giữ dữ liệu đang hiện */ }
    setBusy(false)
  }
  /** Ô ngày gõ sai trong thẻ xe n (hoặc cả booking) */
  const badDate = (n?: number) => !!root.current?.querySelector(`${n ? `[data-testid="unit-${n}"] ` : ''}[aria-invalid="true"]`)
  const problem = (v: UnitVals, n: number) => {
    const m = checkUnit(v, brotex, h.transport_type === 'Import')
    return m ? `Xe ${n}: ${m}` : null
  }
  const dropEdit = (uid: string, keys?: (keyof UnitVals)[]) => setEdits((e) => {
    const n = { ...e }
    if (!keys) { delete n[uid]; return n }
    const p = { ...n[uid] }
    for (const k of keys) delete p[k]
    if (Object.keys(p).length) n[uid] = p
    else delete n[uid]
    return n
  })

  function saveUnit(i: number) {
    const { u, v } = merged[i]
    if (badDate(i + 1)) return setError(`Xe ${i + 1}: có ô ngày giờ chưa đúng (viền đỏ).`)
    const m = problem(v, i + 1)
    if (m) return setError(m)
    void run(async () => { await saveUnitCard(ctx, b!, u, data!.trips, edits[u.id] ?? {}); dropEdit(u.id); return `Đã lưu xe ${i + 1}.` })
  }
  function saveNew(k: number) {
    const n = units.length + k + 1, x = news[k]
    if (badDate(n)) return setError(`Xe ${n}: có ô ngày giờ chưa đúng (viền đỏ).`)
    const m = problem(x.v, n)
    if (m) return setError(m)
    void run(async () => { await addUnits(ctx, b!.id, [x.v]); setNews((l) => l.filter((y) => y.key !== x.key)); return `Đã thêm xe ${n}.` })
  }
  function saveBookingAll() {
    if (!head) return
    if (!head.customer_name.trim()) return setError('Cần nhập tên khách hàng.')
    if (head.transport_type === 'Other' && !head.transport_type_other.trim()) return setError('Loại hình Khác: cần gõ tên loại hình.')
    if (badDate()) return setError('Có ô ngày giờ chưa đúng (viền đỏ).')
    const touched = news.filter((n) => isNew || n.touched)
    const bad = merged.map(({ u, v }, i) => (edits[u.id] ? problem(v, i + 1) : null)).find(Boolean) ?? news.map((n, i) => (isNew || n.touched ? problem(n.v, units.length + i + 1) : null)).find(Boolean)
    if (bad) return setError(bad)
    if (isNew) {
      if (busy) return
      if (!online) return setError('Không có mạng: chưa lưu được.')
      setBusy(true); setError('')
      createBooking(ctx, head, news.map((n) => n.v)).then((x) => { toast(`Đã tạo booking ${x.booking_code}.`); onDirty(false); onCreated(x.id) })
        .catch((e) => {
          const made = (e as { bookingId?: string }).bookingId
          if (made) { toast(errorText(e), 'error'); onDirty(false); onCreated(made) } else { setError(errorText(e)); setBusy(false) }
        })
      return
    }
    void run(async () => {
      let cur = data!
      if (headDirty) {
        await saveHead(ctx, cur.booking, cur.units, head)
        const [d, x] = await Promise.all([getBooking(cur.booking.id), loadBookingBrotex(cur.booking.id)])
        cur = { booking: d.booking, units: d.units, trips: x.trips, conts: x.containers }
      }
      setHead(null)
      for (const u of cur.units) if (edits[u.id]) { await saveUnitCard(ctx, cur.booking, u, cur.trips, edits[u.id]); dropEdit(u.id) }
      if (touched.length) { await addUnits(ctx, cur.booking.id, touched.map((n) => n.v)); setNews((l) => l.filter((n) => !touched.includes(n))) }
      return `Đã lưu ${cur.booking.booking_code}.`
    })
  }

  function addCard() {
    const last = news.at(-1)?.v ?? merged.at(-1)?.v
    // Chép loại xe + ngày của xe trước cho nhanh
    setNews((l) => [...l, { key: nextKey++, v: blankVals(last), touched: true }])
    requestAnimationFrame(() => requestAnimationFrame(() => strip.current?.lastElementChild?.scrollIntoView({ behavior: 'smooth', inline: 'end', block: 'nearest' })))
  }
  const stage = (u: BookingUnit, s: ContStage, packed: string | null, delivered: string | null) => {
    if (packed && delivered && Date.parse(delivered) < Date.parse(packed)) return setError('Giờ giao thực tế không được trước giờ đóng / pickup thực tế.')
    void run(async () => { await setStage({ unit_id: u.id, version: u.version }, s, packed, delivered); dropEdit(u.id, ['packed_at', 'delivered_at']) })
  }
  const restore = (u: BookingUnit) => run(async () => {
    const s = stageOf(u)
    await updateUnit(u, { status: s === 'delivered' ? 'Delivered' : s === 'waiting_delivery' ? 'In Transit' : u.driver_name && u.truck_plate ? 'Dispatched' : 'New' })
    if (b!.status === 'Cancelled') { const d = await getBooking(b!.id); if (d.booking.status === 'Cancelled') await setBookingStatus(d.booking, 'New') }
  })

  if (!isNew && !data) return <div className="op" ref={root}>{error ? <ErrorBox>{error}</ErrorBox> : <Loading />}</div>
  const count = units.length + news.length
  const openRem = rem.filter((r) => r.status === 'open').length
  const TABS: [Tab, string, number][] = [['xe', 'Xe / cont', count], ['phi', 'Chi phí', fees.length], ['nhac', 'Nhắc việc', openRem], ['khac', 'Khác', 0]]
  const locked = readOnly || !online
  const cards = (
    <div className={`xs${count > 3 ? ' nhieu' : ''}`} ref={strip} data-testid="unit-strip">
      {merged.map(({ u, v }, i) => {
        const c = data!.conts.find((x) => x.unit_id === u.id)
        const st = stageOf(u)
        const anchor = c ? c.anchor_days : st === 'waiting_co' && u.packed_at ? Math.round((Date.parse(vnToday()) - Date.parse(new Date(Date.parse(u.packed_at) + 7 * 3600e3).toISOString().slice(0, 10))) / 864e5) : null
        return <UnitCard key={u.id} n={i + 1} v={v} stage={st} type={h.transport_type} ctx={ctx} anchorDays={anchor} cancelled={u.status === 'Cancelled'} saved dirty={!!edits[u.id]} readOnly={locked} busy={busy}
          set={(p) => setEdits((e) => ({ ...e, [u.id]: { ...e[u.id], ...p } }))} onAdd={!locked && i === count - 1 ? addCard : undefined}
          onStage={(s, p, d) => stage(u, s, p, d)} onSave={() => saveUnit(i)} onCancel={() => run(async () => { await updateUnit(u, { status: 'Cancelled' }); dropEdit(u.id); return `Đã huỷ xe ${i + 1}.` })} onRestore={() => restore(u)} />
      })}
      {news.map((x, k) => (
        <UnitCard key={`n${x.key}`} n={units.length + k + 1} v={x.v} stage="waiting_pack" type={h.transport_type} ctx={ctx} anchorDays={null} cancelled={false} saved={false} dirty={!isNew} readOnly={locked} busy={busy}
          set={(p) => setNews((l) => l.map((y) => (y.key === x.key ? { ...y, v: { ...y.v, ...p }, touched: true } : y)))} onAdd={!locked && units.length + k === count - 1 ? addCard : undefined}
          onStage={() => {}} onSave={isNew ? undefined : () => saveNew(k)} onRemove={count > 1 ? () => setNews((l) => l.filter((y) => y.key !== x.key)) : undefined} />
      ))}
    </div>
  )
  return (
    <div className="op" ref={root} data-testid={isNew ? 'new-booking' : 'open-booking'}>
      <HeadCard h={h} set={(p) => setHead((x) => ({ ...(x ?? h), ...p }))} code={b?.booking_code} status={b?.status} typeText={typeLabel(h)} mix={mix}
        units={units.length || isNew ? all : [{ status: 'New', pickup_at: b?.transport_at ?? null, delivery_at: null }]}
        editing={!!head} isNew={isNew} readOnly={locked} busy={busy} brxWarn={brxCustomer && h.transport_type !== 'Domestic'} ctx={ctx}
        onEdit={() => setHead(headOf(b!))} onUndo={() => { setHead(null); setError('') }} onSave={saveBookingAll} onClose={onClose}
        onNote={(v) => void run(async () => { await setBookingNote(b!, v); return 'Đã lưu ghi chú.' })} />
      {error && <div className="loi" role="alert">{error}</div>}
      <div className="fold" role="tablist">
        {TABS.map(([k, t, n]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`c-${k}${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{t}{n > 0 && <span className="n">{n}</span>}</button>)}
      </div>
      <div className={`body c-${tab}`}>
        {/* thẻ xe luôn giữ trong trang để không mất chữ đang gõ khi xem thẻ khác */}
        <div hidden={tab !== 'xe'}>{cards}</div>
        {tab === 'phi' && (b ? <FeesTab ctx={ctx} b={b} units={units} trips={data!.trips} fees={fees} setFees={setFees} missing={missing} buy={buy} canSeeBuy={canSeeBuy} readOnly={locked}
          onUnit={(u) => setData((d) => d && { ...d, units: d.units.map((x) => (x.id === u.id ? u : x)) })} onBuy={() => loadUnitBuyPrices(b.id).then(setBuy)} /> : <Later what="chi phí" />)}
        {tab === 'nhac' && (b ? <RemindersTab bookingId={b.id} items={rem} units={units} readOnly={locked} reload={loadRem} /> : <Later what="nhắc việc" />)}
        {tab === 'khac' && <OtherTab h={h} creator={creator} rows={hist ? historyRows(hist, units) : []} cancelled={b?.status === 'Cancelled'} readOnly={locked} busy={busy} isNew={isNew}
          set={isNew ? (p) => setHead((x) => ({ ...x!, ...p })) : undefined}
          onSave={(p) => void run(async () => { await updateBooking(b!, { booking_date: p.booking_date, internal_notes: p.internal_notes.trim() || null }); return 'Đã lưu.' })}
          onCancel={() => void run(async () => { await setBookingStatus(b!, 'Cancelled'); return 'Đã huỷ booking.' })}
          onReopen={() => (units.length && units.every((u) => u.status === 'Cancelled') ? setError('Mọi xe đều đã huỷ: bấm "Mở lại xe" ở thẻ Xe / cont, booking sẽ mở lại theo.')
            : void run(async () => { await setBookingStatus(b!, 'New'); return 'Đã mở lại booking.' }))} />}
      </div>
    </div>
  )
}

const Later = ({ what }: { what: string }) => <div className="in"><p className="mut">Lưu booking xong là thêm được {what} ở đây.</p></div>
