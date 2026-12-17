import { createPortal } from 'react-dom'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from './Icon'
import { Dialog, EmptyState, ErrorBox, Loading } from './ui'
import type { NotificationRow } from '../lib/database.types'
import { loadNotifications, markRead, useNotifications } from '../lib/notifications'
import { errorText } from '../lib/supabase'
import { fmtDateTime } from '../lib/time'

/** Bell with the number of UNREAD notifications (separate from the overdue count shown on "Thêm") */
export function BellButton({ className = '' }: { className?: string }) {
  const { unread } = useNotifications()
  const [open, setOpen] = useState(false)
  const label = unread ? `Thông báo, ${unread} chưa đọc` : 'Thông báo'
  return (
    <>
      <button type="button" className={`bell ${className}`} onClick={() => setOpen(true)} aria-label={label} title={label}>
        <Icon name="bell" size={20} />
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
