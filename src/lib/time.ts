// Store UTC, show Vietnam time. Vietnam has no daylight saving: always UTC+07:00.
export const TZ = 'Asia/Ho_Chi_Minh'
const OFFSET_MS = 7 * 3600 * 1000

const dtFmt = new Intl.DateTimeFormat('vi-VN', {
  timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
})
const dFmt = new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' })

/** "18/12/2026 08:00" */
export function fmtDateTime(iso: string | null | undefined): string {
  return iso ? dtFmt.format(new Date(iso)) : ''
}
/** For a timestamp: "18/12/2026"; for a plain date "2026-12-18": "18/12/2026" */
export function fmtDate(v: string | null | undefined): string {
  if (!v) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-')
    return `${d}/${m}/${y}`
  }
  return dFmt.format(new Date(v))
}
/** UTC ISO -> value for <input type="datetime-local"> in Vietnam time ("2026-12-18T08:00") */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return ''
  return new Date(new Date(iso).getTime() + OFFSET_MS).toISOString().slice(0, 16)
}
/** <input type="datetime-local"> value (Vietnam time) -> ISO with offset, or null */
export function fromLocalInput(v: string): string | null {
  if (!v) return null
  return new Date(`${v.slice(0, 16)}:00+07:00`).toISOString()
}
/** Today's date in Vietnam, "YYYY-MM-DD" */
export function vnToday(offsetDays = 0): string {
  return new Date(Date.now() + OFFSET_MS + offsetDays * 86400000).toISOString().slice(0, 10)
}
/** Start of a Vietnam calendar day as UTC ISO */
export function vnDayStart(date: string): string {
  return new Date(`${date}T00:00:00+07:00`).toISOString()
}
export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
}

const tFmt = new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false })
/** "08:00" in Vietnam time */
export function fmtTime(iso: string | null | undefined): string {
  return iso ? tFmt.format(new Date(iso)) : ''
}
