import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import StatusBadge from '../components/StatusBadge'
import { useToast } from '../components/toast'
import { Dialog, EmptyState, ErrorBox, Field, Loading, PageHeader, Segmented } from '../components/ui'
import { useOrg } from '../lib/auth'
import { route, updateUnit, type BookingUnit } from '../lib/bookings'
import type { BookingStatus } from '../lib/database.types'
import { loadDispatch, unitText, type DispatchRow } from '../lib/dispatch'
import { useOnline } from '../lib/hooks'
import { STATUSES, STATUS_LABEL } from '../lib/labels'
import { errorText } from '../lib/supabase'
import { addDays, fmtDate, fmtDateTime, vnToday } from '../lib/time'
import { DateInput, DateTimeInput } from '../components/DateTimeInputs'

type Quick = 'today' | 'tomorrow' | 'week'

function rowStatus(r: DispatchRow): BookingStatus {
  return (r.unit?.status ?? r.booking.status) as BookingStatus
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
      return [r.booking.booking_code, r.booking.customer_name, r.unit?.container_no, r.unit?.truck_plate, r.unit?.trailer_plate, r.unit?.driver_name]
        .some((v) => v?.toLowerCase().includes(s))
    })
  }, [rows, q, supplier, status])

  const edit = (r: DispatchRow) => r.unit && setEditing({ unit: r.unit, code: r.booking.booking_code })
  const action = (r: DispatchRow, block = false) => org.canEdit && (r.unit
    ? <button className={`btn ${block ? 'btn-block' : ''}`} onClick={() => edit(r)}>Cập nhật</button>
    : <Link to={`/bookings/${r.booking.id}/edit`} className={`btn ${block ? 'btn-block' : ''}`}><Icon name="plus" size={16} /> Thêm xe</Link>)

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
            <input type="search" placeholder="Tìm booking, container, biển số…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select aria-label="Nhà vận tải" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
            <option value="">Nhà vận tải</option>
            {suppliers.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select aria-label="Trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Trạng thái</option>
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
                  <tr><th>Giờ</th><th>Booking</th><th>Tuyến</th><th>Nhà vận tải</th><th>Xe / Container</th>
                    <th>Tài xế</th><th>Trạng thái</th><th></th></tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.key}>
                      <td className="tight mono">{fmtDateTime(r.time) || <span className="muted">Chưa có giờ</span>}</td>
                      <td className="cell-2"><Link to={`/bookings/${r.booking.id}`} className="id">{r.booking.booking_code}</Link>
                        <span className="sub">{r.booking.customer_name}</span></td>
                      <td>{route(r.booking) || <span className="muted">—</span>}</td>
                      <td>{r.booking.supplier_name || <span className="muted">—</span>}</td>
                      <td>{r.unit ? unitText(r.unit) : <span className="warn-text">{r.booking.unit_count ? `${r.booking.unit_count} × ` : ''}{r.booking.vehicle_type ?? 'xe'} · chưa điều</span>}</td>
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
                    <StatusBadge status={rowStatus(r)} />
                  </div>
                  <div className="dc-customer">{r.booking.customer_name}</div>
                  <div className="dc-row"><Icon name="clock" size={15} />
                    <span className="dc-time">{fmtDateTime(r.time) || 'Chưa có giờ'}</span></div>
                  <div className="dc-row"><Icon name="pin" size={15} /><span>{route(r.booking) || 'Chưa có tuyến'}</span></div>
                  <div className="dc-row"><Icon name="box" size={15} />
                    {r.unit ? (
                      <span>
                        <b>{r.unit.container_no || 'Chưa có số cont'}</b>{' · '}<b>{r.unit.truck_plate || 'Chưa có biển số'}</b>
                        {r.unit.vehicle_type && <span className="muted"> · {r.unit.vehicle_type}</span>}
                      </span>
                    ) : <span className="warn-text">{r.booking.unit_count ? `${r.booking.unit_count} × ` : ''}{r.booking.vehicle_type ?? 'xe'} · chưa điều xe</span>}
                  </div>
                  <div className="dc-row"><Icon name="user" size={15} />
                    <span>{r.unit?.driver_name || <span className="muted">Chưa có tài xế</span>}
                      {r.unit?.driver_phone && <> · <a href={`tel:${r.unit.driver_phone}`}>{r.unit.driver_phone}</a></>}
                      {r.booking.supplier_name && <span className="muted"> · {r.booking.supplier_name}</span>}</span>
                  </div>
                  <div className="dc-action">{action(r, true)}</div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {editing && (
        <QuickEdit unit={editing.unit} code={editing.code} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); toast('Đã lưu lên máy chủ.'); load() }} />
      )}
    </section>
  )
}

function QuickEdit({ unit, code, onClose, onSaved }: { unit: BookingUnit; code: string; onClose: () => void; onSaved: () => void }) {
  const online = useOnline()
  const [f, setF] = useState({
    driver_name: unit.driver_name ?? '', driver_phone: unit.driver_phone ?? '', truck_plate: unit.truck_plate ?? '',
    trailer_plate: unit.trailer_plate ?? '', container_no: unit.container_no ?? '', seal_no: unit.seal_no ?? '',
    pickup_at: unit.pickup_at, delivery_at: unit.delivery_at, status: unit.status,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  const caps = { autoCapitalize: 'characters', autoCorrect: 'off', spellCheck: false } as const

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
    <Dialog title={`${code} · Xe/Cont #${unit.seq}`} onClose={() => !busy && onClose()}
      footer={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>Huỷ</button>
        <button type="submit" form="quick-edit" className="btn btn-primary" disabled={busy || !online}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
      </>}>
      <form id="quick-edit" onSubmit={save}>
        <fieldset disabled={busy}>
          <div className="form-grid">
            <Field label="Trạng thái" className="span-all">
              <select value={f.status} onChange={set('status')}>
                {STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
              </select>
            </Field>
            <Field label="Tài xế"><input value={f.driver_name} onChange={set('driver_name')} /></Field>
            <Field label="SĐT tài xế"><input type="tel" inputMode="tel" value={f.driver_phone} onChange={set('driver_phone')} /></Field>
            <Field label="Biển số xe"><input {...caps} value={f.truck_plate} onChange={set('truck_plate')} /></Field>
            <Field label="Biển số rơ moóc"><input {...caps} value={f.trailer_plate} onChange={set('trailer_plate')} /></Field>
            <Field label="Số container"><input {...caps} value={f.container_no} onChange={set('container_no')} /></Field>
            <Field label="Số seal"><input {...caps} value={f.seal_no} onChange={set('seal_no')} /></Field>
            <Field label="Giờ lấy hàng">
              <DateTimeInput label="Giờ lấy hàng" value={f.pickup_at} onChange={(v) => setF((x) => ({ ...x, pickup_at: v }))} />
            </Field>
            <Field label="Giờ giao hàng">
              <DateTimeInput label="Giờ giao hàng" value={f.delivery_at} onChange={(v) => setF((x) => ({ ...x, delivery_at: v }))} />
            </Field>
          </div>
        </fieldset>
        {error && <div style={{ marginTop: 12 }}><ErrorBox>{error}</ErrorBox></div>}
      </form>
    </Dialog>
  )
}
