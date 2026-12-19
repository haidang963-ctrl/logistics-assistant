import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import Icon from '../components/Icon'
import StatusBadge from '../components/StatusBadge'
import { useToast } from '../components/toast'
import { Card, Dialog, EmptyState, ErrorBox, InfoGrid, Loading } from '../components/ui'
import { useOrg } from '../lib/auth'
import { DEADLINE_FIELDS, getBooking, getHistory, route, setBookingStatus, type Booking, type BookingUnit } from '../lib/bookings'
import type { AuditLogRow, BookingStatus } from '../lib/database.types'
import { FIELD_LABEL, STATUSES, STATUS_LABEL, TRANSPORT_LABEL } from '../lib/labels'
import { errorText } from '../lib/supabase'
import { statusCounts, statusMismatch, unitProgress, progressText } from '../lib/status'
import { fmtDate, fmtDateTime } from '../lib/time'
import UnitQuickEdit from '../components/UnitQuickEdit'
import { canSeeUnitBuyPrices, loadUnitBuyPrices, type UnitBuyPrice } from '../lib/pricing'
import { fmtMoney } from '../lib/rates'
import ReminderDetail, { ReminderBadges } from '../components/ReminderDetail'
import ReminderForm, { type ReminderPreset } from '../components/ReminderForm'
import { KIND_SHORT, isOverdue, loadBookingReminders, type ReminderItem } from '../lib/reminders'
import { useNotifications } from '../lib/notifications'
import BrotexPanel, { AnchorTag, StageBadge, brotexTitle } from '../components/BrotexContainer'
import { STAGE_LABEL, loadBookingBrotex, type BrotexContainer, type UnitTrip } from '../lib/brotex'
import type { ContStage } from '../lib/database.types'
import { loadMaster, type MasterItem } from '../lib/master'
import { loadDrivers, type Driver } from '../lib/drivers'

// Link columns are derived from names; showing them in history would only add noise.
const HIDDEN_FIELDS = new Set(['customer_id', 'supplier_id', 'pickup_location_id', 'delivery_location_id', 'vehicle_type_id', 'seq'])

function showValue(field: string | null, v: string | null): string {
  if (v === null || v === '') return '(trống)'
  if (field === 'status' && v in STATUS_LABEL) return STATUS_LABEL[v as BookingStatus]
  if (field === 'cont_stage' && v in STAGE_LABEL) return STAGE_LABEL[v as ContStage]
  if (field === 'transport_type' && v in TRANSPORT_LABEL) return TRANSPORT_LABEL[v as keyof typeof TRANSPORT_LABEL]
  if (field && /_at$/.test(field)) return fmtDateTime(v)
  if (field === 'booking_date') return fmtDate(v)
  if (field === 'inspection') return v === 'true' ? 'Có' : 'Không'
  return v
}

/** Phones show the newest entries first; the full history stays in the database and one tap away */
const MOBILE_HISTORY = 5

interface HistoryRow { id: number; at: string; who: string; what: string; oldV: string | null; newV: string | null }

