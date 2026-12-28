import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon, { type IconName } from '../components/Icon'
import { Card, EmptyState, ErrorBox, Loading, PageHeader } from '../components/ui'
import { useAuth, useOrg } from '../lib/auth'
import { useAutoRefresh } from '../lib/hooks'
import { useToast } from '../components/toast'
import { ReminderBadges, useCanAct, useComplete } from '../components/ReminderDetail'
import { useNotifications } from '../lib/notifications'
import { KIND_SHORT, MAIN_KINDS, isOverdue, linkText, loadOpenReminders, tabOf, type ReminderItem } from '../lib/reminders'
import { orgHasBrotex } from '../lib/brotex'
import BrotexGatePicker from '../components/BrotexGatePicker'
import { downloadBackup } from '../lib/backup'
import { loadPortDebt, type PortTotals } from '../lib/portFees'
import { loadQuotes } from '../lib/quotes'
import { listBookings } from '../lib/bookings'
import { isOffline } from '../lib/offlineData'
import { loadQuarantineWide, monthRange } from '../lib/quarantine'
import { fmtMoney } from '../lib/rates'
import { CLOSED_STATUSES } from '../lib/labels'
import { errorText, supabase } from '../lib/supabase'
import { fmtDate, fmtDateTime, vnDayStart, vnToday } from '../lib/time'

// Tổng quan trên điện thoại (laptop dùng BookingBoard). Dang duyệt 23/12: việc hôm nay lên trên, rồi 9 ô, nút xuất Excel.
interface Data {
  myReminders: ReminderItem[]
  openCount: number
  createdToday: number
  quotesSent: number
  /** Kiểm Dịch Y Tế (0017): lô chưa tick Xong trong tháng này; undefined = bảng chưa có */
  kdOpen?: number
  /** Phí cảng & cược (0018): khoản mình chi chưa thu lại khách + tổng; null = bảng chưa có */
  portDebt: PortTotals | null
}

/** Mất mạng: đếm từ dữ liệu đã tải sẵn trên máy */
async function loadOffline(orgId: string, me: string): Promise<Data> {
  const [from, to] = monthRange(vnToday().slice(0, 7))
  const [list, rems, kd, portDebt, quotes] = await Promise.all([listBookings(orgId, {}), loadOpenReminders(orgId), loadQuarantineWide(orgId).catch(() => null), loadPortDebt(orgId).catch(() => null), loadQuotes(orgId).catch(() => null)])
  const start = Date.parse(vnDayStart(vnToday()))
  return {
    myReminders: rems.filter((r) => (r.assigned_to ?? r.created_by) === me).sort((a, b) => (a.remind_at ?? '').localeCompare(b.remind_at ?? '')),
    openCount: list.rows.filter((b) => !(CLOSED_STATUSES as readonly string[]).includes(b.status)).length,
    createdToday: list.rows.filter((b) => Date.parse(b.created_at) >= start).length,
    quotesSent: (quotes ?? []).filter((q) => q.status === 'sent').length,
    kdOpen: kd?.rows.filter((r) => !r.done && r.filed_on >= from && r.filed_on <= to).length,
    portDebt,
  }
}

