import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon, { type IconName } from '../components/Icon'
import StatusBadge from '../components/StatusBadge'
import { Card, EmptyState, ErrorBox, Loading, PageHeader } from '../components/ui'
import { useAuth, useOrg } from '../lib/auth'
import { useToast } from '../components/toast'
import ReminderForm from '../components/ReminderForm'
import { ReminderBadges, useCanAct, useComplete } from '../components/ReminderDetail'
import { useNotifications } from '../lib/notifications'
import { KIND_SHORT, MAIN_KINDS, inNext7Days, isOverdue, linkText, tabOf, type ReminderItem } from '../lib/reminders'
import { route, type Booking, type BookingListRow } from '../lib/bookings'
import { anchorText, loadAnchoredContainers, type BrotexContainer } from '../lib/brotex'
import { brotexTitle } from '../components/BrotexContainer'
import { FLOW, statusMismatch, unitProgress } from '../lib/status'
import type { BookingStatus } from '../lib/database.types'
import { loadDispatch, unitText, type DispatchRow } from '../lib/dispatch'
import { CLOSED_STATUSES } from '../lib/labels'
import { errorText, supabase } from '../lib/supabase'
import { addDays, fmtDate, fmtDateTime, fmtTime, vnDayStart, vnToday } from '../lib/time'

interface Attention { booking: Booking; reason: string; noTruck?: boolean }

// Gói 2B (docs/GOI-1-VA-GOI-2.md): 3 blocks – Việc gấp, Xe chạy hôm nay và ngày mai, Cont đang neo (Brotex).
interface Data {
  attention: Attention[]
  myReminders: ReminderItem[]
  trips: DispatchRow[]
  anchored: BrotexContainer[]
}

const DONE: string[] = ['Delivered', 'Completed', 'Cancelled']

async function load(orgId: string, me: string): Promise<Data> {
  const closed = `(${CLOSED_STATUSES.map((s) => `"${s}"`).join(',')})`

  const [active, tasks, trips, anchored] = await Promise.all([
    supabase.from('bookings').select('*, booking_units(status, truck_plate, driver_name)').eq('org_id', orgId).not('status', 'in', closed).limit(2000),
    supabase.from('reminders').select('*, bookings(booking_code, customer_name), booking_units(seq, container_no, truck_plate), customers(name)')
      .eq('org_id', orgId).eq('status', 'open').order('remind_at').limit(2000),
    loadDispatch(orgId, vnToday(), addDays(vnToday(), 1)),
    loadAnchoredContainers(orgId),
  ])
  for (const r of [active, tasks]) if (r.error) throw r.error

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
    attention,
    myReminders: ((tasks.data ?? []) as unknown as ReminderItem[]).filter((r) => (r.assigned_to ?? r.created_by) === me),
    trips: trips.filter((t) => t.unit?.status !== 'Cancelled'),
    anchored,
  }
}

