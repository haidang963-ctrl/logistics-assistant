import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Icon, { type IconName } from '../components/Icon'
import StatusBadge from '../components/StatusBadge'
import { Card, EmptyState, ErrorBox, Loading, PageHeader } from '../components/ui'
import { useAuth, useOrg } from '../lib/auth'
import { useToast } from '../components/toast'
import ReminderForm from '../components/ReminderForm'
import { ReminderBadges, useCanAct, useComplete } from '../components/ReminderDetail'
import { useNotifications } from '../lib/notifications'
import { KIND_SHORT, linkText, tabOf, type ReminderItem } from '../lib/reminders'
import { route, type Booking, type BookingListRow } from '../lib/bookings'
import { FLOW, statusMismatch, unitProgress } from '../lib/status'
import type { BookingStatus } from '../lib/database.types'
import { loadDispatch, unitText, type DispatchRow } from '../lib/dispatch'
import { CLOSED_STATUSES } from '../lib/labels'
import { errorText, supabase } from '../lib/supabase'
import { addDays, fmtDate, fmtDateTime, fmtTime, vnDayStart, vnToday } from '../lib/time'

interface Attention { booking: Booking; reason: string; noTruck?: boolean }

interface Data {
  active: number
  attention: Attention[]
  vehiclesToday: number
  myReminders: ReminderItem[]
  recent: Booking[]
  today: DispatchRow[]
}

const DONE: string[] = ['Delivered', 'Completed', 'Cancelled']

