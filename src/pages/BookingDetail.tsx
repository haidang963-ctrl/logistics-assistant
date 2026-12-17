import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import Icon from '../components/Icon'
import StatusBadge from '../components/StatusBadge'
import { useOrg } from '../lib/auth'
import { getBooking, getHistory, route, setBookingStatus, type Booking, type BookingUnit } from '../lib/bookings'
import type { AuditLogRow, BookingStatus } from '../lib/database.types'
import { FIELD_LABEL, STATUSES, STATUS_LABEL, TRANSPORT_LABEL } from '../lib/labels'
import { errorText } from '../lib/supabase'
import { fmtDate, fmtDateTime } from '../lib/time'

// Link columns are derived from names; showing them in history would only add noise.
const HIDDEN_FIELDS = new Set(['customer_id', 'supplier_id', 'pickup_location_id', 'delivery_location_id', 'vehicle_type_id', 'seq'])

function showValue(field: string | null, v: string | null): string {
  if (v === null || v === '') return '(trống)'
  if (field === 'status' && v in STATUS_LABEL) return STATUS_LABEL[v as BookingStatus]
  if (field === 'transport_type' && v in TRANSPORT_LABEL) return TRANSPORT_LABEL[v as keyof typeof TRANSPORT_LABEL]
  if (field && /_at$/.test(field)) return fmtDateTime(v)
  if (field === 'booking_date') return fmtDate(v)
  return v
}

