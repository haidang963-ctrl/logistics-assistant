import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import StatusBadge from '../components/StatusBadge'
import { useOrg } from '../lib/auth'
import { route, updateUnit, type Booking, type BookingUnit } from '../lib/bookings'
import type { BookingStatus } from '../lib/database.types'
import { useOnline } from '../lib/hooks'
import { STATUSES, STATUS_LABEL } from '../lib/labels'
import { errorText, supabase } from '../lib/supabase'
import { addDays, fmtDateTime, fromLocalInput, toLocalInput, vnDayStart, vnToday } from '../lib/time'

type BookingLite = Pick<Booking, 'id' | 'booking_code' | 'customer_name' | 'pickup_location' | 'delivery_location' |
  'supplier_name' | 'transport_at' | 'vehicle_type' | 'unit_count' | 'status'>

interface Row {
  key: string
  booking: BookingLite
  unit: BookingUnit | null // null = booking without any unit yet
  time: string | null
}

const BOOKING_COLS = 'id, booking_code, customer_name, pickup_location, delivery_location, supplier_name, transport_at, vehicle_type, unit_count, status'

async function loadRows(orgId: string, from: string, to: string): Promise<Row[]> {
  const start = vnDayStart(from)
  const end = vnDayStart(addDays(to, 1))
  // Units by their own pickup time, plus bookings in range (for units without a time, or no units yet)
  const [u, b] = await Promise.all([
    supabase.from('booking_units').select(`*, bookings!inner(${BOOKING_COLS})`).eq('org_id', orgId)
      .gte('pickup_at', start).lt('pickup_at', end).order('pickup_at'),
    supabase.from('bookings').select(`${BOOKING_COLS}, booking_units(*)`).eq('org_id', orgId)
      .gte('transport_at', start).lt('transport_at', end).neq('status', 'Cancelled').order('transport_at'),
  ])
  if (u.error) throw u.error
  if (b.error) throw b.error

  const rows: Row[] = []
  const seen = new Set<string>()
  for (const x of u.data ?? []) {
    const { bookings, ...unit } = x as unknown as BookingUnit & { bookings: BookingLite }
    seen.add(unit.id)
    rows.push({ key: unit.id, booking: bookings, unit, time: unit.pickup_at })
  }
  for (const x of b.data ?? []) {
    const { booking_units, ...booking } = x as unknown as BookingLite & { booking_units: BookingUnit[] }
    const units = booking_units ?? []
    if (!units.length) rows.push({ key: booking.id, booking, unit: null, time: booking.transport_at })
    for (const unit of units)
      if (!unit.pickup_at && !seen.has(unit.id)) rows.push({ key: unit.id, booking, unit, time: booking.transport_at })
  }
  rows.sort((a, z) => (a.time ?? '').localeCompare(z.time ?? '') || a.booking.booking_code.localeCompare(z.booking.booking_code) ||
    (a.unit?.seq ?? 0) - (z.unit?.seq ?? 0))
  return rows
}

