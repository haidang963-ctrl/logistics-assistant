import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import StatusBadge from '../components/StatusBadge'
import { useToast } from '../components/toast'
import { EmptyState, ErrorBox, Loading, PageHeader, Segmented } from '../components/ui'
import UnitQuickEdit from '../components/UnitQuickEdit'
import { useOrg } from '../lib/auth'
import { route, type BookingUnit } from '../lib/bookings'
import type { BookingStatus } from '../lib/database.types'
import { loadDispatch, unitText, type DispatchRow } from '../lib/dispatch'
import { STATUSES, STATUS_LABEL } from '../lib/labels'
import { unitTimeline, type TlUnit } from '../lib/progress'
import { errorText } from '../lib/supabase'
import { addDays, fmtDate, fmtDateTime, vnToday } from '../lib/time'
import { DateInput } from '../components/DateTimeInputs'

type Quick = 'today' | 'tomorrow' | 'week'

/** A unit row shows the unit's own status; a booking without units shows the booking status */
function rowStatus(r: DispatchRow): BookingStatus {
  return (r.unit?.status ?? r.booking.status) as BookingStatus
}

/** Unit time, or the booking's planned time clearly marked when the unit has no pickup time yet */
function timeCell(r: DispatchRow) {
  if (r.ownTime) return fmtDateTime(r.time)
  if (!r.unit) return fmtDateTime(r.time) || <span className="muted">Chưa có giờ</span>
  return <span className="muted" title="Xe chưa có giờ lấy hàng, hiển thị giờ dự kiến của shipment">
    Chưa có giờ lấy hàng{r.time && <span className="sub">Shipment: {fmtDateTime(r.time)}</span>}</span>
}

/** "Xe 2/3" for bookings with several units, so it is clear the other units exist */
function unitNo(r: DispatchRow) {
  return r.unit && r.unitTotal > 1 ? <span className="unit-no">Xe {r.unit.seq}/{r.unitTotal}</span> : null
}

