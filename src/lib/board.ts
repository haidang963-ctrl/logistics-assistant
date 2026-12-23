// Quy tắc của màn hình booking trên laptop (Dang duyệt 22/12/2026, mẫu docs/mock/laptop-moi). Hàm thuần, có test.
import type { ContStage, TransportType } from './database.types'
import { fmtDate, fmtDateTime, parseTime, parseVnDate, combineVn, vnToday } from './time'

// ---------- Khu vực đóng hàng: tick Khu A, B, C + khu khác gõ tay; lưu thành 1 chữ "Khu A, C, Kho 3" ----------
export const AREAS = ['A', 'B', 'C'] as const
export interface AreaPick { areas: string[]; other: string }
export function parseArea(text: string | null | undefined): AreaPick {
  const t = (text ?? '').trim()
  const m = /^khu(?:\s+vực)?\s+([abc](?:\s*[,+&]\s*(?:khu\s+)?[abc])*)\s*(?:$|,\s*(.*)$)/i.exec(t)
  if (!m) return { areas: [], other: t }
  const got = new Set((m[1].replace(/khu/gi, '').match(/[abc]/gi) ?? []).map((x) => x.toUpperCase()))
  return { areas: AREAS.filter((a) => got.has(a)), other: (m[2] ?? '').trim() }
}
export function formatArea(p: AreaPick): string {
  const abc = AREAS.filter((a) => p.areas.includes(a))
  return [abc.length ? `Khu ${abc.join(', ')}` : '', p.other.trim()].filter(Boolean).join(', ')
}

// ---------- Ngày dự kiến ở đầu booking: gom từ các xe chưa huỷ ----------
/** seq = số thứ tự xe đầu tiên của nhóm */
export interface DateGroup { n: number; seq: number; pickup: string | null; delivery: string | null }
export function dateGroups(units: { status: string; pickup_at: string | null; delivery_at: string | null; seq?: number }[]): DateGroup[] {
  const m = new Map<string, DateGroup>()
  for (const [i, u] of units.entries()) {
    if (u.status === 'Cancelled') continue
    const k = `${u.pickup_at ? Date.parse(u.pickup_at) : ''}|${u.delivery_at ? Date.parse(u.delivery_at) : ''}`
    const g = m.get(k)
    if (g) g.n++
    else m.set(k, { n: 1, seq: u.seq ?? i + 1, pickup: u.pickup_at, delivery: u.delivery_at })
  }
  const t = (x: string | null) => (x ? Date.parse(x) : Infinity)
  return [...m.values()].sort((a, b) => t(a.pickup) - t(b.pickup) || t(a.delivery) - t(b.delivery) || 0)
}
export function dateGroupText(g: DateGroup, importing: boolean): string {
  if (!g.pickup && !g.delivery) return 'chưa có ngày dự kiến'
  return [g.pickup && `${importing ? 'Pickup' : 'Đóng'} dự kiến ${fmtDateTime(g.pickup)}`, g.delivery && `Giao dự kiến ${fmtDateTime(g.delivery)}`]
    .filter(Boolean).join(' · ')
}

/** Điện thoại: "Pickup 23/12 08:00 · Giao 23/12 15:00" */
export const shortDT = (iso: string | null | undefined): string => { const t = fmtDateTime(iso); return t ? `${t.slice(0, 5)} ${t.slice(11)}` : '' }
export function dateGroupShort(g: DateGroup, importing: boolean): string {
  if (!g.pickup && !g.delivery) return 'Chưa có ngày dự kiến'
  return [g.pickup && `${importing ? 'Pickup' : 'Đóng'} ${shortDT(g.pickup)}`, g.delivery && `Giao ${shortDT(g.delivery)}`].filter(Boolean).join(' · ')
}
export const dateGroupName = (g: DateGroup) => (g.n === 1 ? `Xe ${g.seq}` : `${g.n} xe`)

// ---------- Mốc tiến độ của một xe ----------
/** Nhập khẩu: Chờ lấy hàng → (Chờ kiểm hoá) → Đang giao → Đã giao. Còn lại: Chờ đóng → Đã đóng → (Chờ kiểm hoá) → (Neo chờ CO) → Đang giao → Đã giao.
 *  Mốc trong ngoặc chỉ hiện khi tick; mốc hiện tại luôn hiện để không mất. */
