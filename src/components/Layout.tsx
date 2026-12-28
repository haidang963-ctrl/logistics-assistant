import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth, useOrg } from '../lib/auth'
import { useMobileKeyboard, useOnline, useWide } from '../lib/hooks'
import { ROLE_LABEL } from '../lib/labels'
import { NotificationsProvider, useNotifications } from '../lib/notifications'
import { supabase } from '../lib/supabase'
import Icon, { type IconName } from './Icon'
import { BellButton, NotifySwitch } from './NotificationBell'
import { PageHeader } from './ui'
import PasswordDialog from './PasswordDialog'
import BackupReminder from './BackupReminder'
import { WARM_EVERY_MS, offlineAt, warmOffline } from '../lib/offline'
import { loadPortDebt } from '../lib/portFees'
import { backupDue, lastBackupAt } from '../lib/backup'
import { fmtDateTime } from '../lib/time'

interface NavItem { to: string; label: string; short: string; icon: IconName }

/** Menu trái trên laptop (Dang duyệt 23/12, mẫu docs/mock/shipment): tên tiếng Anh; nhắc việc nằm trong Calendar;
 *  Điều xe không còn trên menu, trang /dispatch vẫn mở được bằng đường dẫn. */
const SIDEBAR: NavItem[] = [
  { to: '/', label: 'All shipment', short: 'Home', icon: 'home' },
  { to: '/calendar', label: 'Calendar', short: 'Calendar', icon: 'calendar' },
  { to: '/kiem-dich', label: 'Medical quarantine', short: 'Quarantine', icon: 'note' },
  { to: '/phi-cang', label: 'Port fees & deposits', short: 'Port fees', icon: 'cash' },
  { to: '/quotations', label: 'Quotations', short: 'Quotations', icon: 'tag' },
  { to: '/reports', label: 'Reports', short: 'Reports', icon: 'chart' },
  { to: '/data', label: 'Data', short: 'Data', icon: 'db' },
  { to: '/backup', label: 'Backup', short: 'Backup', icon: 'backup' },
  { to: '/admin', label: 'Admin', short: 'Admin', icon: 'shield' },
]
/** Sidebar group breaks: a thin line before these items */
const GROUP_START = new Set(['/kiem-dich', '/reports'])
/** Chỉ chủ và quản trị viên thấy */
const ADMIN_ONLY = new Set(['/backup', '/admin'])
const item = (to: string) => SIDEBAR.find((n) => n.to === to)!
/** Thanh dưới điện thoại: cùng thứ tự với menu laptop (Dang 23/12), phần còn lại nằm trong More */
const BOTTOM: NavItem[] = [item('/'), { to: '/bookings', label: 'Shipments', short: 'Shipments', icon: 'list' }, item('/calendar'), item('/kiem-dich'), item('/phi-cang')]
/** Trang More trên điện thoại */
const MORE: NavItem[] = ['/quotations', '/reports', '/data', '/backup', '/admin'].map(item)
/** Danh sách nhắc việc đầy đủ (/reminders) là một phần của Calendar */
const isOn = (to: string, path: string) => to === '/' ? path === '/' || path.startsWith('/bookings')
  : path === to || (to === '/calendar' && path === '/reminders')

/** Số khoản phí cảng mình chi, chưa thu lại khách */
function usePortOwed(): number {
  const org = useOrg()
  const { tick } = useNotifications()
  const { pathname } = useLocation()
  const [owed, setOwed] = useState(0)
  useEffect(() => {
    let live = true
    loadPortDebt(org.orgId).then((d) => { if (live) setOwed(d?.owedCount ?? 0) }).catch(() => {})
    return () => { live = false }
  }, [org.orgId, pathname, tick])
  return owed
}