export default function BookingDetail() {
  const { id = '' } = useParams()
  const org = useOrg()
  const location = useLocation()
  const navigate = useNavigate()
  const toast = useToast()
  const [booking, setBooking] = useState<Booking | null>(null)
  const [units, setUnits] = useState<BookingUnit[]>([])
  const [history, setHistory] = useState<{ logs: AuditLogRow[]; users: Map<string, string> } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [statusOpen, setStatusOpen] = useState(false)
  const [allHistory, setAllHistory] = useState(false)
  const [editUnit, setEditUnit] = useState<BookingUnit | null>(null)
  const [reminders, setReminders] = useState<ReminderItem[]>([])
  const [newReminder, setNewReminder] = useState<ReminderPreset | null>(null)
  const [openReminder, setOpenReminder] = useState<string | null>(null)
  const [showClosed, setShowClosed] = useState(false)
  const [brx, setBrx] = useState<{ containers: BrotexContainer[]; trips: UnitTrip[] }>({ containers: [], trips: [] })
  const [suppliers, setSuppliers] = useState<MasterItem[]>([])
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [buyPrices, setBuyPrices] = useState<UnitBuyPrice[]>([])
  const [canSeeBuy, setCanSeeBuy] = useState(false)
  const { tick, refresh } = useNotifications()
  const announced = useRef(false)

  const load = useCallback(async () => {
    setError('')
    try {
      const [d, h, r, x, bp] = await Promise.all([getBooking(id), getHistory(id), loadBookingReminders(id), loadBookingBrotex(id),
        loadUnitBuyPrices(id).catch(() => [])])
      setBuyPrices(bp)
      setBooking(d.booking)
      setUnits(d.units)
      setHistory(h)
      setReminders(r)
      setBrx(x)
    } catch (e) {
      setError(errorText(e))
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => { canSeeUnitBuyPrices(org.orgId).then(setCanSeeBuy).catch(() => setCanSeeBuy(false)) }, [org.orgId])
  // Supplier suggestions for the Brotex trip form (only loaded for Brotex bookings)
  const isBrotex = brx.containers.length > 0
  useEffect(() => {
    if (isBrotex && org.canEdit) {
      loadMaster(org.orgId, 'supplier').then(setSuppliers).catch(() => {})
      loadDrivers(org.orgId).then(setDrivers).catch(() => {})
    }
  }, [isBrotex, org.canEdit, org.orgId])
  // Reminders also change on other devices: refresh them with every in-app check (≤ 60 s)
  useEffect(() => {
    if (tick > 1) loadBookingReminders(id).then(setReminders).catch(() => {})
  }, [tick, id])

  // "Saved" confirmation coming from the form (shown once, only after the server confirmed)
  useEffect(() => {
    if (!announced.current && (location.state as { saved?: boolean } | null)?.saved) {
      announced.current = true
      toast('Đã lưu lên máy chủ.')
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [location, navigate, toast])

  async function changeStatus(status: BookingStatus) {
    if (!booking || busy) return
    if (status === booking.status) return setStatusOpen(false)
    setBusy(true)
    try {
      setBooking(await setBookingStatus(booking, status))
      setStatusOpen(false)
      toast(`Đã cập nhật trạng thái: ${STATUS_LABEL[status]}.`)
      setHistory(await getHistory(id))
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  if (!booking) return error ? <ErrorBox>{error}</ErrorBox> : <Loading />
  const b = booking
  const progress = unitProgress(units)
  const mismatch = statusMismatch(b.status, units)

  const brxByUnit = new Map(brx.containers.map((c) => [c.unit_id, c]))
  const unitLabel = new Map(units.map((u) => [u.id, `Xe/Cont #${u.seq}${u.container_no ? ` (${u.container_no})` : ''}`]))
  const rows: HistoryRow[] = (history?.logs ?? [])
    .filter((l) => !l.field || !HIDDEN_FIELDS.has(l.field))
    .map((l) => {
      const target = l.table_name === 'booking_units' ? (unitLabel.get(l.record_id) ?? deletedUnitLabel(l.old_value)) + ': ' : ''
      const what =
        l.action === 'INSERT' ? (l.table_name === 'bookings' ? 'Tạo booking' : `${target}Thêm mới`)
        : l.action === 'DELETE' ? `${target}Đã xoá`
        : target + (FIELD_LABEL[l.field ?? ''] ?? l.field)
      return {
        id: l.id, at: l.changed_at, what,
        who: (l.changed_by && history?.users.get(l.changed_by)) || '—',
        oldV: l.action === 'UPDATE' ? showValue(l.field, l.old_value) : null,
        newV: l.action === 'UPDATE' ? showValue(l.field, l.new_value) : null,
      }
    })

  return (
    <section>
      <div className="page-header">
        <Link to="/bookings" className="btn btn-ghost"><Icon name="back" size={16} /> Danh sách booking</Link>
        {org.canEdit && (
          <div className="page-actions">
            <button className="btn" onClick={() => setStatusOpen(true)}>Đổi trạng thái</button>
            <Link to={`/bookings/${b.id}/edit`} className="btn btn-primary"><Icon name="edit" size={16} /> Sửa booking</Link>
          </div>
        )}
      </div>
      <ErrorBox>{error}</ErrorBox>

      <div className="summary">
        <div className="summary-top">
          <div>
            <h1 className="summary-code">{b.booking_code} <StatusBadge status={b.status} /></h1>
            <div className="summary-customer">{b.customer_name}</div>
          </div>
          <span className="tag">{TRANSPORT_LABEL[b.transport_type]}</span>
        </div>
        <div className="summary-facts">
          <div><div className="fact-label">Tuyến</div><div className="fact-value">{route(b) || '—'}</div></div>
          {b.packing_area && <div><div className="fact-label">Khu vực đóng hàng</div><div className="fact-value" data-testid="booking-packing-area">{b.packing_area}</div></div>}
          <div><div className="fact-label">Ngày giờ vận chuyển</div><div className="fact-value">{fmtDateTime(b.transport_at) || '—'}</div></div>
          <div><div className="fact-label">Nhà vận tải</div><div className="fact-value">{b.supplier_name || '—'}</div></div>
          <div><div className="fact-label">Xe / container</div><div className="fact-value">{b.unit_count} × {b.vehicle_type || 'xe'}</div></div>
        </div>
        {progress.total > 0 && (
          <div className="unit-progress" data-testid="unit-progress">
            <span className="fact-label">Tiến độ từng xe:</span> <strong>{progressText(progress)}</strong>
            <span className="progress-badges">
              {statusCounts(units).map(([s, n]) => <span key={s} className="pb"><StatusBadge status={s} /> × {n}</span>)}
            </span>
          </div>
        )}
        {mismatch && (
          <div className={`status-note ${mismatch.level}`} role="status" data-testid="status-note">
            <Icon name="alert" size={16} />
            <span>{mismatch.text} <span className="muted">Trạng thái booking không tự đổi theo xe.</span></span>
            {org.canEdit && mismatch.suggest && (
              <button className="btn btn-sm" disabled={busy} onClick={() => changeStatus(mismatch.suggest!)}>
                Đặt booking: {STATUS_LABEL[mismatch.suggest]}
              </button>
            )}
          </div>
        )}
      </div>

      <Card title="Thông tin khác">
        <InfoGrid items={[
          { label: 'Ngày booking', value: fmtDate(b.booking_date) },
          { label: 'Cập nhật lần cuối', value: fmtDateTime(b.updated_at) },
          { label: 'Tạo lúc', value: fmtDateTime(b.created_at) },
          ...DEADLINE_FIELDS.filter((d) => b[d.key]).map((d) => ({ label: d.label, value: fmtDateTime(b[d.key]) })),
          { label: 'Yêu cầu đặc biệt', value: b.special_instructions && <span className="pre">{b.special_instructions}</span>, wide: true },
          { label: 'Ghi chú nội bộ', value: b.internal_notes && <span className="pre">{b.internal_notes}</span>, wide: true },
        ]} />
      </Card>

      <Card title={`Xe / Container (${units.length})`}
        actions={org.canEdit && <Link to={`/bookings/${b.id}/edit`} className="btn btn-ghost"><Icon name="plus" size={16} /> Thêm / sửa</Link>}>
        {units.length === 0 ? (
          <EmptyState icon="truck" title="Chưa có xe/container" />
        ) : (
          <div className="units">
            {units.map((u) => {
              const c = brxByUnit.get(u.id)
              return (
              <div key={u.id} className="unit-card" data-testid={c ? 'brx-card' : undefined}>
                <div className="li-top">
                  {c ? (
                    <span className="li-title">
                      <span className="unit-no" style={{ marginLeft: 0, marginRight: 6 }}>#{u.seq}</span>{brotexTitle(c)}
                      <span className="brx-head-tags" style={{ marginLeft: 8 }}><StageBadge stage={c.stage} /><AnchorTag c={c} /></span>
                    </span>
                  ) : (
                    <span className="li-title">Xe {u.seq}/{units.length} · {u.vehicle_type || 'Xe'}{u.container_no && ` · ${u.container_no}`}</span>
                  )}
                  <span className="unit-actions">
                    <StatusBadge status={u.status} />
                    {org.canEdit && <button className="btn btn-sm" onClick={() => setEditUnit(u)} aria-label={`Cập nhật xe ${u.seq}`}>Cập nhật</button>}
                    {org.canEdit && <button className="btn btn-sm" onClick={() => setNewReminder({ booking_id: b.id, unit_id: u.id })}
                      aria-label={`Nhắc việc cho xe ${u.seq}`} title="Nhắc việc cho xe này"><Icon name="bell" size={15} /></button>}
                  </span>
                </div>
                <InfoGrid items={[
                  { label: 'Tài xế', value: u.driver_name },
                  { label: 'SĐT', value: u.driver_phone && <a href={`tel:${u.driver_phone}`}>{u.driver_phone}</a> },
                  { label: 'Biển số xe', value: u.truck_plate },
                  { label: 'Rơ moóc', value: u.trailer_plate },
                  { label: 'Số seal', value: u.seal_no },
                  { label: 'Số container', value: u.container_no },
                  { label: 'Giờ lấy hàng', value: fmtDateTime(u.pickup_at) },
                  { label: 'Giờ giao hàng', value: fmtDateTime(u.delivery_at) },
                  ...(u.packing_area ? [{ label: 'Khu vực đóng hàng', value: u.packing_area }] : []),
                  ...(u.inspection ? [{ label: 'Kiểm hoá', value: <span className="tag" data-testid="inspection-tag">Có kiểm hoá</span> }] : []),
                  ...priceItems(u.sell_price, buyPrices.filter((p) => p.unit_id === u.id && p.buy_price != null), canSeeBuy),
                  ...(u.notes ? [{ label: 'Ghi chú', value: <span className="pre">{u.notes}</span>, wide: true }] : []),
                ]} />
                {c && (
                  <BrotexPanel c={c} trips={brx.trips.filter((t) => t.unit_id === u.id)} canEdit={org.canEdit}
                    bookingSupplier={b.supplier_name} suppliers={suppliers} drivers={drivers}
                    onChanged={(msg) => { toast(msg); void load() }} />
                )}
              </div>
              )
            })}
          </div>
        )}
      </Card>

      <Card title={`Nhắc việc (${reminders.filter((r) => r.status === 'open').length})`} flush
        actions={org.canEdit && <button className="btn btn-ghost" onClick={() => setNewReminder({ booking_id: b.id })}><Icon name="plus" size={16} /> Thêm nhắc việc</button>}>
        <BookingReminders items={reminders} showClosed={showClosed} onToggle={() => setShowClosed((x) => !x)} onOpen={setOpenReminder} />
      </Card>

      <Card title="Lịch sử cập nhật" flush>
        {!history ? <div style={{ padding: 16 }}><Loading /></div> : rows.length === 0 ? (
          <EmptyState icon="history" title="Chưa có lịch sử" />
        ) : (
          <>
            <div className="table-scroll only-desktop">
              <table className="table history">
                <thead><tr><th>Thời gian</th><th>Người cập nhật</th><th>Nội dung</th><th>Giá trị cũ</th><th>Giá trị mới</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="tight mono">{fmtDateTime(r.at)}</td>
                      <td className="tight">{r.who}</td>
                      <td>{r.what}</td>
                      <td className="muted">{r.oldV}</td>
                      <td>{r.newV}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ol className="timeline only-mobile">
              {(allHistory ? rows : rows.slice(0, MOBILE_HISTORY)).map((r) => (
                <li key={r.id}>
                  <div className="tl-head">{fmtDateTime(r.at)} · {r.who}</div>
                  <div className="tl-change"><strong>{r.what}</strong></div>
                  {r.newV !== null && (
                    <div className="tl-change small"><span className="tl-old">{r.oldV}</span> → {r.newV}</div>
                  )}
                </li>
              ))}
            </ol>
            {rows.length > MOBILE_HISTORY && (
              <div className="only-mobile history-more">
                <button type="button" className="btn btn-block" onClick={() => setAllHistory((x) => !x)} aria-expanded={allHistory}>
                  {allHistory ? 'Thu gọn lịch sử' : `Xem toàn bộ lịch sử (${rows.length})`}
                </button>
              </div>
            )}
          </>
        )}
      </Card>

      {editUnit && (
        <UnitQuickEdit unit={editUnit} code={b.booking_code} onClose={() => setEditUnit(null)}
          pricing={'sell_price' in editUnit ? { booking: b, trips: brx.trips, buy: buyPrices, canSeeBuy } : undefined}
          onSaved={(changed) => {
            setEditUnit(null)
            toast(changed ? 'Đã lưu lên máy chủ.' : 'Không có thay đổi.')
            if (changed) void load()
          }} />
      )}

      {newReminder && (
        <ReminderForm preset={newReminder} onClose={() => setNewReminder(null)}
          onSaved={() => { setNewReminder(null); toast('Đã tạo nhắc việc.'); void load(); void refresh() }} />
      )}
      {openReminder && <ReminderDetail id={openReminder} onClose={() => setOpenReminder(null)} onChanged={() => void load()} />}

      {statusOpen && (
        <Dialog title="Đổi trạng thái booking" onClose={() => !busy && setStatusOpen(false)}>
          <p className="muted small" style={{ marginTop: 0 }}>Hiện tại: <StatusBadge status={b.status} /></p>
          <p className="muted small">Chỉ đổi trạng thái chung của booking. Trạng thái từng xe giữ nguyên, cập nhật ở từng xe.</p>
          {progress.total > 0 && <p className="small">Tiến độ từng xe: <strong>{progressText(progress)}</strong></p>}
          <div className="status-options">
            {STATUSES.map((s) => (
              <button key={s} className={`btn ${s === b.status ? 'current' : ''}`} disabled={busy} onClick={() => changeStatus(s)}>
                <StatusBadge status={s} />
              </button>
            ))}
          </div>
        </Dialog>
      )}
    </section>
  )
}

function deletedUnitLabel(oldJson: string | null): string {
  try {
    const u = oldJson ? JSON.parse(oldJson) : null
    return u ? `Xe/Cont #${u.seq}${u.container_no ? ` (${u.container_no})` : ''}` : 'Xe/Cont'
  } catch {
    return 'Xe/Cont'
  }
}

/** Reminders of one booking: overdue first, then open by reminder time; completed / cancelled folded away */
function BookingReminders({ items, showClosed, onToggle, onOpen }: {
  items: ReminderItem[]; showClosed: boolean; onToggle: () => void; onOpen: (id: string) => void
}) {
  const open = items.filter((r) => r.status === 'open')
    .sort((a, z) => Number(isOverdue(z)) - Number(isOverdue(a)) || (a.remind_at ?? '').localeCompare(z.remind_at ?? ''))
  const closed = items.filter((r) => r.status !== 'open')
  if (!items.length) return <EmptyState icon="clock" title="Chưa có nhắc việc" />
  const row = (r: ReminderItem) => (
    <li key={r.id}>
      <button className={`list-item r-mini ${isOverdue(r) ? 'is-overdue' : ''}`} onClick={() => onOpen(r.id)}>
        <span className="li-top"><span className="li-title">{r.title}</span><ReminderBadges r={r} /></span>
        <span className="li-line"><span className="kind-tag">{KIND_SHORT[r.kind]}</span>
          <span>{r.due_at ? <>Nhắc {fmtDateTime(r.remind_at)} · <span className={isOverdue(r) ? 'danger-text' : ''}>Deadline {fmtDateTime(r.due_at)}</span></> : 'Chưa thiết lập Deadline'}
            {r.booking_units && ` · Xe ${r.booking_units.seq}`}</span></span>
      </button>
    </li>
  )
  return (
    <>
      <ul className="list" data-testid="booking-reminders">{open.map(row)}</ul>
      {closed.length > 0 && (
        <>
          <div style={{ padding: '8px 16px' }}>
            <button className="btn btn-ghost btn-sm" onClick={onToggle} aria-expanded={showClosed}>
              {showClosed ? 'Ẩn' : 'Xem'} {closed.length} nhắc việc đã hoàn thành / huỷ
            </button>
          </div>
          {showClosed && <ul className="list">{closed.map(row)}</ul>}
        </>
      )}
    </>
  )
}

/** Giá bán / Giá mua / Lãi of a xe/cont (Phase 3C). Buy price and margin only for people allowed to see buy prices. */
function priceItems(sell: number | null | undefined, buy: UnitBuyPrice[], canSeeBuy: boolean) {
  const items: { label: string; value: ReactNode }[] = []
  if (sell != null) items.push({ label: 'Giá bán', value: <span className="mono" data-testid="unit-sell">{fmtMoney(sell)}</span> })
  if (canSeeBuy && buy.length) {
    const total = buy.reduce((n, p) => n + Number(p.buy_price), 0)
    items.push({ label: 'Giá mua', value: <span className="mono" data-testid="unit-buy">{fmtMoney(total)}</span> })
    if (sell != null) items.push({ label: 'Lãi', value: <span className="mono" data-testid="unit-profit" style={{ color: Number(sell) - total >= 0 ? 'var(--success)' : 'var(--danger)' }}>{fmtMoney(Number(sell) - total)}</span> })
  }
  return items
}