export default function BookingDetail() {
  const { id = '' } = useParams()
  const org = useOrg()
  const location = useLocation()
  const [booking, setBooking] = useState<Booking | null>(null)
  const [units, setUnits] = useState<BookingUnit[]>([])
  const [history, setHistory] = useState<{ logs: AuditLogRow[]; users: Map<string, string> } | null>(null)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState((location.state as { saved?: boolean } | null)?.saved ? 'Đã lưu lên máy chủ.' : '')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setError('')
    try {
      const [d, h] = await Promise.all([getBooking(id), getHistory(id)])
      setBooking(d.booking)
      setUnits(d.units)
      setHistory(h)
    } catch (e) {
      setError(errorText(e))
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  async function changeStatus(status: BookingStatus) {
    if (!booking || busy || status === booking.status) return
    setBusy(true)
    setMsg('')
    setError('')
    try {
      setBooking(await setBookingStatus(booking, status))
      setMsg(`Đã cập nhật trạng thái: ${STATUS_LABEL[status]}.`)
      setHistory(await getHistory(id))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  if (!booking) return error ? <p className="error">{error}</p> : <p className="muted">Đang tải…</p>
  const b = booking

  const logs = (history?.logs ?? []).filter((l) => !l.field || !HIDDEN_FIELDS.has(l.field))
  const unitLabel = new Map(units.map((u) => [u.id, `Xe/Cont #${u.seq}${u.container_no ? ` (${u.container_no})` : ''}`]))

  return (
    <section>
      <div className="page-head">
        <h1>{b.booking_code}</h1>
        <div className="btn-row">
          <Link to="/bookings" className="button"><Icon name="back" size={16} /> Danh sách</Link>
          {org.canEdit && <Link to={`/bookings/${b.id}/edit`} className="button primary"><Icon name="edit" size={16} /> Sửa</Link>}
        </div>
      </div>
      {msg && <p className="success">{msg}</p>}
      {error && <p className="error">{error}</p>}

      <div className="panel">
        <div className="status-row">
          <StatusBadge status={b.status} />
          {org.canEdit && (
            <label className="inline">
              <span>Đổi trạng thái</span>
              <select value={b.status} disabled={busy} onChange={(e) => changeStatus(e.target.value as BookingStatus)}>
                {STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
              </select>
            </label>
          )}
        </div>
        <dl className="details">
          <div><dt>Ngày booking</dt><dd>{fmtDate(b.booking_date)}</dd></div>
          <div><dt>Loại vận chuyển</dt><dd>{TRANSPORT_LABEL[b.transport_type]}</dd></div>
          <div><dt>Khách hàng</dt><dd>{b.customer_name}</dd></div>
          <div><dt>Tuyến</dt><dd>{route(b) || '—'}</dd></div>
          <div><dt>Ngày giờ vận chuyển</dt><dd>{fmtDateTime(b.transport_at) || '—'}</dd></div>
          <div><dt>Xe/container</dt><dd>{b.unit_count} × {b.vehicle_type || '—'}</dd></div>
          <div><dt>Nhà vận tải</dt><dd>{b.supplier_name || '—'}</dd></div>
          <div><dt>Cập nhật lần cuối</dt><dd>{fmtDateTime(b.updated_at)}</dd></div>
          {b.special_instructions && <div className="span-all"><dt>Yêu cầu đặc biệt</dt><dd className="pre">{b.special_instructions}</dd></div>}
          {b.internal_notes && <div className="span-all"><dt>Ghi chú nội bộ</dt><dd className="pre">{b.internal_notes}</dd></div>}
        </dl>
      </div>

      <h2>Xe / Container ({units.length})</h2>
      {units.length === 0 ? (
        <p className="panel muted">Chưa có xe/container.</p>
      ) : (
        <ul className="cards always">
          {units.map((u) => (
            <li key={u.id} className="panel">
              <div className="row-between">
                <strong>#{u.seq} · {u.vehicle_type || 'Xe'}{u.container_no && ` · ${u.container_no}`}</strong>
                <StatusBadge status={u.status} />
              </div>
              <div className="small">
                {[u.driver_name, u.driver_phone && <a key="p" href={`tel:${u.driver_phone}`}>{u.driver_phone}</a>]
                  .filter(Boolean).map((x, i) => <span key={i}>{i > 0 && ' · '}{x}</span>)}
              </div>
              <div className="muted small">
                {[u.truck_plate && `Xe ${u.truck_plate}`, u.trailer_plate && `Moóc ${u.trailer_plate}`, u.seal_no && `Seal ${u.seal_no}`]
                  .filter(Boolean).join(' · ')}
              </div>
              <div className="muted small">
                {u.pickup_at && `Lấy: ${fmtDateTime(u.pickup_at)}`}{u.pickup_at && u.delivery_at && ' · '}
                {u.delivery_at && `Giao: ${fmtDateTime(u.delivery_at)}`}
              </div>
              {u.notes && <div className="small pre">{u.notes}</div>}
            </li>
          ))}
        </ul>
      )}

      <h2>Lịch sử cập nhật</h2>
      {!history ? (
        <p className="muted">Đang tải…</p>
      ) : logs.length === 0 ? (
        <p className="panel muted">Chưa có lịch sử.</p>
      ) : (
        <div className="table-wrap panel always">
          <table className="history">
            <thead><tr><th>Thời gian</th><th>Người cập nhật</th><th>Mục</th><th>Giá trị cũ</th><th>Giá trị mới</th></tr></thead>
            <tbody>
              {logs.map((l) => {
                const who = (l.changed_by && history.users.get(l.changed_by)) || '—'
                const target = l.table_name === 'booking_units' ? (unitLabel.get(l.record_id) ?? 'Xe/Cont (đã xoá)') + ': ' : ''
                const what =
                  l.action === 'INSERT' ? (l.table_name === 'bookings' ? 'Tạo booking' : `${target}Thêm mới`)
                  : l.action === 'DELETE' ? `${target}Đã xoá`
                  : target + (FIELD_LABEL[l.field ?? ''] ?? l.field)
                return (
                  <tr key={l.id}>
                    <td>{fmtDateTime(l.changed_at)}</td>
                    <td>{who}</td>
                    <td>{what}</td>
                    <td className="wrap">{l.action === 'UPDATE' ? showValue(l.field, l.old_value) : ''}</td>
                    <td className="wrap">{l.action === 'UPDATE' ? showValue(l.field, l.new_value) : ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
