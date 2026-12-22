import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon, { type IconName } from '../components/Icon'
import { Card, EmptyState, ErrorBox, Loading, PageHeader } from '../components/ui'
import { useAuth, useOrg } from '../lib/auth'
import { useToast } from '../components/toast'
import { ReminderBadges, useCanAct, useComplete } from '../components/ReminderDetail'
import { useNotifications } from '../lib/notifications'
import { KIND_SHORT, MAIN_KINDS, isOverdue, linkText, tabOf, type ReminderItem } from '../lib/reminders'
import { type Booking, type BookingListRow } from '../lib/bookings'
import { loadBrotexForBookings, orgHasBrotex } from '../lib/brotex'
import BrotexGatePicker from '../components/BrotexGatePicker'
import { downloadBackup } from '../lib/backup'
import { loadPortDebt, type PortTotals } from '../lib/portFees'
import { monthRange } from '../lib/quarantine'
import { fmtMoney } from '../lib/rates'
import { bookingProgress, type BookingProgress, type ProgUnit } from '../lib/progress'
import { CLOSED_STATUSES } from '../lib/labels'
import { errorText, supabase } from '../lib/supabase'
import { fmtDate, fmtDateTime, vnDayStart, vnToday } from '../lib/time'

interface Watch { booking: Booking; prog: BookingProgress }

// U1 (trang tổng duyệt bản 3): 4 ô có số, "Hôm nay cần xử lý" tối đa 5 dòng (chỉ 4 loại nhắc quan trọng),
// "Booking cần theo dõi" (laptop: tóm tắt từng cont, thanh tiến độ, còn / trễ ngày; trễ lên đầu), nút xuất Excel.
interface Data {
  watch: Watch[]
  myReminders: ReminderItem[]
  openCount: number
  createdToday: number
  quotesSent: number
  /** Kiểm Dịch Y Tế (0017): lô chưa tick Xong trong tháng này; undefined = bảng chưa có */
  kdOpen?: number
  /** Phí cảng & cược (0018): khoản mình chi chưa thu lại khách + tổng; null = bảng chưa có */
  portDebt: PortTotals | null
}

async function load(orgId: string, me: string): Promise<Data> {
  const closed = `(${CLOSED_STATUSES.map((s) => `"${s}"`).join(',')})`

  const [from, to] = monthRange(vnToday().slice(0, 7))
  const [active, tasks, created, quotes, kd, portDebt] = await Promise.all([
    supabase.from('bookings').select('*, booking_units(id, status, truck_plate, driver_name, cont_stage, inspection)').eq('org_id', orgId).not('status', 'in', closed).limit(2000),
    supabase.from('reminders').select('*, bookings(booking_code, customer_name), booking_units(seq, container_no, truck_plate), customers(name)')
      .eq('org_id', orgId).eq('status', 'open').order('remind_at').limit(2000),
    supabase.from('bookings').select('id', { count: 'exact', head: true }).eq('org_id', orgId).gte('created_at', vnDayStart(vnToday())),
    // Báo giá cho khách đã gửi, chờ khách trả lời (bảng có từ migration 0012; lỗi thì coi như 0)
    supabase.from('customer_quotes' as never).select('id', { count: 'exact', head: true }).eq('org_id', orgId).eq('status', 'sent'),
    supabase.from('quarantine_lots').select('id', { count: 'exact', head: true }).eq('org_id', orgId).eq('done', false)
      .gte('filed_on', from).lte('filed_on', to),
    loadPortDebt(orgId).catch(() => null),
  ])
  for (const r of [active, tasks]) if (r.error) throw r.error

  const rows = (active.data ?? []) as unknown as BookingListRow[]
  const brx = await loadBrotexForBookings(rows.map((r) => r.id)).catch(() => ({ containers: [], trips: [] }))
  const packTrips = new Set(brx.trips.filter((t) => t.purpose === 'pack').map((t) => t.unit_id))
  const today = vnToday()
  const watch: Watch[] = rows.map((r) => {
    const { booking_units: units, ...b } = r as unknown as BookingListRow & { booking_units: ProgUnit[] }
    return { booking: b as Booking, prog: bookingProgress(b.transport_at, units ?? [], brx.containers.filter((c) => c.booking_id === b.id), packTrips, today, b.transport_type === 'Import') }
  })
  const rank = { late: 0, soon: 1, ok: 2, done: 3 }
  watch.sort((x, y) => rank[x.prog.tone] - rank[y.prog.tone] || y.prog.late - x.prog.late
    || (x.booking.transport_at ?? '9999').localeCompare(y.booking.transport_at ?? '9999'))

  return {
    watch,
    myReminders: ((tasks.data ?? []) as unknown as ReminderItem[]).filter((r) => (r.assigned_to ?? r.created_by) === me),
    openCount: (active.data ?? []).length,
    createdToday: created.count ?? 0,
    quotesSent: quotes.error ? 0 : quotes.count ?? 0,
    kdOpen: kd.error ? undefined : kd.count ?? 0,
    portDebt,
  }
}

