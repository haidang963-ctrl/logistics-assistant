// Phase 2B-2: system (browser) notifications, per device.
// Each device the user turned on shows every new reminder notification ONCE: the device remembers what it showed
// (localStorage). The server already creates each notification once (2A), so nothing new is needed in the database.
// Only while the app / tab is running (also in the background). No push when the app is closed.
import type { NotificationRow } from './database.types'
import { supabase } from './supabase'

export type NotifyRow = Pick<NotificationRow, 'id' | 'reminder_id' | 'title' | 'body' | 'created_at' | 'read_at'>

export interface DeviceState {
  on: boolean
  /** Turned on at: notifications created before that are never shown as system notifications */
  since: string
  /** Ids already shown on this device (newest last, capped) */
  shown: string[]
}
const KEEP = 500
/** More new notifications than this at once → one summary notification */
export const MAX_SINGLE = 3

const key = (userId: string) => `la.notify.${userId}`

export function supported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}
export function permission(): NotificationPermission | 'unsupported' {
  return supported() ? Notification.permission : 'unsupported'
}

export function readState(userId: string): DeviceState {
  try {
    const s = JSON.parse(localStorage.getItem(key(userId)) ?? '') as DeviceState
    if (typeof s.on === 'boolean' && typeof s.since === 'string' && Array.isArray(s.shown)) return s
  } catch { /* not set yet */ }
  return { on: false, since: '', shown: [] }
}
function writeState(userId: string, s: DeviceState) {
  localStorage.setItem(key(userId), JSON.stringify({ ...s, shown: s.shown.slice(-KEEP) }))
  window.dispatchEvent(new Event('la-notify-changed'))
}
/** On only when the device switch is on AND the browser allows it */
export const isOn = (userId: string) => readState(userId).on && permission() === 'granted'

/** Asks the browser (only after the user's tap). Returns the resulting permission. */
export async function enable(userId: string): Promise<NotificationPermission | 'unsupported'> {
  if (!supported()) return 'unsupported'
  const p = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
  // 1 minute margin for a device clock slightly ahead of the server
  if (p === 'granted') writeState(userId, { on: true, since: new Date(Date.now() - 60_000).toISOString(), shown: readState(userId).shown })
  return p
}
export function disable(userId: string) {
  writeState(userId, { ...readState(userId), on: false })
}

/**
 * Which notifications to show now: unread, created since the device was turned on, not shown here before.
 * Oldest first. Pure (unit tested).
 */
export function pickNew(rows: NotifyRow[], s: DeviceState): NotifyRow[] {
  if (!s.on || !s.since) return []
  const seen = new Set(s.shown)
  const since = Date.parse(s.since)
  return rows.filter((n) => !n.read_at && !seen.has(n.id) && Date.parse(n.created_at) >= since)
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
}

export const openUrl = (n: Pick<NotifyRow, 'reminder_id'>) => `/reminders?r=${n.reminder_id}`

async function showOne(title: string, body: string, url: string, tag: string) {
  const options: NotificationOptions = { body, tag, icon: '/pwa-192.png', badge: '/pwa-192.png', data: { url } }
  // Installed app / phone: through the service worker (Android Chrome and iPhone do not allow `new Notification`)
  const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined
  if (reg?.active) {
    await reg.showNotification(title, options)
    return
  }
  const n = new Notification(title, options)
  n.onclick = () => {
    window.focus()
    window.dispatchEvent(new CustomEvent('la-open', { detail: url }))
    n.close()
  }
}

let running = false
/** Called after each in-app check (≤ 60 s). Never throws. */
export async function showNewSystemNotifications(userId: string): Promise<number> {
  if (running || !userId || !isOn(userId)) return 0
  running = true
  try {
    const s = readState(userId)
    const { data, error } = await supabase.from('notifications').select('id, reminder_id, title, body, created_at, read_at')
      .is('read_at', null).gte('created_at', s.since).order('created_at').limit(50)
    if (error) return 0
    const fresh = pickNew((data ?? []) as NotifyRow[], s)
    if (!fresh.length) return 0
    // Remember first: even if showing fails, the same notification is never retried in a loop
    writeState(userId, { ...readState(userId), shown: [...readState(userId).shown, ...fresh.map((n) => n.id)] })
    try {
      if (fresh.length > MAX_SINGLE) {
        await showOne(`🔔 Bạn có ${fresh.length} thông báo nhắc việc mới`, 'Bấm để mở Nhắc việc', '/reminders', 'la-summary')
      } else {
        for (const n of fresh) await showOne(`🔔 ${n.title}`, n.body ?? '', openUrl(n), `la-${n.id}`)
      }
    } catch { /* blocked by the system: the in-app bell still has it */ }
    return fresh.length
  } finally {
    running = false
  }
}

/** Small test notification after turning on */
export async function showTest() {
  try { await showOne('🔔 Đã bật thông báo trên máy này', 'Nhắc việc sẽ hiện ở đây khi app đang mở.', '/reminders', 'la-test') } catch { /* ignore */ }
}
