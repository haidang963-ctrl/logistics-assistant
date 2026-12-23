// Ngày giờ một ô "23/12/2026 08:00" (Dang 23/12): bấm vào ô là lịch hiện ngay. Laptop: lịch ở dưới ô, vẫn gõ tay được
// (gõ số liền tự chèn dấu). Điện thoại: mở bảng chọn ngày + giờ từ dưới lên, bàn phím không che lịch.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { maskDateTime, parseDateTime, pickDay } from '../../lib/board'
import { WEEKDAY_SHORT, addMonths, viewDays } from '../../lib/calendar'
import { useWide } from '../../lib/hooks'
import { combineVn, fmtDate, fmtDateTime, parseTime, splitVn, vnToday } from '../../lib/time'
import { maskTime } from '../DateTimeInputs'
import { Dialog } from '../ui'

export interface DTProps { value: string | null; onChange: (iso: string | null) => void; name: string; defTime?: string; disabled?: boolean }

export function DT(p: DTProps) {
  return useWide() ? <DTText {...p} /> : <DTSheet {...p} />
}

/** Lịch một tháng, tuần bắt đầu từ thứ Hai. day = "YYYY-MM-DD" đang chọn */
function MonthPicker({ day, onPick }: { day: string; onPick: (d: string) => void }) {
  const today = vnToday()
  const [month, setMonth] = useState((day || today).slice(0, 7))
  const [seen, setSeen] = useState(day)
  // Gõ tay ngày khác: lịch nhảy theo
  if (seen !== day) { setSeen(day); if (day) setMonth(day.slice(0, 7)) }
  const go = (n: number) => setMonth(addMonths(`${month}-01`, n).slice(0, 7))
  return (
    <div className="lich">
      <div className="lich-dau">
        <button type="button" tabIndex={-1} aria-label="Tháng trước" onClick={() => go(-1)}>‹</button>
        <b>Tháng {month.slice(5)}/{month.slice(0, 4)}</b>
        <button type="button" tabIndex={-1} aria-label="Tháng sau" onClick={() => go(1)}>›</button>
      </div>
      <div className="lich-ngay">
        {WEEKDAY_SHORT.map((w) => <span key={w}>{w}</span>)}
        {viewDays('month', `${month}-01`).map((d) => (
          <button key={d} type="button" tabIndex={-1} aria-label={fmtDate(d)} aria-pressed={d === day}
            className={[d.slice(0, 7) !== month && 'ngoai', d === today && 'nay', d === day && 'on'].filter(Boolean).join(' ') || undefined} onClick={() => onPick(d)}>{+d.slice(8)}</button>
        ))}
      </div>
    </div>
  )
}

const W = 266, H = 292

/** Laptop. Thiếu giờ thì lấy defTime. Gõ sai -> viền đỏ (aria-invalid), không lưu được. */
function DTText({ value, onChange, name, defTime, disabled }: DTProps) {
  const [text, setText] = useState<string | null>(null)
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  const ref = useRef<HTMLInputElement>(null)
  const caret = useRef<[number, number] | null>(null)
  const parsed = text === null ? value : parseDateTime(text, defTime)
  const bad = parsed === undefined
  const place = () => {
    const r = ref.current!.getBoundingClientRect()
    // Hết chỗ bên dưới thì mở lên trên
    const up = r.bottom + H + 8 > window.innerHeight && r.top > H + 8
    setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - W - 8)), top: up ? r.top - H - 4 : r.bottom + 4 })
  }
  const open = at !== null
  useEffect(() => {
    if (!open) return
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place) }
  }, [open])
  // Chọn ngày xong: con trỏ ở phần giờ, gõ là thay luôn
  useLayoutEffect(() => {
    if (!caret.current) return
    ref.current?.focus()
    ref.current?.setSelectionRange(...caret.current)
    caret.current = null
  })
  const change = (t: string) => {
    setText(t)
    const v = parseDateTime(t, defTime)
    if (v !== undefined) onChange(v)
  }
  return (
    <>
      <input ref={ref} className="i dt1" aria-label={name} aria-invalid={bad || undefined} value={text ?? fmtDateTime(value)} placeholder="dd/mm/yyyy --:--" disabled={disabled}
        autoComplete="off" inputMode="numeric" title={bad ? 'Ngày giờ chưa đúng, ví dụ 23/12/2026 08:00' : undefined}
        onFocus={() => { if (text === null) setText(fmtDateTime(value)) }}
        onClick={() => { if (!open) place() }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) { e.preventDefault(); place() }
          else if ((e.key === 'Escape' || e.key === 'Enter') && open) { e.preventDefault(); e.stopPropagation(); setAt(null) }
        }}
        onChange={(e) => change(maskDateTime(e.target.value, text ?? ''))}
        onBlur={() => { setAt(null); if (!bad) setText(null) }} />
      {at && !disabled && createPortal(
        // giữ con trỏ trong ô khi bấm vào lịch
        <div className="lich-noi" style={at} role="dialog" aria-label={`Lịch: ${name}`} onMouseDown={(e) => e.preventDefault()}>
          <MonthPicker day={parsed ? splitVn(parsed).date : ''} onPick={(d) => {
            const t = pickDay(text ?? fmtDateTime(value), d, defTime)
            change(t)
            caret.current = [11, t.length]
            setAt(null)
          }} />
        </div>, document.body)}
    </>
  )
}

/** Điện thoại */
function DTSheet({ value, onChange, name, defTime, disabled }: DTProps) {
  const [d, setD] = useState<{ day: string; time: string } | null>(null)
  const time = d ? (d.time.trim() ? parseTime(d.time) : defTime ?? '00:00') : null
  return (
    <>
      <button type="button" className={`i dt1${value ? '' : ' ph'}`} aria-label={name} disabled={disabled}
        onClick={() => { const s = splitVn(value); setD({ day: s.date, time: s.time || defTime || '' }) }}>{fmtDateTime(value) || 'Chọn ngày'}</button>
      {d && createPortal(
        <div className="bb bm-dt">
          <Dialog title={name.charAt(0).toUpperCase() + name.slice(1)} onClose={() => setD(null)}
            footer={<>
              {value && <button type="button" className="btn" onClick={() => { onChange(null); setD(null) }}>Xoá ngày</button>}
              <button type="button" className="btn btn-primary" disabled={!d.day || !time} onClick={() => { onChange(combineVn(d.day, time!)); setD(null) }}>Xong</button></>}>
            <MonthPicker day={d.day} onPick={(day) => setD({ ...d, day })} />
            <label className="gio"><span>Giờ</span>
              <input className="i" aria-label="Giờ" inputMode="numeric" autoComplete="off" placeholder="VD: 08:00" maxLength={5} value={d.time} aria-invalid={!time || undefined}
                onChange={(e) => setD({ ...d, time: maskTime(e.target.value, d.time) })} /></label>
          </Dialog>
        </div>, document.body)}
    </>
  )
}
