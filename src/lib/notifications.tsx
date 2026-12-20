import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useToast } from '../components/toast'
import { useAuth, useOrg } from './auth'
import { showNewSystemNotifications } from './browserNotify'
import type { NotificationRow } from './database.types'
import { supabase } from './supabase'

/**
 * In-app reminder check (no Supabase Cron, no push):
 * calls check_my_reminders() when the app opens, when it comes back to the foreground and every 60 s while open.
 * The server creates each notification once (unique key), so many checks / several devices never duplicate.
 */
interface State {
  unread: number
  overdue: number
  /** increases after every check: pages refetch on it so other devices' changes show up within ~60 s */
  tick: number
  refresh: () => Promise<void>
}
const Ctx = createContext<State>({ unread: 0, overdue: 0, tick: 0, refresh: async () => {} })
export const useNotifications = () => useContext(Ctx)

export const CHECK_INTERVAL_MS = 60_000

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { orgId } = useOrg()
  const userId = useAuth().session?.user.id ?? ''
  const toast = useToast()
  const [state, setState] = useState({ unread: 0, overdue: 0, tick: 0 })
  const busy = useRef(false)

  const refresh = useCallback(async () => {
    if (busy.current || !navigator.onLine) return
    busy.current = true
    try {
      const { data, error } = await supabase.rpc('check_my_reminders', { p_org: orgId })
      if (error) throw error
      const r = data as { new: Pick<NotificationRow, 'id' | 'title' | 'body'>[]; unread: number; overdue: number }
      setState((s) => ({ unread: r.unread, overdue: r.overdue, tick: s.tick + 1 }))
      if (r.new.length === 1) toast(`🔔 ${r.new[0].title}`, 'info')
      else if (r.new.length > 1) toast(`🔔 Bạn có ${r.new.length} thông báo nhắc việc mới`, 'info')
      // Phase 2B: system notification on every device the user turned on (each device once)
      void showNewSystemNotifications(userId)
    } catch {
      // Network hiccup: the next check (≤ 60 s) catches up; nothing is lost because state lives on the server
    } finally {
      busy.current = false
    }
  }, [orgId, userId, toast])

  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => void refresh(), CHECK_INTERVAL_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }, [refresh])

  return <Ctx.Provider value={{ ...state, refresh }}>{children}</Ctx.Provider>
}

export async function loadNotifications(limit = 50): Promise<NotificationRow[]> {
  const { data, error } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(limit)
  if (error) throw error
  return data ?? []
}
export async function markRead(ids: string[]) {
  if (!ids.length) return
  const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids).is('read_at', null)
  if (error) throw error
}