export default function Dispatch() {
  const org = useOrg()
  const [from, setFrom] = useState(vnToday())
  const [to, setTo] = useState(vnToday())
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<BookingUnit | null>(null)
  const [msg, setMsg] = useState('')

  const load = useCallback(() => {
    setError('')
    loadRows(org.orgId, from, to).then(setRows).catch((e) => setError(errorText(e)))
  }, [org.orgId, from, to])

  useEffect(() => {
    setRows(null)
    load()
  }, [load])

  function quick(d: 'today' | 'tomorrow' | 'week') {
    const t = vnToday()
    if (d === 'today') { setFrom(t); setTo(t) }
    if (d === 'tomorrow') { setFrom(addDays(t, 1)); setTo(addDays(t, 1)) }
    if (d === 'week') { setFrom(t); setTo(addDays(t, 6)) }
  }

  return (
    <section>
      <div className="page-head"><h1>Vận tải / Điều xe</h1></div>
      <div className="filters panel">
        <div className="btn-row">
          <button onClick={() => quick('today')}>Hôm nay</button>
          <button onClick={() => quick('tomorrow')}>Ngày mai</button>
          <button onClick={() => quick('week')}>7 ngày tới</button>
        </div>
        <label className="inline"><span>Từ</span><input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="inline"><span>Đến</span><input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
      </div>
      {msg && <p className="success">{msg}</p>}
      {error && <p className="error">{error}</p>}
      {!rows && !error && <p className="muted">Đang tải…</p>}
      {rows && rows.length === 0 && <p className="panel muted">Không có chuyến nào trong khoảng ngày này.</p>}

      {rows && rows.length > 0 && (
        <>
          <div className="table-wrap panel">
            <table>
              <thead>
                <tr><th>Giờ</th><th>Booking</th><th>Khách hàng</th><th>Tuyến</th><th>Nhà vận tải</th>
                  <th>Xe/Container</th><th>Tài xế</th><th>Trạng thái</th><th></th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key}>
                    <td>{fmtDateTime(r.time)}</td>
                    <td><Link to={`/bookings/${r.booking.id}`}>{r.booking.booking_code}</Link></td>
                    <td>{r.booking.customer_name}</td>
                    <td className="wrap">{route(r.booking)}</td>
                    <td>{r.booking.supplier_name}</td>
                    <td>{r.unit ? unitText(r.unit) : <span className="muted">{r.booking.unit_count} × {r.booking.vehicle_type ?? 'xe'} (chưa điều)</span>}</td>
                    <td>{r.unit?.driver_name}{r.unit?.driver_phone && <div className="muted small">{r.unit.driver_phone}</div>}</td>
                    <td><StatusBadge status={(r.unit?.status ?? r.booking.status) as BookingStatus} /></td>
                    <td>{org.canEdit && (r.unit
                      ? <button onClick={() => { setMsg(''); setEditing(r.unit) }}>Cập nhật</button>
                      : <Link to={`/bookings/${r.booking.id}/edit`} className="button">Thêm xe</Link>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="cards">
            {rows.map((r) => (
              <li key={r.key} className="panel">
                <div className="row-between">
                  <Link to={`/bookings/${r.booking.id}`}><strong>{r.booking.booking_code}</strong></Link>
                  <StatusBadge status={(r.unit?.status ?? r.booking.status) as BookingStatus} />
                </div>
                <div>{r.booking.customer_name}</div>
                <div className="muted small">{fmtDateTime(r.time) || 'Chưa có giờ'} · {route(r.booking)}</div>
                <div className="small">
                  {r.unit ? unitText(r.unit) : `${r.booking.unit_count} × ${r.booking.vehicle_type ?? 'xe'} (chưa điều)`}
                  {r.booking.supplier_name && ` · ${r.booking.supplier_name}`}
                </div>
                {r.unit?.driver_name && (
                  <div className="small">{r.unit.driver_name}{r.unit.driver_phone && <> · <a href={`tel:${r.unit.driver_phone}`}>{r.unit.driver_phone}</a></>}</div>
                )}
                {org.canEdit && (r.unit
                  ? <button className="block" onClick={() => { setMsg(''); setEditing(r.unit) }}>Cập nhật</button>
                  : <Link to={`/bookings/${r.booking.id}/edit`} className="button block">Thêm xe</Link>)}
              </li>
            ))}
          </ul>
        </>
      )}

      {editing && (
        <QuickEdit unit={editing} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); setMsg('Đã lưu lên máy chủ.'); load() }} />
      )}
    </section>
  )
}

function unitText(u: BookingUnit): string {
  return [u.vehicle_type, u.container_no, u.truck_plate].filter(Boolean).join(' · ') || `Xe #${u.seq}`
}

function QuickEdit({ unit, onClose, onSaved }: { unit: BookingUnit; onClose: () => void; onSaved: () => void }) {
  const online = useOnline()
  const [f, setF] = useState({
    driver_name: unit.driver_name ?? '', driver_phone: unit.driver_phone ?? '', truck_plate: unit.truck_plate ?? '',
    trailer_plate: unit.trailer_plate ?? '', container_no: unit.container_no ?? '', seal_no: unit.seal_no ?? '',
    pickup_at: unit.pickup_at, delivery_at: unit.delivery_at, status: unit.status,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const up = (v: string) => v.trim().toUpperCase() || null
    try {
      await updateUnit(unit, {
        driver_name: f.driver_name.trim() || null, driver_phone: f.driver_phone.trim() || null,
        truck_plate: up(f.truck_plate), trailer_plate: up(f.trailer_plate), container_no: up(f.container_no),
        seal_no: up(f.seal_no), pickup_at: f.pickup_at, delivery_at: f.delivery_at, status: f.status,
      })
      onSaved()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal panel" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h2>Cập nhật xe/container #{unit.seq}</h2>
        <fieldset disabled={busy}>
          <div className="grid">
            <label><span>Trạng thái</span>
              <select value={f.status} onChange={set('status')}>
                {STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
              </select>
            </label>
            <label><span>Tài xế</span><input value={f.driver_name} onChange={set('driver_name')} /></label>
            <label><span>SĐT tài xế</span><input type="tel" value={f.driver_phone} onChange={set('driver_phone')} /></label>
            <label><span>Biển số xe</span><input value={f.truck_plate} onChange={set('truck_plate')} /></label>
            <label><span>Biển số rơ moóc</span><input value={f.trailer_plate} onChange={set('trailer_plate')} /></label>
            <label><span>Số container</span><input value={f.container_no} onChange={set('container_no')} /></label>
            <label><span>Số seal</span><input value={f.seal_no} onChange={set('seal_no')} /></label>
            <label><span>Giờ lấy hàng</span>
              <input type="datetime-local" value={toLocalInput(f.pickup_at)} onChange={(e) => setF((x) => ({ ...x, pickup_at: fromLocalInput(e.target.value) }))} />
            </label>
            <label><span>Giờ giao hàng</span>
              <input type="datetime-local" value={toLocalInput(f.delivery_at)} onChange={(e) => setF((x) => ({ ...x, delivery_at: fromLocalInput(e.target.value) }))} />
            </label>
          </div>
        </fieldset>
        {error && <p className="error">{error}</p>}
        <div className="btn-row end">
          <button type="button" onClick={onClose} disabled={busy}>Huỷ</button>
          <button className="primary" disabled={busy || !online}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
        </div>
      </form>
    </div>
  )
}
