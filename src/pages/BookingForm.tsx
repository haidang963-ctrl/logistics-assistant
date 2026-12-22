import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useBlocker, useNavigate, useParams } from 'react-router-dom'
import Icon from '../components/Icon'
import MasterInput from '../components/MasterInput'
import StatusBadge from '../components/StatusBadge'
import { ConfirmDialog, EmptyState, ErrorBox, Field, Loading, PageHeader, Section } from '../components/ui'
import { useOrg } from '../lib/auth'
import { DEADLINE_FIELDS, getBooking, saveBooking, type BookingDraft, type UnitDraft } from '../lib/bookings'
import type { BookingStatus, TransportType } from '../lib/database.types'
import { isPhoneWidth, useOnline, useUnsavedWarning } from '../lib/hooks'
import { STATUSES, STATUS_LABEL, TRANSPORT_LABEL, TRANSPORT_TYPES } from '../lib/labels'
import DriverInput from '../components/DriverInput'
import { loadDrivers, type Driver } from '../lib/drivers'
import { inMaster, loadAllMaster, type MasterKind, type MasterLists } from '../lib/master'
import { errorText } from '../lib/supabase'
import { fmtDateTime, vnToday } from '../lib/time'
import PriceHint from '../components/PriceHint'
import { DateInput, DateTimeInput, TimeInput, useVnDateTime } from '../components/DateTimeInputs'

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
    cutoff_at: null,
    empty_return_at: null,
    order_expiry_at: null,
    packing_area: '',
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
    packing_area: '',
    inspection: false,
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
  const [drivers, setDrivers] = useState<Driver[]>([])
  // Gói 2D: a NEW booking on a phone shows only the required fields; the rest is behind "Thêm chi tiết"
  const [more, setMore] = useState(() => !isNew || !isPhoneWidth())
  const [b, setB] = useState<BookingDraft>(emptyBooking)
  const [units, setUnits] = useState<UnitDraft[]>([])
  const [code, setCode] = useState('')
  // Xe đã có giai đoạn (nút Chờ đóng hàng … Đã giao hàng trên thẻ xe): trạng thái chạy theo giai đoạn, ở đây chỉ huỷ được
  const [staged, setStaged] = useState<Map<string, string>>(new Map())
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
    loadDrivers(org.orgId).then((d) => !cancelled && setDrivers(d)).catch(() => {})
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
            cutoff_at: x.cutoff_at ?? null, empty_return_at: x.empty_return_at ?? null, order_expiry_at: x.order_expiry_at ?? null,
            packing_area: s(x.packing_area),
          })
          setStaged(new Map(data.units.filter((u) => u.cont_stage).map((u) => [u.id, u.status])))
          setUnits(data.units.map((u) => ({
            id: u.id, version: u.version, vehicle_type: s(u.vehicle_type), driver_name: s(u.driver_name),
            driver_phone: s(u.driver_phone), truck_plate: s(u.truck_plate), trailer_plate: s(u.trailer_plate),
            container_no: s(u.container_no), seal_no: s(u.seal_no), pickup_at: u.pickup_at, delivery_at: u.delivery_at,
            status: u.status, notes: s(u.notes), packing_area: s(u.packing_area), inspection: u.inspection ?? false,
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
  const [removing, setRemoving] = useState<number | null>(null)
  function removeUnit(i: number) {
    setDirty(true)
    setUnits((us) => us.filter((_, j) => j !== i))
    setRemoving(null)
  }

  // Transport date and time are edited separately (better on phones) but stored as one timestamp
  const transport = useVnDateTime(b.transport_at, (iso) => setField('transport_at', iso))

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
    if (!isNew && !dirty) {
      // Nothing changed: do not write anything (no version bump, no history entry)
      allowNav.current = true
      nav(`/bookings/${id}`, { replace: true })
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

  if (loading) return <Loading />
  if (!org.canEdit) return <EmptyState icon="user" title="Bạn chỉ có quyền xem" />

  const unitDesc = (u: UnitDraft) => [u.vehicle_type, u.container_no.toUpperCase(), u.truck_plate.toUpperCase(), u.driver_name].filter(Boolean).join(' · ')

  return (
    <form className="form-layout" onSubmit={submit} noValidate={false}>
      <PageHeader
        title={isNew ? 'Booking mới' : `Sửa booking ${code}`}
        subtitle={isNew ? 'Các mục có dấu * là bắt buộc' : 'Mọi thay đổi được ghi vào lịch sử khi lưu'}
        actions={<Link to={isNew ? '/bookings' : `/bookings/${id}`} className="btn btn-ghost only-desktop"><Icon name="back" size={16} /> Quay lại</Link>}
      />

      <fieldset disabled={saving}>
        <Section number={1} title="Thông tin chung" summary={[b.customer_name, TRANSPORT_LABEL[b.transport_type]].filter(Boolean).join(' · ')}>
          <div className="form-grid cols-3">
            {more && (
              <Field label="Mã booking">
                <input value={code || 'Tự động tạo khi lưu'} readOnly tabIndex={-1} />
              </Field>
            )}
            <Field label="Ngày booking" required>
              <DateInput value={b.booking_date} onChange={(v) => setField('booking_date', v)} required />
            </Field>
            <Field label="Loại vận chuyển" required>
              <select value={b.transport_type} onChange={(e) => setField('transport_type', e.target.value as TransportType)}>
                {[...TRANSPORT_TYPES, ...(b.transport_type === 'Other' ? ['Other' as const] : [])].map((t) => <option key={t} value={t}>{TRANSPORT_LABEL[t]}</option>)}
              </select>
            </Field>
            <MasterInput label="Khách hàng" required className="span-2" value={b.customer_name} list={master.customer}
              onChange={(v) => setField('customer_name', v)}
              save={wantSave('customer', b.customer_name)} onSaveChange={toggleSave('customer', b.customer_name)} />
            {more && (
              <Field label="Trạng thái booking" hint="Trạng thái chung, không tự đổi trạng thái từng xe">
                <select value={b.status} onChange={(e) => setField('status', e.target.value as BookingStatus)}>
                  {STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
                </select>
              </Field>
            )}
          </div>
        </Section>

        {!more && (
          <button type="button" className="btn btn-dashed btn-block more-details" onClick={() => setMore(true)}>
            <Icon name="plus" /> Thêm chi tiết <span className="muted small">(tuyến, xe, tài xế, mốc hạn, ghi chú)</span>
          </button>
        )}
        {more && <>

        <Section number={2} title="Tuyến vận chuyển"
          summary={[[b.pickup_location, b.delivery_location].filter(Boolean).join(' → '), fmtDateTime(b.transport_at)].filter(Boolean).join(' · ')}>
          <div className="form-grid cols-4">
            <MasterInput label="Điểm lấy hàng" value={b.pickup_location} list={master.location}
              onChange={(v) => setField('pickup_location', v)}
              save={wantSave('location', b.pickup_location)} onSaveChange={toggleSave('location', b.pickup_location)} />
            <Field label="Khu vực đóng hàng">
              <input maxLength={100} value={b.packing_area} placeholder="VD: Kho 3, cửa số 2"
                onChange={(e) => setField('packing_area', e.target.value)} />
            </Field>
            <MasterInput label="Điểm giao hàng" value={b.delivery_location} list={master.location} className="span-2"
              onChange={(v) => setField('delivery_location', v)}
              save={wantSave('location', b.delivery_location)} onSaveChange={toggleSave('location', b.delivery_location)} />
            <Field label="Ngày vận chuyển" className="span-2">
              <DateInput value={transport.date} onChange={transport.setDate} />
            </Field>
            <Field label="Giờ lấy hàng" className="span-2">
              <TimeInput value={transport.time} onChange={transport.setTime} />
            </Field>
          </div>
          <div className="deadline-block" data-testid="booking-deadlines">
            <div className="field-label">Mốc hạn <span className="muted small">(không bắt buộc · tự tạo nhắc việc, nhắc trước 1 ngày và 2 giờ)</span></div>
            <div className="form-grid cols-3">
              {DEADLINE_FIELDS.map((d) => (
                <Field key={d.key} label={d.label}>
                  <DateTimeInput label={d.label} value={b[d.key]} onChange={(v) => setField(d.key, v)} />
                </Field>
              ))}
            </div>
          </div>
        </Section>

        <Section number={3} title="Phương tiện và nhà vận tải"
          summary={[b.unit_count && b.vehicle_type ? `${b.unit_count} × ${b.vehicle_type}` : '', b.supplier_name].filter(Boolean).join(' · ')}>
          <div className="form-grid cols-3">
            <MasterInput label="Loại xe/container" value={b.vehicle_type} list={master.vehicle_type}
              onChange={(v) => setField('vehicle_type', v)}
              save={wantSave('vehicle_type', b.vehicle_type)} onSaveChange={toggleSave('vehicle_type', b.vehicle_type)} />
            <Field label="Số lượng">
              <input type="number" min={0} step={1} inputMode="numeric" value={b.unit_count}
                onChange={(e) => setField('unit_count', Math.max(0, parseInt(e.target.value || '0', 10)))} />
            </Field>
            <MasterInput label="Nhà vận tải" value={b.supplier_name} list={master.supplier}
              onChange={(v) => setField('supplier_name', v)}
              save={wantSave('supplier', b.supplier_name)} onSaveChange={toggleSave('supplier', b.supplier_name)} />
          </div>
          <PriceHint customer={b.customer_name} from={b.pickup_location} to={b.delivery_location} type={b.vehicle_type}
            onPickRoute={(r) => { setField('pickup_location', r.from); setField('delivery_location', r.to); if (r.type) setField('vehicle_type', r.type) }} />
        </Section>

        <Section number={4} title={`Xe / Container (${units.length})`}
          summary={units.length ? units.map(unitDesc).filter(Boolean).join(' | ') : 'Chưa có'}>
          {units.length === 0 && <p className="muted small" style={{ marginTop: 0 }}>Chưa có xe/container. Có thể thêm ngay hoặc sau khi điều xe.</p>}
          {units.map((u, i) => (
            <details key={u.id ?? `new-${i}`} className="unit-edit" open={!u.id || units.length <= 2}>
              <summary>
                <span className="unit-title">Xe/Cont #{i + 1}</span>
                <span className="unit-sub">{unitDesc(u)}</span>
                <StatusBadge status={u.status} />
                <button type="button" className="btn-icon danger" aria-label={`Xoá xe/container #${i + 1}`}
                  onClick={(e) => { e.preventDefault(); setRemoving(i) }}>
                  <Icon name="trash" size={17} />
                </button>
              </summary>
              <div className="unit-body form-grid cols-4">
                <MasterInput label="Loại xe/container" value={u.vehicle_type} list={master.vehicle_type}
                  onChange={(v) => setUnit(i, { vehicle_type: v })}
                  save={wantSave('vehicle_type', u.vehicle_type)} onSaveChange={toggleSave('vehicle_type', u.vehicle_type)} />
                <Field label="Số container">
                  <input value={u.container_no} autoCapitalize="characters" autoCorrect="off" spellCheck={false}
                    onChange={(e) => setUnit(i, { container_no: e.target.value })} />
                </Field>
                <Field label="Số seal">
                  <input value={u.seal_no} autoCapitalize="characters" autoCorrect="off" spellCheck={false}
                    onChange={(e) => setUnit(i, { seal_no: e.target.value })} />
                </Field>
                <Field label="Trạng thái xe" hint={u.id && staged.has(u.id) ? 'Theo giai đoạn trên thẻ xe; ở đây chỉ huỷ được' : undefined}>
                  <select value={u.status} onChange={(e) => setUnit(i, { status: e.target.value as BookingStatus })}>
                    {(u.id && staged.has(u.id) ? [...new Set([staged.get(u.id) as BookingStatus, u.status, 'Cancelled' as BookingStatus])] : STATUSES)
                      .map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
                  </select>
                </Field>
                <DriverInput value={u.driver_name} drivers={drivers} onChange={(v) => setUnit(i, { driver_name: v })}
                  onPick={(d) => setUnit(i, { driver_phone: d.phone ?? u.driver_phone, truck_plate: d.truck_plate ?? u.truck_plate })} />
                <Field label="SĐT tài xế">
                  <input type="tel" inputMode="tel" autoComplete="off" value={u.driver_phone} onChange={(e) => setUnit(i, { driver_phone: e.target.value })} />
                </Field>
                <Field label="Biển số xe">
                  <input value={u.truck_plate} autoCapitalize="characters" autoCorrect="off" spellCheck={false}
                    onChange={(e) => setUnit(i, { truck_plate: e.target.value })} />
                </Field>
                <Field label="Biển số rơ moóc">
                  <input value={u.trailer_plate} autoCapitalize="characters" autoCorrect="off" spellCheck={false}
                    onChange={(e) => setUnit(i, { trailer_plate: e.target.value })} />
                </Field>
                <Field label="Giờ lấy hàng" className="span-2">
                  <DateTimeInput label="Giờ lấy hàng" value={u.pickup_at} onChange={(v) => setUnit(i, { pickup_at: v })} />
                </Field>
                <Field label="Giờ giao hàng" className="span-2">
                  <DateTimeInput label="Giờ giao hàng" value={u.delivery_at} onChange={(v) => setUnit(i, { delivery_at: v })} />
                </Field>
                <label className="check span-all">
                  <input type="checkbox" checked={u.inspection} onChange={(e) => setUnit(i, { inspection: e.target.checked })} />
                  <span>Kiểm hoá</span>
                </label>
                <Field label="Ghi chú" className="span-all">
                  <input value={u.notes} onChange={(e) => setUnit(i, { notes: e.target.value })} />
                </Field>
              </div>
            </details>
          ))}
          <button type="button" className="btn btn-dashed btn-block" onClick={addUnit}><Icon name="plus" /> Thêm xe / container</button>
        </Section>

        <Section number={5} title="Ghi chú" defaultOpen={!isPhoneWidth()}
          summary={b.special_instructions || b.internal_notes ? 'Có ghi chú' : 'Không có'}>
          <div className="form-grid">
            <Field label="Ghi chú" hint="Ghi chung cho cả lô; riêng xe nào thì ghi rõ. Có trong Excel booking">
              <textarea rows={3} value={b.special_instructions} onChange={(e) => setField('special_instructions', e.target.value)} />
            </Field>
            <Field label="Ghi chú nội bộ" hint="Chỉ nội bộ xem, không xuất cho khách hàng">
              <textarea rows={3} value={b.internal_notes} onChange={(e) => setField('internal_notes', e.target.value)} />
            </Field>
          </div>
        </Section>
        </>}
      </fieldset>

      <ErrorBox>{error}</ErrorBox>

      <div className="save-bar">
        <span className={`save-state ${dirty ? 'dirty' : ''}`}>
          {saving ? 'Đang lưu lên máy chủ…' : !online ? 'Mất mạng, chưa thể lưu' : dirty ? '● Chưa lưu' : 'Không có thay đổi'}
        </span>
        <button className="btn btn-primary btn-lg" disabled={saving || !online}>
          {saving ? 'Đang lưu…' : isNew ? 'Tạo booking' : 'Lưu thay đổi'}
        </button>
      </div>

      {removing !== null && (
        <ConfirmDialog title="Xoá xe/container?" danger confirmLabel="Xoá" onCancel={() => setRemoving(null)} onConfirm={() => removeUnit(removing)}>
          Xoá xe/container #{removing + 1}{units[removing]?.container_no && ` (${units[removing].container_no.toUpperCase()})`} khỏi booking.
          Thay đổi chỉ có hiệu lực khi bạn bấm lưu và sẽ được ghi vào lịch sử.
        </ConfirmDialog>
      )}
      {blocker.state === 'blocked' && (
        <ConfirmDialog title="Rời trang khi chưa lưu?" danger confirmLabel="Rời trang" cancelLabel="Ở lại"
          onCancel={() => blocker.reset()} onConfirm={() => blocker.proceed()}>
          Bạn có thay đổi chưa lưu. Nếu rời trang, các thay đổi này sẽ bị mất.
        </ConfirmDialog>
      )}
    </form>
  )
}