const TODAY_MAX = 5

/** Laptop: thẻ rộng có dòng mô tả (giữ như cũ, Dang 21/12) */
function WideTile({ icon, title, sub, count, to, tone }: { icon: IconName; title: string; sub: string; count?: number; to: string; tone: string }) {
  return (
    <Link to={to} className={`ov-tile g-${tone}`} data-testid={`tile-${icon}`}>
      <span className="ov-tile-icon"><Icon name={icon} size={22} /></span>
      <span className="ov-tile-text"><b>{title}</b><span>{sub}</span></span>
      {count !== undefined && count > 0 && <span className="ov-count" aria-label={`${count}`}>{count}</span>}
    </Link>
  )
}

/** Điện thoại: ô kiểu icon app iPhone (Dang 21/12): icon vuông bo góc có nền màu, chữ ngắn bên dưới, số đỏ ở góc */
function Tile({ icon, title, sub, count, to, tone }: { icon: IconName; title: string; sub: string; count?: number; to: string; tone: string }) {
  return (
    <Link to={to} className="ov-app" data-testid={`app-${icon}`} title={sub}>
      <span className={`ov-app-icon g-${tone}`}>
        <Icon name={icon} size={26} />
        {count !== undefined && count > 0 && <span className="ov-badge" aria-label={`${count}`}>{count > 99 ? '99+' : count}</span>}
      </span>
      <span className="ov-app-label">{title}</span>
    </Link>
  )
}

