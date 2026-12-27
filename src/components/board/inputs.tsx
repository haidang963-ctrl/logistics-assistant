// Các ô nhập gọn của màn hình booking laptop
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { AREAS, formatArea, parseArea } from '../../lib/board'
import { findDriver, driverHint, type Driver } from '../../lib/drivers'
import type { Drv } from '../../lib/boardSave'
import Icon from '../Icon'
import { combo } from '../../lib/combo'

const PATHS = { down: 'M6 9l6 6 6-6', up: 'M6 15l6-6 6 6' }
export function Arrow({ dir, size = 16 }: { dir: 'down' | 'up'; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[dir]} /></svg>
}

export function L({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return <label className={className}><span>{label}</span>{children}</label>
}

export function T({ value, onChange, name, list, placeholder, className = '', upper, disabled, width, max = 200, type }: {
  value: string; onChange: (v: string) => void; name: string; list?: string[]; placeholder?: string; className?: string; upper?: boolean
  disabled?: boolean; width?: number; max?: number; type?: 'tel'
}) {
  const id = useId()
  return (
    <>
      <input className={`i ${className}`} style={width ? { width } : undefined} aria-label={name} value={value} placeholder={placeholder} disabled={disabled} type={type}
        autoComplete="off" {...combo(list && id)} spellCheck={false} maxLength={max} onChange={(e) => onChange(upper ? e.target.value.toUpperCase() : e.target.value)} />
      {list && <datalist id={id}>{list.map((n) => <option key={n} value={n} />)}</datalist>}
    </>
  )
}

/** Khu vực đóng hàng: tick nhiều khu + gõ tay khu khác */
export function AreaPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  // Giữ chữ đang gõ (có dấu cách cuối) trong lúc mở
  const [p, setP] = useState(() => parseArea(value))
  useEffect(() => {
    if (!open) return
    const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', out)
    return () => document.removeEventListener('mousedown', out)
  }, [open])
  const set = (n: typeof p) => { setP(n); onChange(formatArea(n)) }
  return (
    <div className="kv" ref={ref} onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && open)) { e.preventDefault(); setOpen(false) } }}>
      <button type="button" className={`i ${value ? '' : 'ph'}`} aria-expanded={open} aria-label="Khu vực đóng hàng" onClick={() => setOpen((o) => { if (!o) setP(parseArea(value)); return !o })}>
        <span>{value || 'Khu vực đóng hàng'}</span><Arrow dir="down" size={15} /></button>
      {open && (
        <div className="pop">
          {AREAS.map((a) => (
            <label key={a} className="ck"><input type="checkbox" checked={p.areas.includes(a)}
              onChange={(e) => set({ ...p, areas: e.target.checked ? [...p.areas, a] : p.areas.filter((x) => x !== a) })} />Khu {a}</label>
          ))}
          <input className="i" aria-label="Khu khác" value={p.other} maxLength={80} placeholder="Khu khác: gõ tay, VD Kho 3" onChange={(e) => set({ ...p, other: e.target.value })} />
        </div>
      )}
    </div>
  )
}

/** Điện thoại: Khu A / B / C là nút bấm chọn, "+ Gõ tay" mở ô gõ khu khác */
export function AreaChips({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [p, setP] = useState(() => parseArea(value))
  const [typing, setTyping] = useState(false)
  const set = (n: typeof p) => { setP(n); onChange(formatArea(n)) }
  return (
    <div className="chon" role="group" aria-label="Khu vực đóng hàng">
      {AREAS.map((a) => {
        const on = p.areas.includes(a)
        return <button key={a} type="button" aria-pressed={on} aria-label={`Khu ${a}`} onClick={() => set({ ...p, areas: on ? p.areas.filter((x) => x !== a) : [...p.areas, a] })}>{a}</button>
      })}
      {typing || p.other ? <input className="i" aria-label="Khu khác" autoFocus={typing} value={p.other} maxLength={80} placeholder="VD: Kho 3" onChange={(e) => set({ ...p, other: e.target.value })} />
        : <button type="button" className="go" onClick={() => setTyping(true)}>+ Gõ tay</button>}
    </div>
  )
}

/** Tên · SĐT · Biển số trên một hàng; chọn tài xế trong danh sách thì tự điền SĐT + biển số */
export function DriverRow({ title, d, set, drivers, hints = drivers, disabled, unit }: { title: string; d: Drv; set: (d: Drv) => void; drivers: Driver[]; hints?: Driver[]; disabled: boolean; unit: string }) {
  const id = useId()
  const fresh = !disabled && d.name.trim() && d.phone.trim() && !findDriver(drivers, d.name)
  return (
    <div className="gr dr">
      <h6>{title}{d.phone && <a href={`tel:${d.phone.replace(/\s/g, '')}`}><Icon name="phone" size={13} />Gọi</a>}</h6>
      <L label="Tên tài xế">
        <input className="i" {...combo(id)} value={d.name} disabled={disabled} aria-label={`${title} ${unit}`} placeholder="Chọn hoặc gõ tên" maxLength={100}
          onChange={(e) => {
            const f = findDriver(hints, e.target.value)
            set(f ? { ...d, name: f.name, phone: f.phone ?? '', plate: f.truck_plate ?? '' } : { ...d, name: e.target.value })
          }} />
        <datalist id={id}>{hints.filter((x) => x.active).map((x) => <option key={x.id} value={x.name}>{driverHint(x)}</option>)}</datalist>
      </L>
      <L label="SĐT"><T name={`SĐT ${title.toLowerCase()} ${unit}`} type="tel" value={d.phone} disabled={disabled} placeholder="Tự điền" max={30} onChange={(v) => set({ ...d, phone: v })} /></L>
      <L label="Biển số xe"><T name={`Biển số ${title.toLowerCase()} ${unit}`} upper value={d.plate} disabled={disabled} placeholder="Tự điền" max={30} onChange={(v) => set({ ...d, plate: v })} /></L>
      {fresh && <label className="ck newdrv"><input type="checkbox" checked={!d.skip} onChange={(e) => set({ ...d, skip: !e.target.checked })} />Tài xế mới: lưu vào danh sách</label>}
    </div>
  )
}
