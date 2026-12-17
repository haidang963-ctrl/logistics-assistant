import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useBlocker, useNavigate, useParams } from 'react-router-dom'
import Icon from '../components/Icon'
import MasterInput from '../components/MasterInput'
import { useOrg } from '../lib/auth'
import { getBooking, saveBooking, type BookingDraft, type UnitDraft } from '../lib/bookings'
import type { BookingStatus, TransportType } from '../lib/database.types'
import { useOnline, useUnsavedWarning } from '../lib/hooks'
import { STATUSES, STATUS_LABEL, TRANSPORT_LABEL, TRANSPORT_TYPES } from '../lib/labels'
import { inMaster, loadAllMaster, type MasterKind, type MasterLists } from '../lib/master'
import { errorText } from '../lib/supabase'
import { fromLocalInput, toLocalInput, vnToday } from '../lib/time'

const EMPTY_MASTER: MasterLists = { customer: [], supplier: [], location: [], vehicle_type: [] }

function emptyBooking(): BookingDraft {
  return {
    booking_date: vnToday(),
    transport_type: 'Domestic',
    customer_name: '',
    pickup_location: '',
    delivery_location: '',
    transport_at: null,
    vehicle_type: '',
    unit_count: 1,
    supplier_name: '',
    status: 'New',
    special_instructions: '',
    internal_notes: '',
  }
}

function emptyUnit(b: BookingDraft): UnitDraft {
  return {
    vehicle_type: b.vehicle_type,
    driver_name: '',
    driver_phone: '',
    truck_plate: '',
    trailer_plate: '',
    container_no: '',
    seal_no: '',
    pickup_at: b.transport_at,
    delivery_at: null,
    status: 'New',
    notes: '',
  }
}

const s = (v: string | null | undefined) => v ?? ''