/** "Hôm nay" / "Ngày mai" for a trip time (Vietnam dates) */
function dayLabel(iso: string | null): string {
  if (!iso) return 'Chưa có giờ'
  return Date.parse(iso) < Date.parse(vnDayStart(addDays(vnToday(), 1))) ? 'Hôm nay' : 'Ngày mai'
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
  const soonR = mine.filter((r) => inNext7Days(r, now))
  // Việc gấp: overdue first, then today; only the 4 main kinds (old kinds stay on the Nhắc việc page)
  const urgent = [...overdueR, ...todayR].filter((r) => MAIN_KINDS.includes(r.kind))

  return (
    <section>
      <PageHeader title="Tổng quan" subtitle={`Hôm nay, ${fmtDate(vnToday())}`}
        actions={org.canEdit && <Link to="/bookings/new" className="btn btn-primary btn-lg"><Icon name="plus" /> BOOKING MỚI</Link>} />
      <ErrorBox>{error}</ErrorBox>
      {!data && !error && <Loading />}
      {data && (
        <>
          <div className="kpis">
            <Kpi icon="alert" value={overdueR.length} label="Nhắc việc quá hạn" to="/reminders?tab=overdue" danger />
            <Kpi icon="clock" value={todayR.length} label="Nhắc việc hôm nay" to="/reminders?tab=today" />
            <Kpi icon="bell" value={soonR.length} label="Sắp tới (7 ngày)" to="/reminders?xem=7ngay" />
          </div>

          <div className="dash-grid">
            <Card title={`Việc gấp (${urgent.length + data.attention.length})`} flush className="full"
              actions={<Link to="/reminders" className="small">Mở Nhắc việc</Link>}>
              {urgent.length + data.attention.length === 0 ? (
                <EmptyState icon="check" title="Không có việc gấp" />
              ) : (
                <ul className="list" data-testid="urgent">
                  {urgent.map((r) => (
                    <li key={r.id} className={`r-dash ${isOverdue(r, now) ? 'is-overdue' : ''}`} data-testid="urgent-reminder">
                      {canAct(r) && <button className="r-check" aria-label={`Hoàn thành: ${r.title}`} onClick={() => complete(r)}><Icon name="check" size={14} /></button>}
                      <Link to={`/reminders?r=${r.id}`} className="list-item">
                        <div className="li-top"><span className="li-title">{r.title}</span><ReminderBadges r={r} /></div>
                        <div className="li-line"><span className="kind-tag">{KIND_SHORT[r.kind]}</span>
                          <span className={isOverdue(r, now) ? 'danger-text' : ''}>Deadline {fmtDateTime(r.due_at)}</span>
                          {linkText(r) && <span>· {linkText(r)}</span>}</div>
                      </Link>
                    </li>
                  ))}
                  {data.attention.slice(0, 8).map(({ booking: b, reason, noTruck }) => (
                    <li key={b.id} className="attention-item" data-testid="urgent-booking">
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

            <Card title={`Xe chạy hôm nay và ngày mai (${data.trips.length})`} flush className={data.anchored.length ? '' : 'full'}
              actions={<Link to="/dispatch" className="small">Mở điều xe</Link>}>
              {data.trips.length === 0 ? (
                <EmptyState icon="truck" title="Hôm nay và ngày mai không có chuyến nào" />
              ) : (
                <ul className="list" data-testid="trips">
                  {data.trips.slice(0, 20).map((r) => {
                    const noDriver = !r.unit?.driver_name
                    return (
                      <li key={r.key} className={noDriver ? 'no-driver' : ''} data-testid="trip">
                        <Link to={`/bookings/${r.booking.id}`} className="list-item">
                          <div className="li-top">
                            <span className="li-title"><span className="day-tag">{dayLabel(r.time)}</span>{' '}
                              <span className="mono">{(r.ownTime || !r.unit ? fmtTime(r.time) : '') || '--:--'}</span> · {r.booking.booking_code}</span>
                            <StatusBadge status={(r.unit?.status ?? r.booking.status) as BookingStatus} />
                          </div>
                          <div className="li-line"><span>{route(r.booking) || r.booking.customer_name}</span></div>
                          <div className="li-line"><span>{r.unit ? unitText(r.unit) : `${r.booking.unit_count} × ${r.booking.vehicle_type ?? 'xe'}`}
                            {' · '}{noDriver ? <strong className="danger-text">Chưa có tài xế</strong> : r.unit!.driver_name}</span></div>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
              {data.trips.length > 20 && <div style={{ padding: 12 }}><Link to="/dispatch" className="small">Xem tất cả {data.trips.length} chuyến</Link></div>}
            </Card>

            {data.anchored.length > 0 && (
              <Card title={`Cont đang neo (${data.anchored.length})`} flush>
                <ul className="list" data-testid="anchored">
                  {data.anchored.slice(0, 20).map((c) => (
                    <li key={c.unit_id} data-testid="anchored-cont">
                      <Link to={`/bookings/${c.booking_id}`} className="list-item">
                        <div className="li-top"><span className="li-title">{brotexTitle(c)}</span>
                          <span className={`tag ${(c.anchor_days ?? 0) >= 1 ? 'warn-tag' : ''}`}>Neo: {anchorText(c)}</span></div>
                        <div className="li-line"><span>{c.booking_code} · đóng {fmtDateTime(c.packed_at)}</span></div>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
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