/** Lần sao lưu gần nhất, hỏi lại mỗi lần mở menu. undefined = chưa biết, null = chưa sao lưu lần nào */
function useLastBackup(open: boolean): string | null | undefined {
  const { orgId, isAdmin } = useOrg()
  const [at, setAt] = useState<string | null | undefined>()
  useEffect(() => {
    if (!isAdmin) return
    let live = true
    const load = () => { lastBackupAt(orgId).then((t) => { if (live) setAt(t) }).catch(() => {}) }
    load()
    window.addEventListener('la-backup', load)
    return () => { live = false; window.removeEventListener('la-backup', load) }
  }, [orgId, isAdmin, open])
  return at
}

export function BrandMark() {
  return <span className="brand-mark"><img src="/brand-mark.png" alt="" width={28} height={28} /></span>
}

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <NotificationsProvider>
      <Shell>{children}</Shell>
    </NotificationsProvider>
  )
}

function Shell({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const org = useOrg()
  const online = useOnline()
  const { overdue, unread } = useNotifications()
  // Menu tự thu gọn: chỉ biểu tượng; rê chuột (hoặc phím Tab) vào thì mở đè lên trang; rời chuột hoặc chọn xong thì thu
  const [open, setOpen] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)
  const loc = useLocation()
  const navTo = useNavigate()
  useMobileKeyboard()
  const wide = useWide()
  // Xem khi mất mạng: có mạng thì tải sẵn booking đang làm (tối đa 15 phút một lần)
  useEffect(() => {
    if (!online) return
    void warmOffline(org.orgId)
    const t = setInterval(() => { if (document.visibilityState === 'visible') void warmOffline(org.orgId) }, WARM_EVERY_MS)
    const ready = () => void warmOffline(org.orgId)
    navigator.serviceWorker?.addEventListener('controllerchange', ready)
    return () => { clearInterval(t); navigator.serviceWorker?.removeEventListener('controllerchange', ready) }
  }, [online, org.orgId])
  // Tapping a system notification (Phase 2B) opens the reminder inside the running app
  useEffect(() => {
    const go = (url: unknown) => { if (typeof url === 'string' && url.startsWith('/')) navTo(url) }
    const onOpen = (e: Event) => go((e as CustomEvent).detail)
    const onSw = (e: MessageEvent) => { if (e.data?.type === 'la-open') go(e.data.url) }
    window.addEventListener('la-open', onOpen)
    navigator.serviceWorker?.addEventListener('message', onSw)
    return () => {
      window.removeEventListener('la-open', onOpen)
      navigator.serviceWorker?.removeEventListener('message', onSw)
    }
  }, [navTo])
  const env = import.meta.env.VITE_APP_ENV
  const envBadge = env && env !== 'production' ? <span className="env-badge">{env}</span> : null
  const owed = usePortOwed()
  const backupAt = useLastBackup(open)
  const moreActive = loc.pathname === '/more' || MORE.some((m) => loc.pathname === m.to)

  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand" aria-label="Logistics Assistant, về trang đầu">
          <BrandMark />
          <span className="brand-text"><b>LOGISTICS ASSISTANT {envBadge}</b><span>Quản lý vận tải và điều phối</span></span>
        </Link>
        {/* Laptop: chuông nằm trong Calendar (Dang 23/12), số chưa đọc hiện trên biểu tượng Calendar */}
        {!wide && <BellButton className="on-dark" />}
      </header>

      <aside className={`sidebar ${open ? 'open' : ''}`} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
        onFocus={(e) => { if (e.target.matches(':focus-visible')) setOpen(true) }}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
        <nav aria-label="Điều hướng chính">
          {SIDEBAR.filter((n) => !ADMIN_ONLY.has(n.to) || org.isAdmin).map((n) => (
            <Link key={n.to} to={n.to} onClick={() => setOpen(false)} aria-current={isOn(n.to, loc.pathname) ? 'page' : undefined}
              className={[GROUP_START.has(n.to) && 'nav-group', n.to === '/backup' && 'nav-backup', isOn(n.to, loc.pathname) && 'active'].filter(Boolean).join(' ')}>
              <Icon name={n.icon} size={22} /><span className="t">{n.label}
                {n.to === '/backup' && backupAt !== undefined && <small className={backupDue(backupAt) === null ? '' : 'cu'} data-testid="backup-at">{backupAt ? `Gần nhất ${fmtDateTime(backupAt)}` : 'Chưa sao lưu lần nào'}</small>}</span>
              {n.to === '/calendar' && (overdue > 0 || unread > 0) && <span className="nav-count" data-testid="cal-badge"
                title={[overdue && `${overdue} việc quá hạn`, unread && `${unread} thông báo chưa đọc`].filter(Boolean).join(', ')}>{Math.max(overdue, unread)}</span>}
              {n.to === '/phi-cang' && owed > 0 && <span className="nav-count phi" title={`${owed} khoản phí chưa thu lại khách`}>{owed}</span>}
            </Link>
          ))}
        </nav>
        <div className="sidebar-user">
          <div className="who"><Icon name="user" size={22} /><span className="t"><b>{ROLE_LABEL[org.role]}</b><small title={session?.user.email ?? ''}>{session?.user.email}</small></span></div>
          <button type="button" onClick={() => { setOpen(false); setPwOpen(true) }}><Icon name="edit" size={22} /><span className="t">Change password</span></button>
          <button type="button" onClick={() => supabase.auth.signOut()}><Icon name="logout" size={22} /><span className="t">Sign out</span></button>
        </div>
      </aside>

      <main className="content">
        {!online && <div className="offline" data-testid="offline-banner">Không có mạng – đang xem dữ liệu đã lưu{offlineAt() ? ` lúc ${fmtDateTime(offlineAt())}` : ''}.
          Chưa sửa / lưu được cho đến khi có mạng lại.</div>}
        {(wide || loc.pathname === '/') && <BackupReminder />}
        {children}
      </main>

      <nav className="bottom-nav" aria-label="Điều hướng chính">
        {BOTTOM.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => (isActive || (n.to === '/calendar' && loc.pathname === '/reminders') ? 'active' : '')}>
            <span className="more-icon"><Icon name={n.icon} size={22} />{n.to === '/calendar' && overdue > 0 && <span className="dot" title={`${overdue} việc quá hạn`} />}
              {n.to === '/phi-cang' && owed > 0 && <span className="dot phi" title={`${owed} khoản phí chưa thu lại khách`} />}</span><span>{n.short}</span>
          </NavLink>
        ))}
        <Link to="/more" className={moreActive ? 'active' : ''}>
          <span className="more-icon"><Icon name="more" size={22} /></span><span>More</span>
        </Link>
      </nav>
      {pwOpen && <PasswordDialog onClose={() => setPwOpen(false)} />}
    </>
  )
}

/** Trang More (điện thoại) */
export function More() {
  const { isAdmin } = useOrg()
  const [pwOpen, setPwOpen] = useState(false)
  return (
    <section>
      <PageHeader title="More" />
      <div className="card flush">
        <ul className="more-list">
          {MORE.filter((m) => !ADMIN_ONLY.has(m.to) || isAdmin).map((m) => (
            <li key={m.to}>
              <Link to={m.to}><Icon name={m.icon} size={20} /><span>{m.label}</span>
                <Icon name="chevron" size={16} /></Link>
            </li>
          ))}
        </ul>
      </div>
      <div className="card flush">
        <ul className="more-list">
          <li><NotifySwitch /></li>
          <li><button type="button" onClick={() => setPwOpen(true)}><Icon name="edit" size={20} /><span>Change password</span><Icon name="chevron" size={16} /></button></li>
          <li><button type="button" onClick={() => void supabase.auth.signOut()}><Icon name="logout" size={20} /><span>Sign out</span><Icon name="chevron" size={16} /></button></li>
        </ul>
      </div>
      {pwOpen && <PasswordDialog onClose={() => setPwOpen(false)} />}
    </section>
  )
}
