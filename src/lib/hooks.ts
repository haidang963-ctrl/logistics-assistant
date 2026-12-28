import { useEffect, useRef, useState } from 'react'

/** Browser online/offline state */
export function useOnline(): boolean {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

/** Warn before closing/reloading the tab while there are unsaved changes */
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])
}

const TEXT_INPUT = /^(text|search|tel|email|number|password|url|date|time|datetime-local)$/

/**
 * Phone keyboard handling (iPhone priority):
 * - while a text field has focus, add `kb-open` to <body> (CSS hides the bottom nav and docks the save bar)
 * - track how much of the layout viewport the keyboard covers (`--kb-offset`) so the save bar stays above it
 * - after the keyboard opens, scroll the focused field so the sticky save bar never covers it
 */
export function useMobileKeyboard() {
  useEffect(() => {
    const root = document.documentElement
    const vv = window.visualViewport
    const isPhone = () => window.innerWidth <= 760
    const isText = (el: Element | null): el is HTMLElement =>
      !!el && ((el instanceof HTMLInputElement && TEXT_INPUT.test(el.type)) || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)

    let kbSeen = false // the keyboard actually appeared since the field got focus
    const updateOffset = () => {
      const off = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0
      root.style.setProperty('--kb-offset', `${Math.round(off)}px`)
      root.style.setProperty('--vv-h', `${Math.round(vv?.height ?? window.innerHeight)}px`)
      if (!document.body.classList.contains('kb-open')) return
      // Keyboard closed while the field keeps focus (Android back button, iPad hide-keyboard key): restore the layout
      const kbVisible = !!vv && window.innerHeight - vv.height > 120
      if (kbVisible) kbSeen = true
      else if (kbSeen) closeKb()
    }
    const closeKb = () => {
      kbSeen = false
      document.body.classList.remove('kb-open')
      root.style.setProperty('--kb-offset', '0px')
    }
    const keepVisible = (el: HTMLElement) => {
      if (el.closest('.dialog')) return el.scrollIntoView({ block: 'nearest' }) // dialogs scroll on their own
      const r = el.getBoundingClientRect()
      const bar = document.querySelector('.save-bar')
      const barTop = bar ? bar.getBoundingClientRect().top : (vv?.height ?? window.innerHeight)
      const topbar = document.querySelector('.topbar')
      const top = topbar ? topbar.getBoundingClientRect().bottom : 0
      if (r.bottom > barTop - 12) window.scrollBy({ top: r.bottom - barTop + 24 })
      else if (r.top < top + 8) window.scrollBy({ top: r.top - top - 24 })
    }
    let blurTimer = 0
    const onFocusIn = (e: FocusEvent) => {
      if (!isPhone() || !isText(e.target as Element)) return
      window.clearTimeout(blurTimer)
      if (!document.body.classList.contains('kb-open')) kbSeen = false
      document.body.classList.add('kb-open')
      const el = e.target as HTMLElement
      window.setTimeout(() => { updateOffset(); keepVisible(el) }, 320) // after the keyboard animation
    }
    const onFocusOut = () => {
      blurTimer = window.setTimeout(() => {
        if (!isText(document.activeElement)) closeKb()
      }, 120)
    }
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
    vv?.addEventListener('resize', updateOffset)
    vv?.addEventListener('scroll', updateOffset)
    return () => {
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
      vv?.removeEventListener('resize', updateOffset)
      vv?.removeEventListener('scroll', updateOffset)
      document.body.classList.remove('kb-open')
    }
  }, [])
}

/** True on phone-sized screens (evaluated once per mount) */
export function isPhoneWidth(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches
}

/** Dang 22/12: màn hình rộng (laptop, > 760px), theo dõi khi đổi cỡ cửa sổ */
export function useWide(): boolean {
  const q = '(min-width: 761px)'
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q)
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return wide
}

/** Dang 25/12: danh sách tự lấy dữ liệu mới (shipment người khác vừa nhập, sửa ở máy khác) mà không cần Ctrl+Shift+R:
 *  khi quay lại tab / app, khi có mạng lại, và mỗi `everyMs` lúc trang đang mở. Bỏ qua khi tab ẩn hoặc mất mạng. */
/** Có mạng lại: tải dữ liệu mới thay cho bản đã lưu trên máy */
export function useReconnect(refresh: () => void) {
  const cb = useRef(refresh)
  useEffect(() => { cb.current = refresh })
  useEffect(() => {
    const go = () => cb.current()
    window.addEventListener('online', go)
    return () => window.removeEventListener('online', go)
  }, [])
}
export function useAutoRefresh(refresh: () => void, everyMs = 60e3) {
  const cb = useRef(refresh)
  useEffect(() => { cb.current = refresh })
  useEffect(() => {
    let last = Date.now()
    const go = (minGap: number) => {
      if (document.visibilityState !== 'visible' || !navigator.onLine || Date.now() - last < minGap) return
      last = Date.now()
      cb.current()
    }
    const back = () => go(5e3)
    const t = window.setInterval(() => go(everyMs - 1e3), everyMs)
    document.addEventListener('visibilitychange', back)
    window.addEventListener('focus', back)
    window.addEventListener('online', back)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('focus', back)
      window.removeEventListener('online', back)
    }
  }, [everyMs])
}
