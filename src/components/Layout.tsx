import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth, useOrg } from '../lib/auth'
import { useMobileKeyboard, useOnline, useWide } from '../lib/hooks'
import { ROLE_LABEL } from '../lib/labels'
import { NotificationsProvider, useNotifications } from '../lib/notifications'
import { supabase } from '../lib/supabase'
import Icon, { type IconName } from './Icon'
import { BellButton, NotifySwitch } from './NotificationBell'
import { Dialog } from './ui'
import PasswordDialog from './PasswordDialog'
import BackupReminder from './BackupReminder'
import { WARM_EVERY_MS, offlineAt, warmOffline } from '../lib/offline'
import { loadPortDebt } from '../lib/portFees'
import { fmtDateTime } from '../lib/time'

interface NavItem { to: string; label: string; short: string; icon: IconName }

/** Desktop sidebar */
// Dang 22/12: Tổng quan trên laptop = bảng booking, nên không còn mục Booking riêng.
// U1 (trang tổng duyệt bản 3, Dang chốt 20/12): mục chính giống điện thoại, rồi việc hằng ngày,
// cuối cùng là phần chỉ có trên web (Báo cáo, Dữ liệu & Sao lưu, Quản trị).
const SIDEBAR: NavItem[] = [
  { to: '/', label: 'Tổng quan', short: 'Tổng quan', icon: 'home' },
  { to: '/calendar', label: 'Lịch', short: 'Lịch', icon: 'calendar' },
  { to: '/quotations', label: 'Báo giá', short: 'Báo giá', icon: 'tag' },
  { to: '/dispatch', label: 'Điều xe', short: 'Điều xe', icon: 'truck' },
  { to: '/reminders', label: 'Nhắc việc', short: 'Nhắc việc', icon: 'clock' },
  { to: '/kiem-dich', label: 'Kiểm Dịch Y Tế', short: 'Kiểm Dịch Y Tế', icon: 'note' },
  { to: '/phi-cang', label: 'Phí cảng & cược', short: 'Phí cảng', icon: 'cash' },
  { to: '/reports', label: 'Báo cáo', short: 'Báo cáo', icon: 'chart' },
  { to: '/data', label: 'Dữ liệu & Sao lưu', short: 'Dữ liệu', icon: 'db' },
  { to: '/admin', label: 'Quản trị', short: 'Quản trị', icon: 'shield' },
]
/** Sidebar group breaks: a thin line before these items */
const GROUP_START = new Set(['/dispatch', '/reports'])
/** Phone bottom nav: Tổng quan · Booking · Lịch · Báo giá + "Thêm" */
const BOTTOM: NavItem[] = [SIDEBAR[0], { to: '/bookings', label: 'Booking', short: 'Booking', icon: 'list' }, SIDEBAR[1], SIDEBAR[2]]
/** Inside "Thêm" on the phone. Báo cáo and Dữ liệu & Sao lưu are web only (still open by link). */
const MORE: NavItem[] = [
  { to: '/dispatch', label: 'Điều xe', short: 'Điều xe', icon: 'truck' },
  { to: '/reminders', label: 'Nhắc việc', short: 'Nhắc việc', icon: 'clock' },
  { to: '/kiem-dich', label: 'Kiểm Dịch Y Tế', short: 'Kiểm Dịch Y Tế', icon: 'note' },
  { to: '/phi-cang', label: 'Phí cảng & cược', short: 'Phí cảng', icon: 'cash' },
  { to: '/admin', label: 'Quản trị', short: 'Quản trị', icon: 'shield' },
]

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
  const { overdue, tick } = useNotifications()
  const [moreOpen, setMoreOpen] = useState(false)
  // Dang 22/12: laptop thu menu trái thành thanh biểu tượng (mặc định), nút » / « để mở / thu, nhớ lựa chọn
  const [rail, setRail] = useState(() => localStorage.getItem('la-rail') !== '0')
  useEffect(() => {
    document.documentElement.classList.toggle('rail', rail)
    localStorage.setItem('la-rail', rail ? '1' : '0')
  }, [rail])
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
    return () => clearInterval(t)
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
  // Số khoản phí cảng mình chi, chưa thu lại khách (Dang 22/12: ô ở Tổng quan chuyển thành số trên biểu tượng)
  const [owed, setOwed] = useState(0)
  useEffect(() => {
    let live = true
    loadPortDebt(org.orgId).then((d) => { if (live) setOwed(d?.owedCount ?? 0) }).catch(() => {})
    return () => { live = false }
  }, [org.orgId, loc.pathname, tick])
  const moreActive = MORE.some((m) => loc.pathname === m.to.split('#')[0])

  return (
    <>
      <aside className="sidebar">
        <div className="brand"><Link to="/" className="brand-home" title="Về Tổng quan" aria-label="Về Tổng quan"><BrandMark /><span className="brand-name">{org.orgName}</span></Link>{envBadge}</div>
        <button type="button" className="rail-toggle" onClick={() => setRail((v) => !v)} aria-pressed={rail}
          title={rail ? 'Mở rộng menu' : 'Thu gọn menu'} aria-label={rail ? 'Mở rộng menu' : 'Thu gọn menu'}>{rail ? '»' : '«'}</button>
        <nav aria-label="Điều hướng chính">
          {SIDEBAR.filter((n) => n.to !== '/admin' || org.isAdmin).map((n) => (
            <Fragment key={n.to}>
            <NavLink to={n.to} end={n.to === '/'} title={n.label} className={({ isActive }) => [GROUP_START.has(n.to) && 'nav-group', (isActive || (n.to === '/' && loc.pathname.startsWith('/bookings'))) && 'active'].filter(Boolean).join(' ')}>
              <Icon name={n.icon} /><span>{n.label}</span>
              {n.to === '/reminders' && overdue > 0 && <span className="nav-count" title={`${overdue} việc quá hạn`}>{overdue}</span>}
              {n.to === '/phi-cang' && owed > 0 && <span className="nav-count phi" title={`${owed} khoản phí chưa thu lại khách`}>{owed}</span>}
            </NavLink>
            {/* Dang 23/12: chuông nằm ngay dưới Tổng quan, đầu thanh dành cho logo công ty */}
            {n.to === '/' && <BellButton className="nav-bell" text="Thông báo" />}
            </Fragment>
          ))}
        </nav>
        <div className="sidebar-user">
          <div className="org">{org.orgName}</div>
          <div className="who" title={session?.user.email ?? ''}>{session?.user.email}</div>
          <div className="role">{ROLE_LABEL[org.role]}</div>
          <div className="sidebar-actions">
            <button onClick={() => setPwOpen(true)} title="Đổi mật khẩu"><Icon name="edit" size={16} /><span>Đổi mật khẩu</span></button>
            <button onClick={() => supabase.auth.signOut()} title="Đăng xuất"><Icon name="logout" size={16} /><span>Đăng xuất</span></button>
          </div>
        </div>
      </aside>

      <header className="topbar">
        <span className="brand"><BrandMark /> Logistics Assistant {envBadge}</span>
        <BellButton className="on-dark" />
      </header>

      <main className="content">
        {!online && <div className="offline" data-testid="offline-banner">Không có mạng – đang xem dữ liệu đã lưu{offlineAt() ? ` lúc ${fmtDateTime(offlineAt())}` : ''}.
          Chưa sửa / lưu được cho đến khi có mạng lại.</div>}
        {(wide || loc.pathname === '/') && <BackupReminder />}
        {children}
      </main>

      <nav className="bottom-nav" aria-label="Điều hướng chính">
        {BOTTOM.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'}>
            <Icon name={n.icon} size={22} /><span>{n.short}</span>
          </NavLink>
        ))}
        <button type="button" className={moreActive ? 'active' : ''} onClick={() => setMoreOpen(true)}
          aria-label={overdue ? `Thêm, có ${overdue} nhắc việc quá hạn` : 'Thêm'}>
          <span className="more-icon"><Icon name="more" size={22} />{overdue > 0 && <span className="dot" data-testid="more-dot" />}</span>
          <span>Thêm</span>
        </button>
      </nav>
      {moreOpen && <MoreSheet overdue={overdue} onClose={() => setMoreOpen(false)} onPassword={() => { setMoreOpen(false); setPwOpen(true) }} />}
      {pwOpen && <PasswordDialog onClose={() => setPwOpen(false)} />}
    </>
  )
}