async function load(orgId: string, me: string): Promise<Data> {
  const closed = `(${CLOSED_STATUSES.map((s) => `"${s}"`).join(',')})`
  const todayStart = vnDayStart(vnToday())
  const tomorrowStart = vnDayStart(addDays(vnToday(), 1))

  const [active, recent, unitsToday, bookingsToday, tasks, today] = await Promise.all([
    supabase.from('bookings').select('*, booking_units(status, truck_plate, driver_name)').eq('org_id', orgId).not('status', 'in', closed).limit(2000),
    supabase.from('bookings').select('*').eq('org_id', orgId).order('updated_at', { ascending: false }).limit(8),
    supabase.from('booking_units').select('id, status', { count: 'exact' }).eq('org_id', orgId)
      .gte('pickup_at', todayStart).lt('pickup_at', tomorrowStart).neq('status', 'Cancelled'),
    // Bookings planned today whose units have no pickup time yet still count as vehicles today
    supabase.from('bookings').select('id, unit_count, booking_units(pickup_at)').eq('org_id', orgId)
      .gte('transport_at', todayStart).lt('transport_at', tomorrowStart).neq('status', 'Cancelled'),
    supabase.from('reminders').select('*, bookings(booking_code, customer_name), booking_units(seq, container_no, truck_plate), customers(name)')
      .eq('org_id', orgId).eq('status', 'open').order('remind_at').limit(2000),
    loadDispatch(orgId, vnToday(), vnToday()),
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
  for (const row of active.data ?? []) {
    const { booking_units: units, ...b } = row as unknown as BookingListRow
    const t = b.transport_at ? Date.parse(b.transport_at) : null
    // Units already on the road / delivered count as progress even if the booking status was not updated
    const stage = unitProgress(units ?? []).stage
    const moving = stage !== null && FLOW.indexOf(stage) >= FLOW.indexOf('In Transit')
    const note = statusMismatch(b.status, units ?? [])
    if (note?.level === 'warn')
      attention.push({ booking: b, reason: note.text })
    else if (t !== null && t < now && !DONE.includes(b.status) && b.status !== 'In Transit' && !moving)
      attention.push({ booking: b, reason: 'Đã quá giờ vận chuyển' })
    else if (t !== null && t < soon && (b.status === 'New' || b.status === 'Pending'))
      attention.push({ booking: b, reason: 'Sắp đến giờ nhưng chưa xác nhận' })
    else if (t !== null && t < soon && !DONE.includes(b.status) && !moving &&
      (!(units ?? []).length || (units as { status: string; truck_plate: string | null; driver_name: string | null }[])
        .some((u) => u.status !== 'Cancelled' && (!u.truck_plate || !u.driver_name))))
      attention.push({ booking: b, reason: 'Chưa điều xe', noTruck: true })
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
    myReminders: ((tasks.data ?? []) as unknown as ReminderItem[]).filter((r) => (r.assigned_to ?? r.created_by) === me),
    recent: recent.data ?? [],
    today,
  }
}

function Kpi({ icon, value, label, to, warn, danger }: { icon: IconName; value: number; label: string; to?: string; warn?: boolean; danger?: boolean }) {
  const inner = (
    <>
      <span className="kpi-icon"><Icon name={icon} size={20} /></span>
      <span><div className="kpi-value">{value}</div><div className="kpi-label">{label}</div></span>
    </>
  )
  const cls = `kpi ${warn && value > 0 ? 'warn' : ''} ${danger && value > 0 ? 'danger' : ''}`
  return to ? <Link to={to} className={cls}>{inner}</Link> : <div className={cls}>{inner}</div>
}

function BookingItem({ b, right }: { b: Booking; right: ReactNode }) {
  return (
    <li>
      <Link to={`/bookings/${b.id}`} className="list-item">
        <div className="li-top"><span className="li-title">{b.booking_code}</span>{right}</div>
        <div className="li-line"><span>{b.customer_name}{route(b) && ` · ${route(b)}`}</span></div>
      </Link>
    </li>
  )
}

export default function Dashboard() {
  const org = useOrg()
  const me = useAuth().session?.user.id ?? ''
  const toast = useToast()
  const { tick, refresh } = useNotifications()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [remindFor, setRemindFor] = useState<string | null>(null)

  const reload = useCallback(() => {
    load(org.orgId, me).then(setData).catch((e) => setError(errorText(e)))
  }, [org.orgId, me])
  useEffect(() => { reload() }, [reload, tick])
  const complete = useComplete(reload)
  const canAct = useCanAct()

  const now = Date.now()
  const mine = data?.myReminders ?? []
  const overdueR = mine.filter((r) => tabOf(r, now) === 'overdue')
  const todayR = mine.filter((r) => tabOf(r, now) === 'today')
  const in7 = Date.parse(vnDayStart(addDays(vnToday(), 8)))
  const soonR = mine.filter((r) => ['tomorrow', 'upcoming'].includes(tabOf(r, now)) && Date.parse(r.remind_at) < in7)

  return (
    <section>
      <PageHeader title="Tổng quan" subtitle={`Hôm nay, ${fmtDate(vnToday())}`}
        actions={org.canEdit && <Link to="/bookings/new" className="btn btn-primary btn-lg"><Icon name="plus" /> BOOKING MỚI</Link>} />
      <ErrorBox>{error}</ErrorBox>
      {!data && !error && <Loading />}
      {data && (
        <>
          <div className="kpis">
            <Kpi icon="box" value={data.active} label="Booking đang hoạt động" to="/bookings?status=open" />
            <Kpi icon="alert" value={data.attention.length} label="Booking cần chú ý" warn />
            <Kpi icon="truck" value={data.vehiclesToday} label="Xe chạy hôm nay" to="/dispatch" />
            <Kpi icon="alert" value={overdueR.length} label="Nhắc việc quá hạn" to="/reminders?tab=overdue" danger />
            <Kpi icon="clock" value={todayR.length} label="Nhắc việc hôm nay" to="/reminders?tab=today" />
            <Kpi icon="bell" value={soonR.length} label="Sắp tới (7 ngày)" to="/reminders?tab=tomorrow" />
          </div>

          <div className="dash-grid">
            <Card title={`Cần chú ý (${data.attention.length})`} flush>
              {data.attention.length === 0 ? (
                <EmptyState icon="alert" title="Không có booking nào cần chú ý" />
              ) : (
                <ul className="list">
                  {data.attention.slice(0, 8).map(({ booking: b, reason, noTruck }) => (
                    <li key={b.id} className="attention-item">
                      <Link to={`/bookings/${b.id}`} className="list-item">
                        <div className="li-top"><span className="li-title">{b.booking_code}</span><StatusBadge status={b.status} /></div>
                        <div className="li-line"><span>{b.customer_name} · {fmtDateTime(b.transport_at) || 'chưa có giờ'}</span></div>
                        <div className="reason">{reason}</div>
                      </Link>
                      {noTruck && org.canEdit && (
                        <button className="btn btn-sm attention-action" onClick={() => setRemindFor(b.id)}>
                          <Icon name="bell" size={14} /> Nhắc đặt xe</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title={`Lịch vận chuyển hôm nay (${data.today.length})`} flush
              actions={<Link to="/dispatch" className="small">Mở điều xe</Link>}>
              {data.today.length === 0 ? (
                <EmptyState icon="truck" title="Hôm nay không có chuyến nào" />
              ) : (
                <ul className="list">
                  {data.today.slice(0, 8).map((r) => (
                    <li key={r.key}>
                      <Link to={`/bookings/${r.booking.id}`} className="list-item">
                        <div className="li-top">
                          <span className="li-title"><span className="mono">{(r.ownTime || !r.unit ? fmtTime(r.time) : '') || '--:--'}</span> · {r.booking.booking_code}</span>
                          <StatusBadge status={(r.unit?.status ?? r.booking.status) as BookingStatus} />
                        </div>
                        <div className="li-line"><span>{route(r.booking) || r.booking.customer_name}</span></div>
                        <div className="li-line"><span>{r.unit ? unitText(r.unit) : `${r.booking.unit_count} × ${r.booking.vehicle_type ?? 'xe'} · chưa điều`}
                          {r.unit?.driver_name && ` · ${r.unit.driver_name}`}</span></div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title={`Nhắc việc hôm nay (${overdueR.length + todayR.length})`} flush className="full"
              actions={<Link to="/reminders" className="small">Mở Nhắc việc</Link>}>
              {overdueR.length + todayR.length === 0 ? (
                <EmptyState icon="clock" title="Hôm nay không có nhắc việc nào của bạn" />
              ) : (
                <ul className="list" data-testid="today-reminders">
                  {[...overdueR, ...todayR].slice(0, 8).map((r) => (
                    <li key={r.id} className="r-dash">
                      {canAct(r) && <button className="r-check" aria-label={`Hoàn thành: ${r.title}`} onClick={() => complete(r)}><Icon name="check" size={14} /></button>}
                      <Link to={`/reminders?r=${r.id}`} className="list-item">
                        <div className="li-top"><span className="li-title">{r.title}</span><ReminderBadges r={r} /></div>
                        <div className="li-line"><span className="kind-tag">{KIND_SHORT[r.kind]}</span>
                          <span>Nhắc {fmtDateTime(r.remind_at)} · Deadline {fmtDateTime(r.due_at)}{linkText(r) && ` · ${linkText(r)}`}</span></div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Cập nhật gần đây" flush className="full"
              actions={<Link to="/bookings" className="small">Tất cả booking</Link>}>
              {data.recent.length === 0 ? (
                <EmptyState title="Chưa có booking nào">Bấm BOOKING MỚI để tạo booking đầu tiên.</EmptyState>
              ) : (
                <ul className="list">
                  {data.recent.map((b) => (
                    <BookingItem key={b.id} b={b}
                      right={<span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                        <span className="muted small only-desktop">{fmtDateTime(b.updated_at)}</span><StatusBadge status={b.status} /></span>} />
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
      {remindFor && (
        <ReminderForm preset={{ booking_id: remindFor, kind: 'book_truck' }} onClose={() => setRemindFor(null)}
          onSaved={() => { setRemindFor(null); toast('Đã tạo nhắc việc.'); reload(); void refresh() }} />
      )}
    </section>
  )
}
