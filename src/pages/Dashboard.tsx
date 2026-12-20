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
import { KIND_SHORT, MAIN_KINDS, isOverdue, linkText, tabOf, type ReminderItem } from '../lib/reminders'
import { type Booking, type BookingListRow } from '../lib/bookings'
import { orgHasBrotex } from '../lib/brotex'
import { exportBrotexGateExcel } from '../lib/bookingExcel'
import { downloadBackup } from '../lib/backup'
import { FLOW, statusMismatch, unitProgress } from '../lib/status'
import { CLOSED_STATUSES } from '../lib/labels'
import { errorText, supabase } from '../lib/supabase'
import { fmtDate, fmtDateTime, vnDayStart, vnToday } from '../lib/time'

interface Attention { booking: Booking; reason: string; noTruck?: boolean }

// U1 (docs/UI-HYBRID-DE-XUAT.md + trang tổng duyệt bản 3): 4 ô có số, "Hôm nay cần xử lý" tối đa 5 dòng
// (chỉ 4 loại nhắc quan trọng), "Booking cần theo dõi" (laptop), nút xuất Excel. Không đổi dữ liệu.
interface Data {
  attention: Attention[]
  watch: Attention[]
  myReminders: ReminderItem[]
  openCount: number
  createdToday: number
  quotesSent: number
}

const DONE: string[] = ['Delivered', 'Completed', 'Cancelled']