function MoreSheet({ overdue, onClose, onPassword }: { overdue: number; onClose: () => void; onPassword: () => void }) {
  const nav = useNavigate()
  const { isAdmin } = useOrg()
  const go = (to: string) => { onClose(); nav(to) }
  return (
    <Dialog title="Thêm" onClose={onClose}>
      <ul className="more-list">
        {MORE.filter((m) => m.to !== '/admin' || isAdmin).map((m) => (
          <li key={m.to}>
            <button type="button" onClick={() => go(m.to)}>
              <Icon name={m.icon} size={20} /><span>{m.label}</span>
              {m.to === '/reminders' && overdue > 0 && <span className="more-badge">{overdue} quá hạn</span>}
              <Icon name="chevron" size={16} />
            </button>
          </li>
        ))}
        <li><NotifySwitch /></li>
        <li>
          <button type="button" onClick={onPassword}><Icon name="edit" size={20} /><span>Đổi mật khẩu</span><Icon name="chevron" size={16} /></button>
        </li>
        <li>
          <button type="button" onClick={() => { onClose(); void supabase.auth.signOut() }}>
            <Icon name="logout" size={20} /><span>Đăng xuất</span><Icon name="chevron" size={16} />
          </button>
        </li>
      </ul>
    </Dialog>
  )
}
