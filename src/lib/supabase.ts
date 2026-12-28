import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && anonKey)

/** Opened from an invitation / password-reset email ("#...&type=invite"): read before the client clears the address */
export const AUTH_LINK_TYPE: string | null = typeof window === 'undefined' ? null
  : new URLSearchParams(window.location.hash.replace(/^#/, '')).get('type')

// Only the public anon key is ever used in the browser. Data is protected by RLS.
/** Mất mạng mà phiên đăng nhập đã quá giờ: báo tạm là còn hạn để thư viện không thử làm mới suốt ~30 giây.
 *  Chỉ đổi lúc đọc, không ghi lại; có mạng thì đọc đúng giờ thật và làm mới như thường. Máy chủ vẫn tự kiểm phiên. */
const storage = typeof localStorage === 'undefined' ? undefined : {
  getItem(key: string) {
    const raw = localStorage.getItem(key)
    if (!raw || navigator.onLine) return raw
    try {
      const s = JSON.parse(raw)
      const now = Math.floor(Date.now() / 1000)
      return s?.expires_at && s.expires_at < now + 600 ? JSON.stringify({ ...s, expires_at: now + 3600 }) : raw
    } catch { return raw }
  },
  setItem: (key: string, v: string) => localStorage.setItem(key, v),
  removeItem: (key: string) => localStorage.removeItem(key),
}

export const supabase = createClient<Database>(url ?? 'http://localhost', anonKey ?? 'missing-key', {
  auth: { persistSession: true, autoRefreshToken: true, storage },
})

/** Turn Supabase/Postgres errors into short Vietnamese messages. */
export function errorText(e: unknown): string {
  const err = e as { message?: string; code?: string }
  const msg = err?.message ?? String(e)
  if (err?.code === 'PT409' || msg.startsWith('CONFLICT:')) return msg.replace(/^CONFLICT:\s*/, '')
  if (err?.code === '42501' || /row-level security|permission denied/i.test(msg))
    return 'Bạn không có quyền thực hiện thao tác này.'
  if (err?.code === '23505') return 'Giá trị này đã tồn tại.'
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg))
    return 'Không kết nối được máy chủ. Dữ liệu CHƯA được lưu. Kiểm tra mạng rồi thử lại.'
  return msg
}