async function load(orgId: string, me: string): Promise<Data> {
  if (isOffline()) return loadOffline(orgId, me)
  const closed = `(${CLOSED_STATUSES.map((s) => `"${s}"`).join(',')})`
  const [from, to] = monthRange(vnToday().slice(0, 7))
  const [active, tasks, created, quotes, kd, portDebt] = await Promise.all([
    supabase.from('bookings').select('id', { count: 'exact', head: true }).eq('org_id', orgId).not('status', 'in', closed),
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

  return {
    myReminders: ((tasks.data ?? []) as unknown as ReminderItem[]).filter((r) => (r.assigned_to ?? r.created_by) === me),
    openCount: active.count ?? 0,
    createdToday: created.count ?? 0,
    quotesSent: quotes.error ? 0 : quotes.count ?? 0,
    kdOpen: kd.error ? undefined : kd.count ?? 0,
    portDebt,
  }
}

const TODAY_MAX = 5

function WideTile({ icon, title, sub, count, to, tone }: { icon: IconName; title: string; sub: string; count?: number; to: string; tone: string }) {
  return (
    <Link to={to} className={`ov-tile g-${tone}`} data-testid={`tile-${icon}`}>
      <span className="ov-tile-icon"><Icon name={icon} size={22} /></span>
      <span className="ov-tile-text"><b>{title}</b><span>{sub}</span></span>
      {count !== undefined && count > 0 ? <span className="ov-count" aria-label={`${count}`}>{count}</span> : <span className="ov-go" aria-hidden="true">›</span>}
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
  useAutoRefresh(reload) // Dang 25/12: số trên các ô tự cập nhật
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
        title="Excel Brotex đóng hàng (gửi khách): chọn shipment"><Icon name="download" size={16} /> Đóng</button>}
      {hasBrx && <button className="btn" disabled={!!busy} onClick={() => exportGate('deliver')} data-testid="xls-deliver"
        title="Excel Brotex kéo giao (gửi khách): chọn shipment"><Icon name="download" size={16} /> Giao</button>}
      {isOwner && <button className="btn btn-danger" disabled={!!busy} onClick={exportAll} data-testid="xls-all"
        title="Xuất toàn bộ: file sao lưu Excel toàn bộ dữ liệu (nội bộ, không gửi khách)"><Icon name="download" size={16} /> Tất cả</button>}
      {busy && <span className="muted small">Đang xuất {busy}…</span>}
      {gate && <BrotexGatePicker orgId={org.orgId} filter={{ status: 'open' }} purpose={gate} onClose={() => setGate(null)}
        onDone={(msg) => { setGate(null); toast(msg) }} />}
    </div>
  )

  return (
    <section className="ov">
      <PageHeader title="Home" subtitle={fmtDate(vnToday())}
        actions={exports} />
      <ErrorBox>{error}</ErrorBox>
      {!data && !error && <Loading />}
      {data && (
        <>
          <div className="ov-grid">
            <Card title="Hôm nay cần xử lý" flush
              actions={<Link to="/calendar" className="small">{urgent.length > TODAY_MAX ? `${shown.length} / ${urgent.length} · Xem tất cả` : 'Mở Calendar'}</Link>}>
              {shown.length === 0 ? (
                <EmptyState icon="check" title="Không có việc gấp" />
              ) : (
                <ul className="list ov-today" data-testid="urgent">
                  {shown.map((r) => (
                    <li key={r.id} className={`r-dash ${isOverdue(r, now) ? 'is-overdue' : ''}`} data-testid="urgent-reminder">
                      {canAct(r) && <button className="r-check" aria-label={`Hoàn thành: ${r.title}`} onClick={() => complete(r)}><Icon name="check" size={14} /></button>}
                      <Link to={`/calendar?r=${r.id}`} className="list-item">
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

          </div>

          {/* Điện thoại: cùng kiểu ô nền trắng, 2 ô một hàng (Dang 22/12, mock tong-quan-o-trang.html) */}
          <div className="ov-tiles ov-tiles-m">
            {org.canEdit
              ? <WideTile icon="plus" tone="blue" title="New shipment" sub="Tạo hôm nay" count={data.createdToday} to="/bookings/new" />
              : <WideTile icon="plus" tone="blue" title="Mới hôm nay" sub="Shipment tạo hôm nay" count={data.createdToday} to="/bookings" />}
            <WideTile icon="list" tone="indigo" title="Current" sub="Đang chạy" count={data.openCount} to="/bookings?status=open" />
            <WideTile icon="calendar" tone="cyan" title="Calendar" sub="Nhắc việc, giờ xe" to="/calendar" />
            <WideTile icon="note" tone="teal" title="Quarantine" sub="Đang làm" count={data.kdOpen} to="/kiem-dich" />
            <WideTile icon="cash" tone="pink" title="Port fees" sub={data.portDebt ? `Nợ mọi tháng ${fmtMoney(data.portDebt.owed) || '0'}` : 'Phí cảng, cược'} count={data.portDebt?.owedCount} to="/phi-cang" />
            <WideTile icon="tag" tone="amber" title="Quotations" sub="Chờ khách trả lời" count={data.quotesSent} to="/quotations?phan=khach" />
            <WideTile icon="chart" tone="green" title="Reports" sub="Biểu đồ, số" to="/reports" />
            <WideTile icon="db" tone="slate" title="Data" sub="Danh mục, tài xế" to="/data" />
            {org.isAdmin && <WideTile icon="backup" tone="blue" title="Backup" sub="Sao lưu" to="/backup" />}
            {org.isAdmin && <WideTile icon="shield" tone="navy" title="Admin" sub="Thành viên, nhật ký" to="/admin" />}
          </div>
        </>
      )}
    </section>
  )
}
