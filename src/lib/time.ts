// Store UTC, show Vietnam time. Vietnam has no daylight saving: always UTC+07:00.
export const TZ = 'Asia/Ho_Chi_Minh'
const OFFSET_MS = 7 * 3600 * 1000

// All formatting is done by hand (not Intl / browser locale), so the output is always
// DD/MM/YYYY and 24-hour HH:mm in Vietnam time, whatever language the device uses.
function vnParts(iso: string) {
  const s = new Date(new Date(iso).getTime() + OFFSET_MS).toISOString() // "YYYY-MM-DDTHH:mm..." in VN time
  return { y: s.slice(0, 4), m: s.slice(5, 7), d: s.slice(8, 10), hh: s.slice(11, 13), mm: s.slice(14, 16) }
}

/** "18/12/2026 08:00" (Vietnam time, 24h) */
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const p = vnParts(iso)
  return `${p.d}/${p.m}/${p.y} ${p.hh}:${p.mm}`
}
/** For a timestamp: "18/12/2026" (Vietnam date); for a plain date "2026-12-18": "18/12/2026" (no timezone shift) */
export function fmtDate(v: string | null | undefined): string {
  if (!v) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-')
    return `${d}/${m}/${y}`
  }
  const p = vnParts(v)
  return `${p.d}/${p.m}/${p.y}`
}
/** "08:00" in Vietnam time, 24h */
export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const p = vnParts(iso)
  return `${p.hh}:${p.mm}`
}

/** Parse what the user typed as a date: "17/12/2026", "1/2/2026", "17.12.2026", "17122026" -> "2026-12-17" */
export function parseVnDate(text: string): string | null {
  const t = text.trim()
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t)
  if (!m) m = /^(\d{2})(\d{2})(\d{4})$/.exec(t)
  if (!m) return null
  const d = +m[1], mo = +m[2], y = +m[3]
  if (y < 1900 || y > 2200) return null
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null
  return dt.toISOString().slice(0, 10)
}

/** Parse a 24h time: "8:05", "08:05", "0805", "8" -> "08:05" */
export function parseTime(text: string): string | null {
  const t = text.trim()
  const m = /^(\d{1,2})(?::?(\d{2}))?$/.exec(t)
  if (!m) return null
  const h = +m[1], mi = m[2] ? +m[2] : 0
  if (h > 23 || mi > 59) return null
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`
}

/** Vietnam date ("YYYY-MM-DD") + time ("HH:mm") -> UTC ISO. Date required. */
export function combineVn(date: string, time: string): string | null {
  if (!date) return null
  return new Date(`${date}T${time || '00:00'}:00+07:00`).toISOString()
}
/** UTC ISO -> { date: "YYYY-MM-DD", time: "HH:mm" } in Vietnam time */
export function splitVn(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: '', time: '' }
  const p = vnParts(iso)
  return { date: `${p.y}-${p.m}-${p.d}`, time: `${p.hh}:${p.mm}` }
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