export default function BookingForm() {
  const { id } = useParams()
  const isNew = !id
  const org = useOrg()
  const nav = useNavigate()
  const online = useOnline()

  const [master, setMaster] = useState<MasterLists>(EMPTY_MASTER)
  const [b, setB] = useState<BookingDraft>(emptyBooking)
  const [units, setUnits] = useState<UnitDraft[]>([])
  const [code, setCode] = useState('')
  const [saveNew, setSaveNew] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)
  const savingRef = useRef(false)
  const allowNav = useRef(false)

  useUnsavedWarning(dirty)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => !allowNav.current && dirty && currentLocation.pathname !== nextLocation.pathname)

  useEffect(() => {
    let cancelled = false
    Promise.all([loadAllMaster(org.orgId), id ? getBooking(id) : null])
      .then(([m, data]) => {
        if (cancelled) return
        setMaster(m)
        if (data) {
          const x = data.booking
          setCode(x.booking_code)
          setB({
            id: x.id, version: x.version, booking_date: x.booking_date, transport_type: x.transport_type,
            customer_name: x.customer_name, pickup_location: s(x.pickup_location), delivery_location: s(x.delivery_location),
            transport_at: x.transport_at, vehicle_type: s(x.vehicle_type), unit_count: x.unit_count,
            supplier_name: s(x.supplier_name), status: x.status, special_instructions: s(x.special_instructions),
            internal_notes: s(x.internal_notes),
          })
          setUnits(data.units.map((u) => ({
            id: u.id, version: u.version, vehicle_type: s(u.vehicle_type), driver_name: s(u.driver_name),
            driver_phone: s(u.driver_phone), truck_plate: s(u.truck_plate), trailer_plate: s(u.trailer_plate),
            container_no: s(u.container_no), seal_no: s(u.seal_no), pickup_at: u.pickup_at, delivery_at: u.delivery_at,
            status: u.status, notes: s(u.notes),
          })))
        }
      })
      .catch((e) => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [id, org.orgId])

  function setField<K extends keyof BookingDraft>(k: K, v: BookingDraft[K]) {
    setDirty(true)
    setB((x) => ({ ...x, [k]: v }))
  }
  function setUnit(i: number, patch: Partial<UnitDraft>) {
    setDirty(true)
    setUnits((us) => us.map((u, j) => (j === i ? { ...u, ...patch } : u)))
  }
  function addUnit() {
    setDirty(true)
    setUnits((us) => {
      const next = [...us, emptyUnit(b)]
      if (b.unit_count < next.length) setB((x) => ({ ...x, unit_count: next.length }))
      return next
    })
  }
  function removeUnit(i: number) {
    const u = units[i]
    const label = u.container_no || u.truck_plate || `#${i + 1}`
    if (!confirm(`Xoá xe/container ${label} khỏi booking? Thay đổi sẽ được ghi vào lịch sử khi bạn lưu.`)) return
    setDirty(true)
    setUnits((us) => us.filter((_, j) => j !== i))
  }

  // New master-data values typed by the user (default: offer to save them)
  const newValues = useMemo(() => {
    const out: { key: string; kind: MasterKind; name: string }[] = []
    const add = (kind: MasterKind, name: string) => {
      const n = name.trim()
      if (n && !inMaster(master[kind], n) && !out.some((o) => o.kind === kind && o.name.toLowerCase() === n.toLowerCase()))
        out.push({ key: `${kind}:${n.toLowerCase()}`, kind, name: n })
    }
    add('customer', b.customer_name)
    add('supplier', b.supplier_name)
    add('location', b.pickup_location)
    add('location', b.delivery_location)
    add('vehicle_type', b.vehicle_type)
    for (const u of units) add('vehicle_type', u.vehicle_type)
    return out
  }, [b, units, master])

  const wantSave = (kind: MasterKind, name: string) => saveNew[`${kind}:${name.trim().toLowerCase()}`] ?? true
  const toggleSave = (kind: MasterKind, name: string) => (v: boolean) =>
    setSaveNew((x) => ({ ...x, [`${kind}:${name.trim().toLowerCase()}`]: v }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (savingRef.current) return // prevent double submit
    if (!online) {
      setError('Đang mất mạng. Booking CHƯA được lưu. Hãy thử lại khi có mạng.')
      return
    }
    if (!b.customer_name.trim()) {
      setError('Vui lòng nhập khách hàng.')
      return
    }
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      const toSave = newValues.filter((v) => wantSave(v.kind, v.name)).map(({ kind, name }) => ({ kind, name }))
      const saved = await saveBooking(org.orgId, b, units, toSave)
      // Navigate only after the server confirmed; the detail page shows the confirmation.
      allowNav.current = true
      setDirty(false)
      nav(`/bookings/${saved.id}`, { replace: true, state: { saved: true } })
    } catch (err) {
      setError(errorText(err))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  if (loading) return <p className="muted">Đang tải…</p>
  if (!org.canEdit) return <p className="panel">Bạn chỉ có quyền xem.</p>

  const disabled = saving
  return (
    <form className="booking-form" onSubmit={submit}>
      <div className="page-head">
        <h1>{isNew ? 'Booking mới' : `Sửa booking ${code}`}</h1>
        <Link to={isNew ? '/bookings' : `/bookings/${id}`}><Icon name="back" size={16} /> Quay lại</Link>
      </div>
      {isNew && <p className="muted small">Mã booking sẽ được tạo tự động khi lưu.</p>}

      <fieldset className="panel" disabled={disabled}>
        <legend>Thông tin chung</legend>
        <div className="grid">
          <label><span>Ngày booking <span className="req">*</span></span>
            <input type="date" value={b.booking_date} onChange={(e) => setField('booking_date', e.target.value)} required />
          </label>
          <label><span>Loại vận chuyển <span className="req">*</span></span>
            <select value={b.transport_type} onChange={(e) => setField('transport_type', e.target.value as TransportType)}>
              {TRANSPORT_TYPES.map((t) => <option key={t} value={t}>{TRANSPORT_LABEL[t]}</option>)}
            </select>
          </label>
          <label><span>Trạng thái</span>
            <select value={b.status} onChange={(e) => setField('status', e.target.value as BookingStatus)}>
              {STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
            </select>
          </label>
          <MasterInput label="Khách hàng" required value={b.customer_name} list={master.customer}
            onChange={(v) => setField('customer_name', v)}
            save={wantSave('customer', b.customer_name)} onSaveChange={toggleSave('customer', b.customer_name)} />
        </div>
      </fieldset>

      <fieldset className="panel" disabled={disabled}>
        <legend>Tuyến và lịch</legend>
        <div className="grid">
          <MasterInput label="Điểm lấy hàng" value={b.pickup_location} list={master.location}
            onChange={(v) => setField('pickup_location', v)}
            save={wantSave('location', b.pickup_location)} onSaveChange={toggleSave('location', b.pickup_location)} />
          <MasterInput label="Điểm giao hàng" value={b.delivery_location} list={master.location}
            onChange={(v) => setField('delivery_location', v)}
            save={wantSave('location', b.delivery_location)} onSaveChange={toggleSave('location', b.delivery_location)} />
          <label><span>Ngày giờ vận chuyển</span>
            <input type="datetime-local" value={toLocalInput(b.transport_at)}
              onChange={(e) => setField('transport_at', fromLocalInput(e.target.value))} />
          </label>
        </div>
      </fieldset>

      <fieldset className="panel" disabled={disabled}>
        <legend>Phương tiện và nhà vận tải</legend>
        <div className="grid">
          <MasterInput label="Loại xe/container" value={b.vehicle_type} list={master.vehicle_type}
            onChange={(v) => setField('vehicle_type', v)}
            save={wantSave('vehicle_type', b.vehicle_type)} onSaveChange={toggleSave('vehicle_type', b.vehicle_type)} />
          <label><span>Số lượng xe/container</span>
            <input type="number" min={0} step={1} inputMode="numeric" value={b.unit_count}
              onChange={(e) => setField('unit_count', Math.max(0, parseInt(e.target.value || '0', 10)))} />
          </label>
          <MasterInput label="Nhà vận tải" value={b.supplier_name} list={master.supplier}
            onChange={(v) => setField('supplier_name', v)}
            save={wantSave('supplier', b.supplier_name)} onSaveChange={toggleSave('supplier', b.supplier_name)} />
        </div>
      </fieldset>

      <fieldset className="panel" disabled={disabled}>
        <legend>Ghi chú</legend>
        <div className="grid">
          <label className="span-all"><span>Yêu cầu đặc biệt (gửi nhà vận tải/khách hàng)</span>
            <textarea rows={2} value={b.special_instructions} onChange={(e) => setField('special_instructions', e.target.value)} />
          </label>
          <label className="span-all"><span>Ghi chú nội bộ (chỉ nội bộ xem)</span>
            <textarea rows={2} value={b.internal_notes} onChange={(e) => setField('internal_notes', e.target.value)} />
          </label>
        </div>
      </fieldset>

      <fieldset className="panel" disabled={disabled}>
        <legend>Xe / Container ({units.length})</legend>
        {units.length === 0 && <p className="muted small">Chưa có xe/container. Có thể thêm sau khi điều xe.</p>}
        {units.map((u, i) => (
          <div key={u.id ?? `new-${i}`} className="unit">
            <div className="row-between">
              <strong>#{i + 1}{u.container_no && ` · ${u.container_no}`}{u.truck_plate && ` · ${u.truck_plate}`}</strong>
              <button type="button" className="icon-btn danger" onClick={() => removeUnit(i)} aria-label="Xoá">
                <Icon name="trash" />
              </button>
            </div>
            <div className="grid">
              <MasterInput label="Loại xe/container" value={u.vehicle_type} list={master.vehicle_type}
                onChange={(v) => setUnit(i, { vehicle_type: v })}
                save={wantSave('vehicle_type', u.vehicle_type)} onSaveChange={toggleSave('vehicle_type', u.vehicle_type)} />
              <label><span>Trạng thái</span>
                <select value={u.status} onChange={(e) => setUnit(i, { status: e.target.value as BookingStatus })}>
                  {STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
                </select>
              </label>
              <label><span>Tài xế</span><input value={u.driver_name} onChange={(e) => setUnit(i, { driver_name: e.target.value })} /></label>
              <label><span>SĐT tài xế</span><input type="tel" inputMode="tel" value={u.driver_phone} onChange={(e) => setUnit(i, { driver_phone: e.target.value })} /></label>
              <label><span>Biển số xe</span><input value={u.truck_plate} onChange={(e) => setUnit(i, { truck_plate: e.target.value })} /></label>
              <label><span>Biển số rơ moóc</span><input value={u.trailer_plate} onChange={(e) => setUnit(i, { trailer_plate: e.target.value })} /></label>
              <label><span>Số container</span><input value={u.container_no} onChange={(e) => setUnit(i, { container_no: e.target.value })} /></label>
              <label><span>Số seal</span><input value={u.seal_no} onChange={(e) => setUnit(i, { seal_no: e.target.value })} /></label>
              <label><span>Giờ lấy hàng</span>
                <input type="datetime-local" value={toLocalInput(u.pickup_at)} onChange={(e) => setUnit(i, { pickup_at: fromLocalInput(e.target.value) })} />
              </label>
              <label><span>Giờ giao hàng</span>
                <input type="datetime-local" value={toLocalInput(u.delivery_at)} onChange={(e) => setUnit(i, { delivery_at: fromLocalInput(e.target.value) })} />
              </label>
              <label className="span-all"><span>Ghi chú</span><input value={u.notes} onChange={(e) => setUnit(i, { notes: e.target.value })} /></label>
            </div>
          </div>
        ))}
        <button type="button" className="block" onClick={addUnit}><Icon name="plus" /> Thêm xe/container</button>
      </fieldset>

      {error && <p className="error panel">{error}</p>}

      <div className="sticky-actions">
        <span className={dirty ? 'warn-text small' : 'muted small'}>
          {saving ? 'Đang lưu lên máy chủ…' : dirty ? '● Có thay đổi chưa lưu' : ''}
        </span>
        <button className="primary big" disabled={saving || !online}>
          {saving ? 'Đang lưu…' : isNew ? 'Tạo booking' : 'Lưu thay đổi'}
        </button>
      </div>

      {blocker.state === 'blocked' && (
        <div className="modal-back">
          <div className="modal panel">
            <p><strong>Có thay đổi chưa lưu.</strong> Nếu rời trang, các thay đổi này sẽ bị mất.</p>
            <div className="btn-row">
              <button type="button" onClick={() => blocker.reset()}>Ở lại</button>
              <button type="button" className="danger" onClick={() => blocker.proceed()}>Rời trang</button>
            </div>
          </div>
        </div>
      )}
    </form>
  )
}
