// Date and time inputs that always use DD/MM/YYYY and 24-hour HH:mm, independent of the
// browser/device language (native <input type="date"> follows the device locale, e.g. MM/DD/YYYY).
// Values exchanged with the app: date "YYYY-MM-DD", time "HH:mm", timestamp = UTC ISO.
import { useEffect, useRef, useState } from 'react'
import { combineVn, fmtDate, parseTime, parseVnDate, splitVn, vnToday } from '../lib/time'
import Icon from './Icon'

// Auto-format while typing digits (17122026 -> 17/12/2026, 2300 -> 23:00).
// If the user types separators themselves (e.g. "1/2/2026", "8:05"), their text is kept as typed.
function mask(raw: string, prev: string, sep: string, groups: number[], max: number): string {
  if (raw.length < prev.length) return raw // deleting
  if (/[^\d/.:-]/.test(raw)) return raw.slice(0, max)
  if (/[/.:-]$/.test(raw)) return raw.slice(0, max)
  const parts = raw.split(/[/.:-]/)
  if (parts.slice(0, -1).some((p, k) => p.length !== groups[k])) return raw.slice(0, max)
  let digits = raw.replace(/\D/g, '')
  const out: string[] = []
  for (const g of groups) {
    if (!digits) break
    out.push(digits.slice(0, g))
    digits = digits.slice(g)
  }
  return out.join(sep).slice(0, max)
}
export const maskDate = (raw: string, prev: string) => mask(raw, prev, '/', [2, 2, 4], 10)
export const maskTime = (raw: string, prev: string) => mask(raw, prev, ':', [2, 2], 5)

interface DateProps {
  value: string // "YYYY-MM-DD" or ""
  onChange: (v: string) => void
  required?: boolean
  id?: string
  'aria-label'?: string
  /** Called with true while the typed text is not a valid date */
  onInvalid?: (invalid: boolean) => void
}

export function DateInput({ value, onChange, required, id, onInvalid, ...rest }: DateProps) {
  const [text, setText] = useState(fmtDate(value))
  const [invalid, setInvalid] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const picker = useRef<HTMLInputElement>(null)

  // Follow outside changes (e.g. quick filters) unless the user is typing in this field
  useEffect(() => {
    if (document.activeElement !== ref.current) {
      setText(fmtDate(value))
      setInvalid(false)
    }
  }, [value])

  useEffect(() => {
    ref.current?.setCustomValidity(invalid ? 'Ngày không hợp lệ. Nhập theo dạng DD/MM/YYYY.' : '')
    onInvalid?.(invalid)
  }, [invalid, onInvalid])

  function commit(t: string, final: boolean) {
    if (!t.trim()) {
      setInvalid(false)
      if (value) onChange('')
      return
    }
    const iso = parseVnDate(t)
    if (iso) {
      setInvalid(false)
      if (iso !== value) onChange(iso)
      if (final) setText(fmtDate(iso))
    } else if (final || t.length >= 10) setInvalid(true)
  }

  function openPicker() {
    const p = picker.current
    if (!p) return
    p.value = value
    try { p.showPicker() } catch { p.focus() }
  }

  return (
    <span className={`dt-input ${invalid ? 'invalid' : ''}`}>
      <input ref={ref} id={id} aria-label={rest['aria-label']} value={text} required={required}
        inputMode="numeric" placeholder="DD/MM/YYYY" autoComplete="off" maxLength={10} aria-invalid={invalid}
        onChange={(e) => { const t = maskDate(e.target.value, text); setText(t); commit(t, false) }}
        onBlur={() => commit(text, true)} />
      <button type="button" className="dt-btn" tabIndex={-1} aria-hidden="true" title="Chọn ngày" onClick={openPicker}>
        <Icon name="calendar" size={16} />
      </button>
      {/* Native calendar only as a helper; its value is ISO so locale does not matter */}
      {/* iPhone / máy cảm ứng: ô này phủ lên biểu tượng lịch, chạm vào mở lịch của máy (iOS không mở bằng showPicker) */}
      <input ref={picker} type="date" className="dt-native" tabIndex={-1} aria-hidden="true"
        onFocus={(e) => { if (e.currentTarget.value !== value) e.currentTarget.value = value }}
        onChange={(e) => { if (e.target.value) { onChange(e.target.value); setText(fmtDate(e.target.value)); setInvalid(false) } }} />
    </span>
  )
}

interface TimeProps {
  value: string // "HH:mm" or ""
  onChange: (v: string) => void
  id?: string
  'aria-label'?: string
}

export function TimeInput({ value, onChange, id, ...rest }: TimeProps) {
  const [text, setText] = useState(value)
  const [invalid, setInvalid] = useState(false)
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (document.activeElement !== ref.current) {
      setText(value)
      setInvalid(false)
    }
  }, [value])
  useEffect(() => {
    ref.current?.setCustomValidity(invalid ? 'Giờ không hợp lệ. Nhập theo dạng HH:mm (24 giờ).' : '')
  }, [invalid])

  function commit(t: string, final: boolean) {
    if (!t.trim()) {
      setInvalid(false)
      if (value) onChange('')
      return
    }
    const v = parseTime(t)
    if (v) {
      setInvalid(false)
      if (v !== value) onChange(v)
      if (final) setText(v)
    } else if (final || t.length >= 5) setInvalid(true)
  }

  return (
    <span className={`dt-input time ${invalid ? 'invalid' : ''}`}>
      <input ref={ref} id={id} aria-label={rest['aria-label']} value={text} inputMode="numeric" placeholder="HH:mm"
        autoComplete="off" maxLength={5} aria-invalid={invalid}
        onChange={(e) => { const t = maskTime(e.target.value, text); setText(t); commit(t, false) }}
        onBlur={() => commit(text, true)} />
    </span>
  )
}

/**
 * Date + time edited separately but stored as one UTC timestamp.
 * An empty time is remembered as "not entered" (shown empty, stored as 00:00) so that
 * picking a date does not pre-fill a misleading 00:00 the user must delete first.
 */
export function useVnDateTime(value: string | null, onChange: (iso: string | null) => void) {
  const split = splitVn(value)
  const [time, setTimeState] = useState(split.time)
  // Follow changes made elsewhere (loading the record, another field) unless it is our own 00:00 placeholder
  useEffect(() => {
    const t = splitVn(value).time
    setTimeState((cur) => (!value ? '' : t === (cur || '00:00') ? cur : t))
  }, [value])
  return {
    date: split.date,
    time,
    setDate: (d: string) => onChange(d ? combineVn(d, time) : null),
    setTime: (t: string) => {
      setTimeState(t)
      onChange(t || split.date ? combineVn(split.date || vnToday(), t) : null)
    },
  }
}

/** Date + time pair stored as one UTC timestamp, shown in Vietnam time */
export function DateTimeInput({ value, onChange, label }: {
  value: string | null; onChange: (iso: string | null) => void; label: string
}) {
  const dt = useVnDateTime(value, onChange)
  return (
    <span className="dt-pair">
      <DateInput aria-label={`${label} - ngày`} value={dt.date} onChange={dt.setDate} />
      <TimeInput aria-label={`${label} - giờ`} value={dt.time} onChange={dt.setTime} />
    </span>
  )
}
