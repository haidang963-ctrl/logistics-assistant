import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { useAuth, useOrg } from '../lib/auth'
import { useMobileKeyboard, useOnline } from '../lib/hooks'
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

export function BrandMark() {
  return <span className="brand-mark"><Icon name="truck" size={16} /></span>
}

export default function Layout({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const org = useOrg()
  const online = useOnline()
  useMobileKeyboard()
  const env = import.meta.env.VITE_APP_ENV
  const envBadge = env && env !== 'production' ? <span className="env-badge">{env}</span> : null

  return (
    <>
      <aside className="sidebar">
        <div className="brand"><BrandMark /><span>Logistics Assistant</span>{envBadge}</div>
        <nav aria-label="Điều hướng chính">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} title={n.label}>
              <Icon name={n.icon} /><span>{n.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-user">
          <div className="org">{org.orgName}</div>
          <div className="who" title={session?.user.email ?? ''}>{session?.user.email} · {ROLE_LABEL[org.role]}</div>
          <button onClick={() => supabase.auth.signOut()} title="Đăng xuất"><Icon name="logout" size={16} /><span>Đăng xuất</span></button>
        </div>
      </aside>

      <header className="topbar">
        <span className="brand"><BrandMark /> Logistics Assistant {envBadge}</span>
        <button className="btn-icon" onClick={() => supabase.auth.signOut()} aria-label="Đăng xuất"><Icon name="logout" /></button>
      </header>

      <main className="content">
        {!online && <div className="offline">Mất kết nối mạng. Thay đổi chưa lưu sẽ KHÔNG được lưu cho đến khi có mạng trở lại.</div>}
        {children}
      </main>

      <nav className="bottom-nav" aria-label="Điều hướng chính">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'}>
            <Icon name={n.icon} size={22} /><span>{n.short}</span>
          </NavLink>
        ))}
      </nav>
    </>
  )
}
