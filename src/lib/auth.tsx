import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { MemberRole } from './database.types'

export interface OrgContext {
  orgId: string
  orgName: string
  role: MemberRole
  canEdit: boolean
  isAdmin: boolean
}

interface AuthState {
  session: Session | null
  org: OrgContext | null
  loading: boolean
  error: string
}

const Ctx = createContext<AuthState>({ session: null, org: null, loading: true, error: '' })

export async function loadOrg(userId: string): Promise<OrgContext | null> {
  const { data, error } = await supabase
    .from('organization_members')
    .select('org_id, role, organizations(name)')
    .eq('user_id', userId)
    .order('created_at')
    .limit(1)
  if (error) throw error
  const m = data?.[0]
  if (!m) return null
  const org = m.organizations as unknown as { name: string } | null
  return {
    orgId: m.org_id,
    orgName: org?.name ?? '',
    role: m.role,
    canEdit: m.role !== 'viewer',
    isAdmin: m.role === 'owner' || m.role === 'admin',
  }
}

/** Mất mạng mà phiên đăng nhập đã hết hạn (không làm mới được): vẫn dùng phiên đã lưu để XEM dữ liệu đã lưu trên máy. */
function storedSession(): Session | null {
  if (navigator.onLine) return null
  try {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))
    const s = key ? JSON.parse(localStorage.getItem(key) ?? 'null') : null
    return s?.user?.id ? (s as Session) : null
  } catch { return null }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ session: null, org: null, loading: true, error: '' })

  useEffect(() => {
    let cancelled = false
    async function apply(session: Session | null) {
      if (!session) {
        if (!cancelled) setState({ session: null, org: null, loading: false, error: '' })
        return
      }
      try {
        const org = await loadOrg(session.user.id)
        if (!cancelled) setState({ session, org, loading: false, error: '' })
      } catch (e) {
        if (!cancelled) setState({ session, org: null, loading: false, error: (e as Error).message })
      }
    }
    const check = () => supabase.auth.getSession().then(({ data }) => apply(data.session ?? storedSession()))
    void check()
    // có mạng lại: làm mới phiên (nếu đang dùng phiên đã lưu khi mất mạng)
    window.addEventListener('online', check)
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // Token refreshes keep the same user; avoid reloading the organization each time.
      if (event === 'TOKEN_REFRESHED') setState((s) => ({ ...s, session }))
      else if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') void apply(session)
      // Đăng xuất: xoá bản sao dữ liệu xem khi mất mạng (src/lib/offline.ts)
      if (event === 'SIGNED_OUT') {
        localStorage.removeItem('la-offline-at-4')
        localStorage.removeItem('la-offline-month')
        localStorage.removeItem('la-offline-buy')
        if ('caches' in window) void caches.delete('la-data').catch(() => false)
      }
    })
    return () => {
      cancelled = true
      window.removeEventListener('online', check)
      data.subscription.unsubscribe()
    }
  }, [])

  return <Ctx.Provider value={state}>{children}</Ctx.Provider>
}

export const useAuth = () => useContext(Ctx)

/** Use inside pages rendered after login: organization is guaranteed. */
export function useOrg(): OrgContext {
  const { org } = useContext(Ctx)
  if (!org) throw new Error('No organization')
  return org
}
