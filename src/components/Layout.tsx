import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { useAuth, useOrg } from '../lib/auth'
import { useOnline } from '../lib/hooks'
import { ROLE_LABEL } from '../lib/labels'
import { supabase } from '../lib/supabase'
import Icon, { type IconName } from './Icon'

const NAV: { to: string; label: string; short: string; icon: IconName }[] = [
  { to: '/', label: 'Tổng quan', short: 'Tổng quan', icon: 'home' },
  { to: '/bookings', label: 'Booking', short: 'Booking', icon: 'list' },
  { to: '/dispatch', label: 'Vận tải / Điều xe', short: 'Điều xe', icon: 'truck' },
  { to: '/quotations', label: 'Báo giá', short: 'Báo giá', icon: 'tag' },
  { to: '/data', label: 'Dữ liệu & Sao lưu', short: 'Dữ liệu', icon: 'db' },
]

export default function Layout({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const org = useOrg()
  const online = useOnline()
  const env = import.meta.env.VITE_APP_ENV

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          Logistics Assistant
          {env && env !== 'production' && <span className="env-badge">{env}</span>}
        </div>
        <nav>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'}>
              <Icon name={n.icon} /> <span>{n.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="small">{org.orgName}</div>
          <div className="small muted">{session?.user.email} · {ROLE_LABEL[org.role]}</div>
          <button className="link" onClick={() => supabase.auth.signOut()}><Icon name="logout" size={16} /> Đăng xuất</button>
        </div>
      </aside>

      <header className="mobile-top">
        <span className="brand">Logistics Assistant{env && env !== 'production' && <span className="env-badge">{env}</span>}</span>
        <button className="icon-btn" onClick={() => supabase.auth.signOut()} aria-label="Đăng xuất"><Icon name="logout" /></button>
      </header>

      <main>
        {!online && (
          <div className="banner warn">
            Mất kết nối mạng. Mọi thay đổi chưa lưu sẽ KHÔNG được lưu cho đến khi có mạng trở lại.
          </div>
        )}
        {children}
      </main>

      <nav className="bottom-nav">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'}>
            <Icon name={n.icon} size={22} />
            <span>{n.short}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
