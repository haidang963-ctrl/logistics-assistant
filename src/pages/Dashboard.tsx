import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import StatusBadge from '../components/StatusBadge'
import { useOrg } from '../lib/auth'
import { route, type Booking } from '../lib/bookings'
import { CLOSED_STATUSES } from '../lib/labels'
import { errorText, supabase } from '../lib/supabase'
import { addDays, fmtDateTime, vnDayStart, vnToday } from '../lib/time'

interface Attention { booking: Booking; reason: string }

interface Data {
  active: number
  attention: Attention[]
  vehiclesToday: number
  pendingTasks: number
  recent: Booking[]
}

const DONE: string[] = ['Delivered', 'Completed', 'Cancelled']

async function load(orgId: string): Promise<Data> {
  const closed = `(${CLOSED_STATUSES.map((s) => `"${s}"`).join(',')})`
  const todayStart = vnDayStart(vnToday())
  const tomorrowStart = vnDayStart(addDays(vnToday(), 1))

  const [active, recent, unitsToday, bookingsToday, tasks] = await Promise.all([
    supabase.from('bookings').select('*').eq('org_id', orgId).not('status', 'in', closed).limit(2000),
    supabase.from('bookings').select('*').eq('org_id', orgId).order('updated_at', { ascending: false }).limit(8),
    supabase.from('booking_units').select('id, status', { count: 'exact' }).eq('org_id', orgId)
      .gte('pickup_at', todayStart).lt('pickup_at', tomorrowStart).neq('status', 'Cancelled'),
    // Bookings planned today whose units have no pickup time yet still count as vehicles today
    supabase.from('bookings').select('id, unit_count, booking_units(pickup_at)').eq('org_id', orgId)
      .gte('transport_at', todayStart).lt('transport_at', tomorrowStart).neq('status', 'Cancelled'),
    supabase.from('reminders').select('id', { count: 'exact', head: true }).eq('org_id', orgId).eq('done', false),
  ])
  for (const r of [active, recent, unitsToday, bookingsToday, tasks]) if (r.error) throw r.error

  let vehiclesToday = unitsToday.count ?? 0
  for (const b of bookingsToday.data ?? []) {
    const units = (b.booking_units ?? []) as { pickup_at: string | null }[]
    const withoutTime = units.filter((u) => !u.pickup_at).length
    vehiclesToday += units.length ? withoutTime : b.unit_count
  }

  const now = Date.now()
  const soon = now + 24 * 3600 * 1000
  const attention: Attention[] = []
  for (const b of active.data ?? []) {
    const t = b.transport_at ? Date.parse(b.transport_at) : null
    if (t !== null && t < now && !DONE.includes(b.status) && b.status !== 'In Transit')
      attention.push({ booking: b, reason: 'Đã quá giờ vận chuyển' })
    else if (t !== null && t < soon && (b.status === 'New' || b.status === 'Pending'))
      attention.push({ booking: b, reason: 'Sắp đến giờ nhưng chưa xác nhận' })
    else if (t !== null && t < soon && !b.supplier_name && b.status !== 'Delivered')
      attention.push({ booking: b, reason: 'Chưa có nhà vận tải' })
    else if (!b.transport_at && b.status !== 'Delivered')
      attention.push({ booking: b, reason: 'Chưa có thời gian vận chuyển' })
  }
  attention.sort((a, b) => (a.booking.transport_at ?? '').localeCompare(b.booking.transport_at ?? ''))

  return {
    active: active.data?.length ?? 0,
    attention,
    vehiclesToday,
    pendingTasks: tasks.count ?? 0,
    recent: recent.data ?? [],
  }
}

export default function Dashboard() {
  const org = useOrg()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    load(org.orgId).then(setData).catch((e) => setError(errorText(e)))
  }, [org.orgId])

  return (
    <section>
      <div className="page-head">
        <h1>Tổng quan</h1>
        {org.canEdit && (
          <Link to="/bookings/new" className="button primary big"><Icon name="plus" /> BOOKING MỚI</Link>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted">Đang tải…</p>}
      {data && (
        <>
          <div className="stats">
            <Link to="/bookings?status=open" className="stat"><b>{data.active}</b><span>Booking đang hoạt động</span></Link>
            <a href="#attention" className="stat"><b className={data.attention.length ? 'warn-text' : ''}>{data.attention.length}</b><span>Booking cần chú ý</span></a>
            <Link to="/dispatch" className="stat"><b>{data.vehiclesToday}</b><span>Xe chạy hôm nay</span></Link>
            <div className="stat"><b>{data.pendingTasks}</b><span>Việc cần làm</span></div>
          </div>

          <h2 id="attention">Cần chú ý</h2>
          {data.attention.length === 0 ? (
            <p className="panel muted">Không có booking nào cần chú ý.</p>
          ) : (
            <ul className="rows panel">
              {data.attention.slice(0, 15).map(({ booking: b, reason }) => (
                <li key={b.id}>
                  <Link to={`/bookings/${b.id}`} className="row-link">
                    <div className="row-main">
                      <strong>{b.booking_code}</strong> · {b.customer_name}
                      <div className="muted small">{route(b) || 'Chưa có tuyến'} · {fmtDateTime(b.transport_at) || 'Chưa có giờ'}</div>
                    </div>
                    <div className="row-side">
                      <StatusBadge status={b.status} />
                      <span className="warn-text small">{reason}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <h2>Cập nhật gần đây</h2>
          {data.recent.length === 0 ? (
            <p className="panel muted">Chưa có booking nào.</p>
          ) : (
            <ul className="rows panel">
              {data.recent.map((b) => (
                <li key={b.id}>
                  <Link to={`/bookings/${b.id}`} className="row-link">
                    <div className="row-main">
                      <strong>{b.booking_code}</strong> · {b.customer_name}
                      <div className="muted small">{route(b)}</div>
                    </div>
                    <div className="row-side">
                      <StatusBadge status={b.status} />
                      <span className="muted small">{fmtDateTime(b.updated_at)}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
