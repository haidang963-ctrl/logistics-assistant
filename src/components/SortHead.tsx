// Tiêu đề cột bấm để chọn cách xếp, có chữ như Excel: A → Z / Z → A / Bỏ sắp xếp (Dang 28/12)
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export type SortKind = 'text' | 'date'
/** [xuôi, ngược]: chữ trong bảng chọn */
const TEXT: Record<SortKind, [string, string]> = {
  text: ['A → Z', 'Z → A'], date: ['Sớm → Muộn', 'Muộn → Sớm'],
}

/** value: null = không xếp theo cột này, false = xuôi, true = ngược */
export default function SortHead({ label, kind = 'text', value, onPick, filter }: {
  label: string; kind?: SortKind; value: boolean | null; onPick: (desc: boolean | null) => void
  /** thêm danh sách để lọc ngay trong bảng chọn (tuyến) */
  filter?: { title: string; all: string; value: string; list: { key: string; label: string }[]; onChange: (v: string) => void }
}) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const on = value !== null
  useEffect(() => {
    if (!open) return
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false) }
    const close = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false) } // cuộn trong bảng chọn thì không đóng
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); btn.current?.focus() }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const l = [...(box.current?.querySelectorAll('button') ?? [])], i = l.indexOf(document.activeElement as HTMLButtonElement)
      l[(i + (e.key === 'ArrowDown' ? 1 : i < 0 ? 0 : -1) + l.length) % l.length]?.focus()
    }
    document.addEventListener('pointerdown', out)
    document.addEventListener('keydown', key, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', out)
      document.removeEventListener('keydown', key, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])
  useLayoutEffect(() => {
    const b = box.current, r = btn.current?.getBoundingClientRect()
    if (!open || !b || !r) return
    b.style.top = `${r.bottom + 6}px`
    b.style.maxHeight = `${Math.max(160, window.innerHeight - r.bottom - 18)}px`
    b.style.left = `${Math.max(8, Math.min(r.left - 8, document.documentElement.clientWidth - 8 - b.offsetWidth))}px`
  }, [open])
  const pick = (v: boolean | null) => { setOpen(false); btn.current?.focus(); onPick(v) }
  const item = (text: string, v: boolean) => (
    <button type="button" role="menuitemradio" aria-checked={value === v} onClick={() => pick(v)}><i aria-hidden="true">{value === v ? '✓' : ''}</i>{text}</button>)
  const pair = TEXT[kind]
  const same = (k: string) => !!filter && k.toLowerCase() === filter.value.toLowerCase()
  const chosen = filter?.value ? filter.list.find((o) => same(o.key))?.label ?? filter.value.replace('|', ' → ') : ''
  const choose = (k: string) => { setOpen(false); btn.current?.focus(); filter?.onChange(k) }
  return (
    <>
      <button ref={btn} type="button" className={`th-sort ${on || chosen ? 'on' : ''}`} aria-haspopup="menu" aria-expanded={open} title={chosen || `Sắp xếp theo ${label.toLowerCase()}`} onClick={() => setOpen((o) => !o)}>
        {label} <span className="kq">{[on && pair[value ? 1 : 0].replaceAll(' ', ''), chosen].filter(Boolean).join(' · ') || '↕'}</span></button>
      {open && createPortal(
        <div ref={box} className="combo-pop sort-pop" role="menu" aria-label={`Sắp xếp ${label}`} onClick={(e) => e.stopPropagation()}>
          {item(pair[0], false)}{item(pair[1], true)}
          <button type="button" role="menuitem" className="off" disabled={!on} onClick={() => pick(null)}><i />Bỏ sắp xếp</button>
          {filter && <>
            <div className="tit">{filter.title}</div>
            {[{ key: '', label: filter.all }, ...filter.list].map((o) => (
              <button key={o.key} type="button" role="menuitemradio" aria-checked={same(o.key)} onClick={() => choose(o.key)}><i aria-hidden="true">{same(o.key) ? '✓' : ''}</i>{o.label}</button>))}
          </>}
        </div>, document.body)}
    </>
  )
}