export default function Dashboard() {
  const org = useOrg()
  const session = useAuth().session
  const me = session?.user.id ?? ''
  const toast = useToast()
  const { tick } = useNotifications()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [hasBrx, setHasBrx] = useState(false)
  const [busy, setBusy] = useState('')

  const reload = useCallback(() => {
    load(org.orgId, me).then(setData).catch((e) => setError(errorText(e)))
  }, [org.orgId, me])
  useEffect(() => { reload() }, [reload, tick])
  const [gate, setGate] = useState<'pack' | 'deliver' | null>(null)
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

  function exportGate(purpose: 'pack' | 'deliver') { setError(''); setGate(purpose) }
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
        title="Excel Brotex đóng hàng (gửi khách): chọn booking"><Icon name="download" size={16} /> <span className="only-desktop">Brotex đóng hàng</span><span className="only-mobile">Đóng</span></button>}
      {hasBrx && <button className="btn" disabled={!!busy} onClick={() => exportGate('deliver')} data-testid="xls-deliver"
        title="Excel Brotex kéo giao (gửi khách): chọn booking"><Icon name="download" size={16} /> <span className="only-desktop">Brotex kéo giao</span><span className="only-mobile">Giao</span></button>}
      {isOwner && <button className="btn btn-danger" disabled={!!busy} onClick={exportAll} data-testid="xls-all"
        title="Xuất toàn bộ: file sao lưu Excel toàn bộ dữ liệu (nội bộ, không gửi khách)"><Icon name="download" size={16} /> <span className="only-desktop">Xuất toàn bộ</span><span className="only-mobile">Tất cả</span></button>}
      {busy && <span className="muted small">Đang xuất {busy}…</span>}
      {gate && <BrotexGatePicker orgId={org.orgId} filter={{ status: 'open' }} purpose={gate} onClose={() => setGate(null)}
        onDone={(msg) => { setGate(null); toast(msg) }} />}
    </div>
  )

  return (
    <section className="ov">
      <PageHeader title="Tổng quan" subtitle={<><span className="only-desktop">Hôm nay, </span>{fmtDate(vnToday())}</>}
        actions={exports} />
      <ErrorBox>{error}</ErrorBox>
      {!data && !error && <Loading />}
      {data && (
        <>
          {/* Dang 22/12: ô bóng nước, thêm Kiểm Dịch YT + Phí cảng & cược; laptop 6 ô = 2 hàng × 3 (mock tong-quan-nut-moi.html) */}
          <div className="ov-tiles only-desktop">
            {org.canEdit
              ? <WideTile icon="plus" tone="blue" title="New Booking" sub="Tạo booking mới" count={data.createdToday} to="/bookings/new" />
              : <WideTile icon="plus" tone="blue" title="Booking mới hôm nay" sub="Tạo hôm nay" count={data.createdToday} to="/bookings" />}
            <WideTile icon="list" tone="indigo" title="Current Booking" sub="Chưa hoàn thành" count={data.openCount} to="/bookings?status=open" />
            <WideTile icon="calendar" tone="cyan" title="Lịch" sub="Lịch làm hàng" to="/calendar" />
            <WideTile icon="tag" tone="amber" title="Báo giá" sub="Nhà cung cấp · Khách" count={data.quotesSent} to="/quotations?phan=khach" />
            <WideTile icon="shield" tone="teal" title="Kiểm Dịch YT" sub="Lô đang làm tháng này" count={data.kdOpen} to="/kiem-dich" />
            <WideTile icon="cash" tone="pink" title="Phí cảng & cược"
              sub={data.portDebt ? `Khách còn nợ ${fmtMoney(data.portDebt.owed) || '0'}` : 'Phí cảng, cược cont'} count={data.portDebt?.owedCount} to="/phi-cang" />
          </div>
          <div className="ov-apps only-mobile">
            {org.canEdit
              ? <Tile icon="plus" tone="blue" title="New Booking" sub="Tạo booking mới (số: tạo hôm nay)" count={data.createdToday} to="/bookings/new" />
              : <Tile icon="plus" tone="blue" title="Mới hôm nay" sub="Booking tạo hôm nay" count={data.createdToday} to="/bookings" />}
            <Tile icon="list" tone="indigo" title="Current" sub="Booking chưa hoàn thành" count={data.openCount} to="/bookings?status=open" />
            <Tile icon="calendar" tone="cyan" title="Lịch" sub="Lịch làm hàng" to="/calendar" />
            <Tile icon="tag" tone="amber" title="Báo giá" sub="Báo giá đã gửi khách, chờ trả lời" count={data.quotesSent} to="/quotations?phan=khach" />
            <Tile icon="shield" tone="teal" title="Kiểm Dịch YT" sub="Lô kiểm dịch đang làm tháng này" count={data.kdOpen} to="/kiem-dich" />
            <Tile icon="cash" tone="pink" title="Phí cảng" sub="Khoản mình chi chưa thu lại khách" count={data.portDebt?.owedCount} to="/phi-cang" />
            <Tile icon="chart" tone="green" title="Báo cáo" sub="Báo cáo" to="/reports" />
            <Tile icon="db" tone="slate" title="Dữ liệu" sub="Dữ liệu & Sao lưu" to="/data" />
            {org.isAdmin && <Tile icon="shield" tone="navy" title="Quản trị" sub="Thành viên, nhật ký" to="/admin" />}
          </div>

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
                <ul className="list ov-watch" data-testid="watch">
                  {data.watch.slice(0, 6).map(({ booking: b, prog }) => (
                    <li key={b.id} data-testid="watch-booking">
                      <Link to={`/bookings/${b.id}`} className="ov-watch-row">
                        <span><b>{b.booking_code}</b><span className="muted small">{b.customer_name} · {b.unit_count} × {b.vehicle_type ?? 'xe'}</span></span>
                        <span className="ov-sum">{prog.summary}</span>
                        <span>
                          <span className="ov-mini" aria-label={`Bước ${Math.min(prog.step + 1, prog.steps.length)}/${prog.steps.length}`}>
                            {prog.steps.map((st, i) => <i key={st} className={i < prog.step ? 'on' : ''} />)}
                          </span>
                          <span className={`ov-tone ${prog.tone}`}>{prog.label}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </section>
  )
}