export default function Dispatch() {
  const org = useOrg()
  const toast = useToast()
  const [from, setFrom] = useState(vnToday())
  const [to, setTo] = useState(vnToday())
  const [rows, setRows] = useState<DispatchRow[] | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<{ unit: BookingUnit; code: string } | null>(null)
  const [q, setQ] = useState('')
  const [supplier, setSupplier] = useState('')
  const [status, setStatus] = useState('')

  const load = useCallback(() => {
    setError('')
    loadDispatch(org.orgId, from, to).then(setRows).catch((e) => setError(errorText(e)))
  }, [org.orgId, from, to])

  useEffect(() => {
    setRows(null)
    load()
  }, [load])

  const t = vnToday()
  const quick: Quick | null =
    from === t && to === t ? 'today' : from === addDays(t, 1) && to === addDays(t, 1) ? 'tomorrow' : from === t && to === addDays(t, 6) ? 'week' : null
  function setQuick(d: Quick) {
    if (d === 'today') { setFrom(t); setTo(t) }
    if (d === 'tomorrow') { setFrom(addDays(t, 1)); setTo(addDays(t, 1)) }
    if (d === 'week') { setFrom(t); setTo(addDays(t, 6)) }
  }

  const suppliers = useMemo(() => [...new Set((rows ?? []).map((r) => r.booking.supplier_name).filter((x): x is string => !!x))].sort(), [rows])
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (rows ?? []).filter((r) => {
      if (supplier && r.booking.supplier_name !== supplier) return false
      if (status && rowStatus(r) !== status) return false
      if (!s) return true
      return [r.booking.booking_code, r.booking.customer_name, r.unit?.container_no, r.unit?.truck_plate, r.unit?.trailer_plate,
        r.unit?.driver_name, r.unit?.driver_phone, r.unit?.seal_no]
        .some((v) => v?.toLowerCase().includes(s))
    })
  }, [rows, q, supplier, status])

  const edit = (r: DispatchRow) => r.unit && setEditing({ unit: r.unit, code: r.booking.booking_code })
  const action = (r: DispatchRow) => org.canEdit && (r.unit
    ? <button className="btn" onClick={() => edit(r)}>Cập nhật</button>
    : <Link to={`/bookings/${r.booking.id}/edit`} className="btn"><Icon name="plus" size={16} /> Thêm xe</Link>)

  return (
    <section>
      <PageHeader title="Vận tải / Điều xe" subtitle={from === to ? fmtDate(from) : `${fmtDate(from)} – ${fmtDate(to)}`} />

      <div className="card flush">
        <div className="toolbar">
          <Segmented<Quick> value={quick} onChange={setQuick}
            options={[{ value: 'today', label: 'Hôm nay' }, { value: 'tomorrow', label: 'Ngày mai' }, { value: 'week', label: '7 ngày tới' }]} />
          <div className="range">
            <DateInput aria-label="Từ ngày" value={from} onChange={(v) => v && setFrom(v)} />
            <span className="muted">–</span>
            <DateInput aria-label="Đến ngày" value={to} onChange={(v) => v && setTo(v)} />
          </div>
        </div>
        <div className="toolbar">
          <div className="search">
            <Icon name="search" size={16} />
            <input type="search" placeholder="Tìm shipment, container, biển số, tài xế…" aria-label="Tìm kiếm" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select aria-label="Nhà vận tải" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
            <option value="">Nhà vận tải</option>
            {suppliers.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select aria-label="Trạng thái xe" title="Lọc theo trạng thái của từng xe/container" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Trạng thái xe</option>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
          {rows && <span className="count">{shown.length} chuyến</span>}
        </div>

        {error && <div style={{ padding: 16 }}><ErrorBox>{error}</ErrorBox></div>}
        {!rows && !error && <div style={{ padding: '0 16px' }}><Loading /></div>}
        {rows && shown.length === 0 && (
          <EmptyState icon="truck" title="Không có chuyến nào">
            {rows.length ? 'Không có chuyến khớp bộ lọc.' : 'Không có chuyến nào trong khoảng ngày này.'}
          </EmptyState>
        )}

        {shown.length > 0 && (
          <>
            <div className="table-scroll only-desktop">
              <table className="table">
                <thead>
                  <tr><th>Giờ</th><th>Shipment</th><th>Tuyến</th><th>Nhà vận tải</th><th>Xe / Container</th>
                    <th>Tài xế</th><th title="Trạng thái của từng xe/container">Trạng thái xe</th><th></th></tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.key}>
                      <td className="tight mono">{timeCell(r)}</td>
                      <td className="cell-2"><Link to={`/bookings/${r.booking.id}`} className="id">{r.booking.booking_code}</Link>
                        <span className="sub">{r.booking.customer_name}</span></td>
                      <td>{route(r.booking) || <span className="muted">—</span>}</td>
                      <td>{r.booking.supplier_name || <span className="muted">—</span>}</td>
                      <td>{r.unit ? <>{unitText(r.unit)}{unitNo(r)}</> : <span className="warn-text">{r.booking.unit_count ? `${r.booking.unit_count} × ` : ''}{r.booking.vehicle_type ?? 'xe'} · chưa điều</span>}</td>
                      <td className="cell-2">{r.unit?.driver_name || <span className="muted">—</span>}
                        {r.unit?.driver_phone && <span className="sub"><a href={`tel:${r.unit.driver_phone}`}>{r.unit.driver_phone}</a></span>}</td>
                      <td><StatusBadge status={rowStatus(r)} /></td>
                      <td className="tight">{action(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="list only-mobile dispatch-cards">
              {shown.map((r) => (
                <li key={r.key} className="list-item">
                  <div className="li-top">
                    <Link to={`/bookings/${r.booking.id}`} className="li-title">{r.booking.booking_code}</Link>
                    {r.unit && r.unit.status !== 'Cancelled' ? <b className="dc-tt">{unitTimeline(r.unit as unknown as TlUnit, undefined, [], t, { importing: r.booking.transport_type === 'Import' }).text}</b> : <StatusBadge status={rowStatus(r)} />}
                  </div>
                  <div className="dc-customer">{r.booking.customer_name}</div>
                  <div className="dc-row"><Icon name="clock" size={15} />
                    <span className="dc-time">{timeCell(r)}</span></div>
                  <div className="dc-row"><Icon name="pin" size={15} /><span>{route(r.booking) || 'Chưa có tuyến'}</span></div>
                  <div className="dc-row"><Icon name="box" size={15} />
                    {r.unit ? (
                      <span>
                        <b>{r.unit.container_no || 'Chưa có số cont'}</b>{' · '}<b>{r.unit.truck_plate || 'Chưa có biển số'}</b>
                        {r.unit.vehicle_type && <span className="muted"> · {r.unit.vehicle_type}</span>}{unitNo(r)}
                      </span>
                    ) : <span className="warn-text">{r.booking.unit_count ? `${r.booking.unit_count} × ` : ''}{r.booking.vehicle_type ?? 'xe'} · chưa điều xe</span>}
                  </div>
                  <div className="dc-row"><Icon name="user" size={15} />
                    <span>{r.unit?.driver_name || <span className="muted">Chưa có tài xế</span>}
                      {r.unit?.driver_phone && <> · <a href={`tel:${r.unit.driver_phone}`}>{r.unit.driver_phone}</a></>}
                      {r.booking.supplier_name && <span className="muted"> · {r.booking.supplier_name}</span>}</span>
                  </div>
                  {org.canEdit && <div className="dc-action"><Link to={`/bookings/${r.booking.id}${r.unit ? `?xe=${r.unit.id}` : ''}`} className="btn btn-block">{r.unit ? 'Cập nhật' : 'Thêm xe'}</Link></div>}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {editing && (
        <UnitQuickEdit unit={editing.unit} code={editing.code} onClose={() => setEditing(null)}
          onSaved={(changed) => { setEditing(null); toast(changed ? 'Đã lưu lên máy chủ.' : 'Không có thay đổi.'); if (changed) load() }} />
      )}
    </section>
  )
}
