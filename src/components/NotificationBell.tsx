import { createPortal } from 'react-dom'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from './Icon'
import { Dialog, EmptyState, ErrorBox, Loading } from './ui'
import type { NotificationRow } from '../lib/database.types'
import { loadNotifications, markRead, useNotifications } from '../lib/notifications'
import { disable, enable, isOn, permission, showTest } from '../lib/browserNotify'
import { useAuth } from '../lib/auth'
import { errorText } from '../lib/supabase'
import { fmtDateTime } from '../lib/time'

/** Bell with the number of UNREAD notifications (separate from the overdue count shown on "Thêm") */
export function BellButton({ className = '', text }: { className?: string; text?: string }) {
  const { unread } = useNotifications()
  const [open, setOpen] = useState(false)
  const label = unread ? `Thông báo, ${unread} chưa đọc` : 'Thông báo'
  return (
    <>
      <button type="button" className={`bell ${className}`} onClick={() => setOpen(true)} aria-label={label} title={label}>
        <Icon name="bell" size={text ? 18 : 20} />{text && <span className="bell-text">{text}</span>}
        {unread > 0 && <span className="bell-count" data-testid="bell-count">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {/* Portal: the bell sits inside the sticky top bar / sidebar, whose styles and stacking must not apply to the panel */}
      {open && createPortal(<NotificationPanel onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

function NotificationPanel({ onClose }: { onClose: () => void }) {
  const { refresh, tick } = useNotifications()
  const nav = useNavigate()
  const [items, setItems] = useState<NotificationRow[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    loadNotifications().then(setItems).catch((e) => setError(errorText(e)))
  }, [tick])

  async function openItem(n: NotificationRow) {
    try { await markRead([n.id]) } catch { /* opening still works */ }
    void refresh()
    onClose()
    nav(`/reminders?r=${n.reminder_id}`)
  }
  async function readAll() {
    try {
      await markRead((items ?? []).filter((n) => !n.read_at).map((n) => n.id))
      setItems(await loadNotifications())
      void refresh()
    } catch (e) { setError(errorText(e)) }
  }
  const unread = (items ?? []).filter((n) => !n.read_at).length

  return (
    <Dialog title="Thông báo" onClose={onClose}
      footer={<>
        <button type="button" className="btn" onClick={readAll} disabled={!unread}>Đánh dấu tất cả đã đọc</button>
        <button type="button" className="btn btn-primary" onClick={() => { onClose(); nav('/reminders') }}>Mở Nhắc việc</button>
      </>}>
      <NotifySwitch compact />
      <ErrorBox>{error}</ErrorBox>
      {!items && !error && <Loading />}
      {items && items.length === 0 && <EmptyState icon="bell" title="Chưa có thông báo nào" />}
      {items && items.length > 0 && (
        <ul className="notif-list">
          {items.map((n) => (
            <li key={n.id}>
              <button type="button" className={`notif ${n.read_at ? '' : 'unread'} k-${n.kind}`} onClick={() => openItem(n)}>
                <span className="notif-title">{n.title}</span>
                {n.body && <span className="notif-body">{n.body}</span>}
                <span className="notif-time">{fmtDateTime(n.created_at)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}

const subscribe = (cb: () => void) => {
  window.addEventListener('la-notify-changed', cb)
  window.addEventListener('focus', cb)
  return () => { window.removeEventListener('la-notify-changed', cb); window.removeEventListener('focus', cb) }
}

/** "Bật thông báo trên máy này" (Phase 2B): asks the browser only when tapped; each device on / off separately */
export function NotifySwitch({ compact = false }: { compact?: boolean }) {
  const me = useAuth().session?.user.id ?? ''
  const { refresh } = useNotifications()
  const on = useSyncExternalStore(subscribe, () => isOn(me))
  const perm = useSyncExternalStore(subscribe, () => permission())
  const [msg, setMsg] = useState('')

  async function toggle() {
    setMsg('')
    if (on) { disable(me); return }
    const p = await enable(me)
    if (p === 'granted') { await showTest(); void refresh() }
    else if (p === 'denied') setMsg('Trình duyệt đang chặn thông báo. Bấm biểu tượng ổ khoá cạnh địa chỉ trang → Thông báo → Cho phép, rồi bấm lại.')
    else if (p === 'unsupported') setMsg(UNSUPPORTED)
  }
  const note = msg || (perm === 'unsupported' ? UNSUPPORTED : perm === 'denied' && !on ? 'Trình duyệt đang chặn thông báo trên máy này.' : '')
  return (
    <div className={`notify-switch ${compact ? 'compact' : ''}`}>
      <button type="button" className={`notify-btn ${on ? 'on' : ''}`} onClick={toggle} aria-pressed={on} data-testid="notify-switch"
        disabled={perm === 'unsupported'}>
        <Icon name="bell" size={18} />
        <span>{on ? 'Thông báo trên máy này: ĐANG BẬT' : 'Bật thông báo trên máy này'}</span>
        {on && <span className="notify-off">Tắt</span>}
      </button>
      {note && <p className="notify-note">{note}</p>}
    </div>
  )
}
const UNSUPPORTED = 'Máy / trình duyệt này chưa hỗ trợ thông báo. Trên iPhone: thêm app vào Màn hình chính (iOS 16.4 trở lên) rồi mở app từ đó.'
