import { bookingPackAt, type BookingListRow } from './bookings'

export type ListKey = 'ma' | 'khach' | 'tuyen' | 'dong'
export interface ListSort { key: ListKey; desc: boolean }
/** Trên địa chỉ: ?xep=khach (xuôi), ?xep=-khach (ngược) */
export function parseSort(s: string | null): ListSort | null {
  const m = /^(-?)(ma|khach|tuyen|dong)$/.exec(s ?? '')
  return m && { key: m[2] as ListKey, desc: m[1] === '-' }
}
export const sortParam = (key: ListKey, desc: boolean | null) => (desc === null ? '' : `${desc ? '-' : ''}${key}`)

/** Xếp danh sách shipment; trống luôn ở cuối, bằng nhau thì giữ thứ tự cũ (mới tạo ở trên) */
export function sortShipments(rows: BookingListRow[], s: ListSort | null): BookingListRow[] {
  if (!s) return rows
  const val = (r: BookingListRow): string | number => {
    if (s.key === 'dong') { const t = bookingPackAt(r, r.booking_units ?? []); return t ? Date.parse(t) : '' }
    if (s.key === 'ma') return r.booking_code
    if (s.key === 'khach') return `${r.customer_name}${r.packing_area ? ` - ${r.packing_area}` : ''}`.trim()
    return [r.pickup_location, r.delivery_location].filter(Boolean).join(' → ')
  }
  const dir = s.desc ? -1 : 1
  return rows.map((r) => ({ r, v: val(r) })).sort(({ v: a }, { v: b }) => {
    if (a === '' || b === '') return Number(a === '') - Number(b === '')
    return dir * (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'vi', { numeric: true }))
  }).map((x) => x.r)
}