async function load(orgId: string, me: string): Promise<Data> {
  const closed = `(${CLOSED_STATUSES.map((s) => `"${s}"`).join(',')})`

  const [active, tasks, created, quotes] = await Promise.all([
    supabase.from('bookings').select('*, booking_units(status, truck_plate, driver_name)').eq('org_id', orgId).not('status', 'in', closed).limit(2000),
    supabase.from('reminders').select('*, bookings(booking_code, customer_name), booking_units(seq, container_no, truck_plate), customers(name)')
      .eq('org_id', orgId).eq('status', 'open').order('remind_at').limit(2000),
    supabase.from('bookings').select('id', { count: 'exact', head: true }).eq('org_id', orgId).gte('created_at', vnDayStart(vnToday())),
    // Báo giá cho khách đã gửi, chờ khách trả lời (bảng có từ migration 0012; lỗi thì coi như 0)
    supabase.from('customer_quotes' as never).select('id', { count: 'exact', head: true }).eq('org_id', orgId).eq('status', 'sent'),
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
  // Booking cần theo dõi: booking có vấn đề trước, rồi các booking còn lại theo giờ vận chuyển gần nhất
  const flagged = new Set(attention.map((a) => a.booking.id))
  const rest = ((active.data ?? []) as unknown as BookingListRow[])
    .filter((b) => !flagged.has(b.id))
    .sort((a, b) => (a.transport_at ?? '9999').localeCompare(b.transport_at ?? '9999'))
    .map((b) => ({ booking: b as Booking, reason: '' }))

  return {
    attention,
    watch: [...attention, ...rest],
    myReminders: ((tasks.data ?? []) as unknown as ReminderItem[]).filter((r) => (r.assigned_to ?? r.created_by) === me),
    openCount: (active.data ?? []).length,
    createdToday: created.count ?? 0,
    quotesSent: quotes.error ? 0 : quotes.count ?? 0,
  }
}

const TODAY_MAX = 5

function Tile({ icon, title, sub, count, to }: { icon: IconName; title: string; sub: string; count?: number; to: string }) {
  return (
    <Link to={to} className="ov-tile" data-testid={`tile-${icon}`}>
      <span className="ov-tile-icon"><Icon name={icon} size={22} /></span>
      <span className="ov-tile-text"><b>{title}</b><span>{sub}</span></span>
      {count !== undefined && count > 0 && <span className="ov-count" aria-label={`${count}`}>{count}</span>}
    </Link>
  )
}

export default function Dashboard() {
  const org = useOrg()
  const session = useAuth().session
  const me = session?.user.id ?? ''
  const toast = useToast()
  const { tick, refresh } = useNotifications()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [remindFor, setRemindFor] = useState<string | null>(null)
  const [hasBrx, setHasBrx] = useState(false)
  const [busy, setBusy] = useState('')

  const reload = useCallback(() => {
    load(org.orgId, me).then(setData).catch((e) => setError(errorText(e)))
  }, [org.orgId, me])
  useEffect(() => { reload() }, [reload, tick])
  useEffect(() => { orgHasBrotex(org.orgId).then(setHasBrx).catch(() => setHasBrx(false)) }, [org.orgId])
  const complete = useComplete(reload)
  const canAct = useCanAct()
  const isOwner = org.role === 'owner'

  const now = Date.now()
  const mine = data?.myReminders ?? []
  // Hôm nay cần xử lý: quá hạn trước rồi hôm nay; chỉ 4 loại chính (đặt xe, cut-off, trả rỗng, hạn lệnh / neo)
  const urgent = mine.filter((r) => MAIN_KINDS.includes(r.kind) && ['overdue', 'today'].includes(tabOf(r, now)))
    .sort((a, b) => Number(isOverdue(b, now)) - Number(isOverdue(a, now)))
  const shown = urgent.slice(0, TODAY_MAX)

  async function exportGate(purpose: 'pack' | 'deliver') {
    const what = purpose === 'pack' ? 'đóng hàng' : 'kéo giao'
    setBusy(what); setError('')
    try {
      const r = await exportBrotexGateExcel(org.orgId, { status: 'open' }, purpose)
      toast(r.rows ? `Đã xuất Brotex ${what}: ${r.rows} cont` : `Chưa có cont Brotex nào đã điều xe ${what}`)
    } catch (e) { setError(errorText(e)) } finally { setBusy('') }
  }
  async function exportAll() {
    setBusy('toàn bộ'); setError('')
    try {
      const r = await downloadBackup({ orgId: org.orgId, orgName: org.orgName, userEmail: session?.user.email ?? '', withHistory: false, reason: 'Xuất toàn bộ từ Tổng quan' })
      toast(`Đã tải ${r.fileName} (${r.rows} dòng).`)
    } catch (e) { setError(errorText(e)) } finally { setBusy('') }
  }

  const exports = (hasBrx || isOwner) && (
    <div className="ov-export">
      {hasBrx && <button className="btn" disabled={!!busy} onClick={() => exportGate('pack')} data-testid="xls-pack"
        title="Excel gửi khách: tài xế / xe / cont đóng hàng Brotex của các booking chưa hoàn thành"><Icon name="download" size={16} /> Brotex đóng hàng</button>}
      {hasBrx && <button className="btn" disabled={!!busy} onClick={() => exportGate('deliver')} data-testid="xls-deliver"
        title="Excel gửi khách: tài xế / xe / cont kéo giao Brotex của các booking chưa hoàn thành"><Icon name="download" size={16} /> Brotex kéo giao</button>}
      {isOwner && <button className="btn btn-danger" disabled={!!busy} onClick={exportAll} data-testid="xls-all"
        title="File sao lưu Excel toàn bộ dữ liệu (nội bộ, không gửi khách)"><Icon name="download" size={16} /> Xuất toàn bộ</button>}
      {busy && <span className="muted small">Đang xuất {busy}…</span>}
    </div>
  )

  return (
    <section className="ov">
      <PageHeader title="Tổng quan" subtitle={`Hôm nay, ${fmtDate(vnToday())}`}
        actions={<span className="only-desktop">{exports}</span>} />
      <ErrorBox>{error}</ErrorBox>
      {!data && !error && <Loading />}
      {data && (
        <>
          <div className="ov-tiles">
            {org.canEdit
              ? <Tile icon="plus" title="New Booking" sub="Tạo booking mới" count={data.createdToday} to="/bookings/new" />
              : <Tile icon="plus" title="Booking mới hôm nay" sub="Tạo hôm nay" count={data.createdToday} to="/bookings" />}
            <Tile icon="list" title="Current Booking" sub="Chưa hoàn thành" count={data.openCount} to="/bookings?status=open" />
            <Tile icon="calendar" title="Lịch" sub="Lịch làm hàng" to="/calendar" />
            <Tile icon="tag" title="Báo giá" sub="Nhà cung cấp · Khách" count={data.quotesSent} to="/quotations" />
          </div>
          <div className="only-mobile">{exports}</div>

          <div className="ov-grid">
            <Card title="Hôm nay cần xử lý" flush
              actions={<Link to="/reminders" className="small">{urgent.length > TODAY_MAX ? `${shown.length} / ${urgent.length} · Xem tất cả` : 'Mở Nhắc việc'}</Link>}>
              {shown.length === 0 ? (
                <EmptyState icon="check" title="Không có việc gấp" />
              ) : (
                <ul className="list ov-today" data-testid="urgent">
                  {shown.map((r) => (
                    <li key={r.id} className={`r-dash ${isOverdue(r, now) ? 'is-overdue' : ''}`} data-testid="urgent-reminder">
                      {canAct(r) && <button className="r-check" aria-label={`Hoàn thành: ${r.title}`} onClick={() => complete(r)}><Icon name="check" size={14} /></button>}
                      <Link to={`/reminders?r=${r.id}`} className="list-item">
                        <div className="li-top"><span className="li-title">{r.title}</span><ReminderBadges r={r} /></div>
                        <div className="li-line"><span className="kind-tag">{KIND_SHORT[r.kind]}</span>
                          <span className={isOverdue(r, now) ? 'danger-text' : ''}>{isOverdue(r, now) ? 'Quá hạn · ' : ''}Deadline {fmtDateTime(r.due_at)}</span>
                          {linkText(r) && <span>· {linkText(r)}</span>}</div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Booking cần theo dõi" flush className="only-desktop"
              actions={<Link to="/bookings?status=open" className="small">Xem tất cả {data.openCount}</Link>}>
              {data.watch.length === 0 ? (
                <EmptyState icon="list" title="Không có booking đang chạy" />
              ) : (
                <ul className="list" data-testid="watch">
                  {data.watch.slice(0, 6).map(({ booking: b, reason, noTruck }) => (
                    <li key={b.id} className={reason ? 'attention-item' : ''} data-testid={reason ? 'urgent-booking' : 'watch-booking'}>
                      <Link to={`/bookings/${b.id}`} className="list-item">
                        <div className="li-top"><span className="li-title">{b.booking_code}</span><StatusBadge status={b.status} /></div>
                        <div className="li-line"><span>{b.customer_name} · {b.unit_count} × {b.vehicle_type ?? 'xe'} · {fmtDateTime(b.transport_at) || 'chưa có giờ'}</span></div>
                        {reason && <div className="reason">{reason}</div>}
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