export function boardStages(type: TransportType, opt: { insp: boolean; co: boolean }, current: ContStage): ContStage[] {
  const all: ContStage[] = ['waiting_pack', 'packed', 'waiting_inspection', 'waiting_co', 'waiting_delivery', 'delivered']
  return all.filter((s) => s === current
    || (s === 'packed' ? type !== 'Import' : s === 'waiting_inspection' ? opt.insp : s === 'waiting_co' ? opt.co && type !== 'Import' : true))
}
/** Xe cont (loại xe có 20 / 40 / 45) hoặc xe tải */
export const isContType = (t: string | null | undefined) => /(20|40|45)/.test(t ?? '')

/** Bấm một mốc: giai đoạn mới + giờ thực tế (tự ghi giờ bấm nếu chưa có). clears = giờ thực tế sẽ bị xoá khi lùi. */
export function moveStage(list: ContStage[], from: ContStage, to: ContStage, packedAt: string | null, deliveredAt: string | null, now: string) {
  const back = list.indexOf(to) < list.indexOf(from)
  const packed = to === 'waiting_pack' ? null : packedAt ?? now
  const delivered = to === 'delivered' ? deliveredAt ?? now : null
  return { back, packed, delivered, clears: [packedAt && !packed ? 'pack' as const : null, deliveredAt && !delivered ? 'deliver' as const : null].filter((x) => x !== null) }
}
/** Sửa tay giờ thực tế: giai đoạn phải khớp với giờ (có giờ giao = Đã giao; xoá giờ thì lùi) */
export function stageForTimes(list: ContStage[], current: ContStage, packedAt: string | null, deliveredAt: string | null): ContStage {
  if (deliveredAt) return 'delivered'
  if (!packedAt) return 'waiting_pack'
  if (current === 'delivered') return 'waiting_delivery'
  return current === 'waiting_pack' ? list[1] : current
}

// ---------- Ô ngày giờ một dòng: "23/12/2026 08:00" ----------
/** Tự chèn / : khi gõ số liền: 231220260800 -> 23/12/2026 08:00 */
export function maskDateTime(raw: string, prev: string): string {
  if (raw.length < prev.length || /[^\d/.:\-\s]/.test(raw)) return raw.slice(0, 16)
  const m = /^(\d*)$/.exec(raw.replace(/[/:\s]/g, ''))
  // người dùng tự gõ dấu với số 1 chữ (8/1/2026 9:05): giữ nguyên
  if (!m || /(^|\/)\d\/|\s\d:/.test(raw) || /[.-]/.test(raw) || /[/:\s]$/.test(raw)) return raw.slice(0, 16)
  const d = m[1].slice(0, 12)
  const date = [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)].filter(Boolean).join('/')
  const time = [d.slice(8, 10), d.slice(10, 12)].filter(Boolean).join(':')
  return time ? `${date} ${time}` : date
}
/** Chọn một ngày trên lịch: giữ giờ đang có trong ô, chưa có thì lấy defTime (có thể trống để gõ tiếp) */
export function pickDay(text: string, day: string, defTime = ''): string {
  const time = parseTime(text.trim().replace(/\s+/g, ' ').split(' ')[1] ?? '') || defTime
  return `${fmtDate(day)} ${time}`
}
/** "" -> null; sai -> undefined. Thiếu năm thì lấy năm gần hôm nay nhất; thiếu giờ thì lấy defTime. */
export function parseDateTime(text: string, defTime = '00:00', today = vnToday()): string | null | undefined {
  const t = text.trim().replace(/\s+/g, ' ')
  if (!t) return null
  const [ds, ts, ...rest] = t.split(' ')
  if (rest.length) return undefined
  let date = parseVnDate(ds)
  const short = /^(\d{1,2})[/.-](\d{1,2})$/.exec(ds)
  if (!date && short) {
    const y = +today.slice(0, 4)
    const near = [y - 1, y, y + 1].map((x) => parseVnDate(`${short[1]}/${short[2]}/${x}`)).filter((x): x is string => !!x)
    date = near.sort((a, b) => Math.abs(Date.parse(a) - Date.parse(today)) - Math.abs(Date.parse(b) - Date.parse(today)))[0] ?? null
  }
  const time = ts ? parseTime(ts) : defTime
  if (!date || !time) return undefined
  return combineVn(date, time)
}
