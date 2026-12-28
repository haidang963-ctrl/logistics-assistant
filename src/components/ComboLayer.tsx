// Danh sách gợi ý dùng chung cho mọi ô có {...combo(id)} (Dang 27/12). Bấm vào ô: hiện TẤT CẢ mục, đánh dấu mục đang chọn; gõ chữ mới lọc.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { comboFilter, type ComboItem } from '../lib/combo'

interface Open { el: HTMLInputElement; typed: boolean }
const isCombo = (t: EventTarget | null): t is HTMLInputElement => t instanceof HTMLInputElement && !!t.dataset.combo && !t.disabled && !t.readOnly
const itemsOf = (el: HTMLInputElement): ComboItem[] => {
  const l = document.getElementById(el.dataset.combo!)
  return l instanceof HTMLDataListElement ? [...l.options].map((o) => ({ value: o.value, hint: o.text === o.value ? '' : o.text, free: 'free' in o.dataset })) : []
}
/** Như người dùng gõ: React nhận được onChange */
function setValue(el: HTMLInputElement, v: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

export default function ComboLayer() {
  const [open, setOpen] = useState<Open | null>(null)
  const [active, setActive] = useState(-1)
  const [, redraw] = useState(0)
  const box = useRef<HTMLUListElement>(null)
  const picking = useRef(false)

  const value = open?.el.value ?? ''
  const all = open ? comboFilter(itemsOf(open.el), open.typed ? value : '') : []
  const items = open?.typed && all.length === 1 && all[0].value === value ? [] : all
  const pick = (i: ComboItem) => {
    if (!open) return
    picking.current = true
    setValue(open.el, i.free ? '' : i.value)
    picking.current = false
    setOpen(null)
    if (!i.free && 'comboDone' in open.el.dataset) open.el.blur() // ô chọn xong lưu luôn
  }
  // Bộ nghe chỉ gắn một lần, đọc trạng thái mới nhất qua ref
  const now = useRef({ open, items, active, pick })
  useLayoutEffect(() => { now.current = { open, items, active, pick } })

  useEffect(() => {
    const show = (el: HTMLInputElement, typed: boolean) => { setOpen({ el, typed }); setActive(-1) }
    const click = (e: MouseEvent) => { if (isCombo(e.target) && !(now.current.open?.el === e.target && !now.current.open.typed)) show(e.target, false) }
    const input = (e: Event) => { if (!picking.current && isCombo(e.target)) show(e.target, true) }
    const out = (e: FocusEvent) => { if (e.target === now.current.open?.el) setOpen(null) }
    const key = (e: KeyboardEvent) => {
      if (!isCombo(e.target) || e.isComposing) return
      const { open: o, items: list, active: a, pick: choose } = now.current
      const shown = !!o && list.length > 0
      const stop = () => { e.preventDefault(); e.stopPropagation() }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        stop()
        if (!shown) return show(e.target, false)
        const step = e.key === 'ArrowDown' ? 1 : -1
        const from = a >= 0 ? a : o.typed ? (step > 0 ? -1 : 0) : list.findIndex((i) => i.value === o.el.value)
        setActive((from + step + list.length) % list.length)
      } else if (e.key === 'Enter' && shown && a >= 0) { stop(); choose(list[a]) }
      else if (e.key === 'Escape' && shown) { stop(); setOpen(null) }
      else if (e.key === 'Enter') setOpen(null)
    }
    document.addEventListener('click', click)
    document.addEventListener('input', input)
    document.addEventListener('focusout', out)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('click', click)
      document.removeEventListener('input', input)
      document.removeEventListener('focusout', out)
      document.removeEventListener('keydown', key, true)
    }
  }, [])

  const el = open?.el
  useEffect(() => {
    if (!el) return
    el.setAttribute('aria-expanded', 'true')
    const again = () => { if (el.isConnected) redraw((n) => n + 1); else setOpen(null) }
    const scroll = (e: Event) => { if (e.target !== box.current) again() }
    const data = document.getElementById(el.dataset.combo!)
    const watch = new MutationObserver(again) // danh sách tải xong sau khi đã mở
    if (data) watch.observe(data, { childList: true })
    const vv = window.visualViewport
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', again)
    vv?.addEventListener('resize', again) // bàn phím điện thoại mở / đóng
    vv?.addEventListener('scroll', again)
    return () => {
      el.setAttribute('aria-expanded', 'false')
      watch.disconnect()
      window.removeEventListener('scroll', scroll, true)
      window.removeEventListener('resize', again)
      vv?.removeEventListener('resize', again)
      vv?.removeEventListener('scroll', again)
    }
  }, [el])

  // Đặt ngay dưới ô (hoặc phía trên nếu dưới không đủ chỗ), không ra ngoài màn hình
  useLayoutEffect(() => {
    const b = box.current
    if (!b || !el) return
    const r = el.getBoundingClientRect(), vv = window.visualViewport
    const top = vv?.offsetTop ?? 0, bottom = top + (vv?.height ?? window.innerHeight), width = document.documentElement.clientWidth
    const below = bottom - r.bottom - 10, above = r.top - top - 10
    const up = below < 180 && above > below
    b.style.minWidth = `${Math.min(r.width, width - 16)}px`
    b.style.maxHeight = `${Math.max(90, Math.min(340, up ? above : below))}px`
    b.style.left = `${Math.max(8, Math.min(r.left, width - 8 - b.offsetWidth))}px`
    b.style.top = `${up ? r.top - 4 - b.offsetHeight : r.bottom + 4}px`
  })
  // Mở ra thì cuộn tới mục đang chọn; bấm phím mũi tên thì cuộn theo
  useLayoutEffect(() => { box.current?.querySelector(active >= 0 ? '.on' : '[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }) }, [open, active])

  if (!open || !items.length) return null
  return createPortal(
    <ul ref={box} className="combo-pop" role="listbox" aria-label="Gợi ý" onMouseDown={(e) => e.preventDefault()}>
      {items.map((i, k) => (
        <li key={`${i.value}|${k}`} role="option" aria-selected={i.value === value} className={`${k === active ? 'on' : ''}${i.free ? ' free' : ''}`} onClick={() => pick(i)}>
          {i.value}{i.hint && <small>{i.hint}</small>}</li>
      ))}
    </ul>, document.body)
}
