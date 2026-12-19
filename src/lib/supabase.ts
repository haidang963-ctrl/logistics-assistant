import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && anonKey)

/** Opened from an invitation / password-reset email ("#...&type=invite"): read before the client clears the address */
export const AUTH_LINK_TYPE: string | null = typeof window === 'undefined' ? null
  : new URLSearchParams(window.location.hash.replace(/^#/, '')).get('type')

// Only the public anon key is ever used in the browser. Data is protected by RLS.
export const supabase = createClient<Database>(url ?? 'http://localhost', anonKey ?? 'missing-key', {
  auth: { persistSession: true, autoRefreshToken: true },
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
