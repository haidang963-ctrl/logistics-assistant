// U3 (trang tổng duyệt, New Booking bản 4 Dang duyệt 20/12): form ngắn cho booking MỚI.
// Khách, Tuyến, Khu vực đóng hàng, Số lượng + Loại cont, mỗi cont một dòng Số cont | Tài xế (chọn từ danh sách,
// hiện SĐT + biển số; tài xế mới hỏi SĐT), ngày đóng / giao chung, "Ngày riêng" cho từng cont.
// Lưu bằng saveBooking như form đầy đủ (không đổi database); Brotex: tài xế đã chọn thành lần điều xe đóng hàng.
// "Thêm chi tiết" mở form đầy đủ (/bookings/new?full=1). Sửa booking vẫn dùng form đầy đủ.
import { useEffect, useId, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { DateTimeInput } from '../components/DateTimeInputs'
import { Dialog, EmptyState, ErrorBox, Field, Loading, PageHeader } from '../components/ui'
import { useToast } from '../components/toast'
import { useOrg } from '../lib/auth'
import { getBooking, saveBooking, type BookingDraft, type UnitDraft } from '../lib/bookings'
import { addTrip, loadBookingBrotex } from '../lib/brotex'
import { STATUS_LABEL } from '../lib/labels'
import { blankDriver, findDriver, loadDrivers, saveDriver, type Driver } from '../lib/drivers'
import { inMaster, loadMaster, type MasterItem, type MasterKind } from '../lib/master'
import { errorText } from '../lib/supabase'
import { vnToday } from '../lib/time'

interface Row { base?: UnitDraft; container_no: string; driver_name: string; driver_phone: string; truck_plate: string; own: boolean; pack: string | null; del: string | null }
const blankRow = (): Row => ({ container_no: '', driver_name: '', driver_phone: '', truck_plate: '', own: false, pack: null, del: null })

function Pick({ label, value, onChange, list, required, placeholder }: { label: string; value: string; onChange: (v: string) => void; list: string[]; required?: boolean; placeholder?: string }) {
  const id = useId()
  return (
    <Field label={label} required={required}>
      <input list={id} value={value} onChange={(e) => onChange(e.target.value)} required={required} autoComplete="off" placeholder={placeholder} />
      <datalist id={id}>{list.map((n) => <option key={n} value={n} />)}</datalist>
    </Field>
  )
}

const str = (v: string | null | undefined) => v ?? ''

// Mục 13 trang tổng duyệt (Dang duyệt 20/12): Sửa booking dùng cùng form gọn; các ô khác giữ nguyên khi lưu,
// sửa ở "Thêm chi tiết" (form đầy đủ). Bớt xe / cont đã có: làm ở form đầy đủ.
export default function QuickBooking() {
  const { id } = useParams()
  const [base, setBase] = useState<BookingDraft | null>(null)
  const [code, setCode] = useState('')
  const [packTrips, setPackTrips] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(!!id)
  const org = useOrg()
  const nav = useNavigate()
  const toast = useToast()
  const driverList = useId()
  const [cust, setCust] = useState<MasterItem[]>([])
  const [loc, setLoc] = useState<MasterItem[]>([])
  const [vt, setVt] = useState<MasterItem[]>([])
  const [sup, setSup] = useState<MasterItem[]>([])
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [customer, setCustomer] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [area, setArea] = useState('')
  const [supplier, setSupplier] = useState('')
  const [vtype, setVtype] = useState('')
  const [rows, setRows] = useState<Row[]>([blankRow()])
  const [pack, setPack] = useState<string | null>(null)
  const [del, setDel] = useState<string | null>(null)
  const [newDriver, setNewDriver] = useState<{ i: number; name: string; phone: string; plate: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const k = (kind: MasterKind, set: (x: MasterItem[]) => void) => loadMaster(org.orgId, kind).then(set).catch(() => set([]))
    k('customer', setCust); k('location', setLoc); k('vehicle_type', setVt); k('supplier', setSup)
    loadDrivers(org.orgId).then(setDrivers).catch(() => setDrivers([]))
  }, [org.orgId])

  useEffect(() => {
    if (!id) return
    let live = true
    Promise.all([getBooking(id), loadBookingBrotex(id).catch(() => ({ containers: [], trips: [] }))]).then(([{ booking: x, units: us }, brx]) => {
      if (!live) return
      setCode(x.booking_code)
      setBase({
        id: x.id, version: x.version, booking_date: x.booking_date, transport_type: x.transport_type,
        customer_name: x.customer_name, pickup_location: str(x.pickup_location), delivery_location: str(x.delivery_location),
        transport_at: x.transport_at, vehicle_type: str(x.vehicle_type), unit_count: x.unit_count,
        supplier_name: str(x.supplier_name), status: x.status, special_instructions: str(x.special_instructions),
        internal_notes: str(x.internal_notes), cutoff_at: x.cutoff_at ?? null, empty_return_at: x.empty_return_at ?? null,
        order_expiry_at: x.order_expiry_at ?? null, packing_area: str(x.packing_area),
      })
      setCustomer(x.customer_name); setFrom(str(x.pickup_location)); setTo(str(x.delivery_location))
      setArea(str(x.packing_area)); setVtype(str(x.vehicle_type)); setSupplier(str(x.supplier_name))
      const common = { pack: x.transport_at, del: us.find((u) => u.delivery_at)?.delivery_at ?? null }
      setPack(common.pack); setDel(common.del)
      setPackTrips(new Set(brx.trips.filter((t) => t.purpose === 'pack' && t.state === 'active').map((t) => t.unit_id)))
      setRows(us.length ? us.map((u) => {
        const d: UnitDraft = {
          id: u.id, version: u.version, vehicle_type: str(u.vehicle_type), driver_name: str(u.driver_name), driver_phone: str(u.driver_phone),
          truck_plate: str(u.truck_plate), trailer_plate: str(u.trailer_plate), container_no: str(u.container_no), seal_no: str(u.seal_no),
          pickup_at: u.pickup_at, delivery_at: u.delivery_at, status: u.status, notes: str(u.notes), packing_area: str(u.packing_area),
          inspection: u.inspection ?? false,
        }
        const own = (u.pickup_at ?? null) !== (common.pack ?? null) || (u.delivery_at ?? null) !== (common.del ?? null)
        return { base: d, container_no: d.container_no, driver_name: d.driver_name, driver_phone: d.driver_phone, truck_plate: d.truck_plate,
          own, pack: u.pickup_at, del: u.delivery_at }
      }) : [blankRow()])
    }).catch((e) => live && setError(errorText(e))).finally(() => live && setLoading(false))
    return () => { live = false }
  }, [id])

  if (!org.canEdit) return <EmptyState icon="user" title="Bạn chỉ có quyền xem" />
  if (loading) return <Loading />
  const names = (l: MasterItem[]) => l.filter((i) => i.active).map((i) => i.name)
  const setRow = (i: number, p: Partial<Row>) => setRows((r) => r.map((x, n) => (n === i ? { ...x, ...p } : x)))
  const kept = rows.filter((r) => r.base?.id).length
  const setCount = (n: number) => {
    if (n < kept) return setError('Bớt xe / cont đã lưu: dùng "Thêm chi tiết" (form đầy đủ).')
    setRows((r) => (n > r.length ? [...r, ...Array.from({ length: n - r.length }, blankRow)] : r.slice(0, Math.max(1, n))))
  }

  function pickDriver(i: number, name: string) {
    const d = findDriver(drivers, name)
    setRow(i, d ? { driver_name: d.name, driver_phone: d.phone ?? '', truck_plate: d.truck_plate ?? '' } : { driver_name: name })
  }
  function checkNewDriver(i: number) {
    const r = rows[i]
    if (r.driver_name.trim() && !findDriver(drivers, r.driver_name) && !r.driver_phone)
      setNewDriver({ i, name: r.driver_name.trim(), phone: '', plate: r.truck_plate })
  }
  async function saveNewDriver() {
    if (!newDriver) return
    try {
      await saveDriver(org.orgId, { ...blankDriver(), name: newDriver.name, phone: newDriver.phone, truck_plate: newDriver.plate })
      setDrivers(await loadDrivers(org.orgId))
      toast(`Đã lưu tài xế ${newDriver.name}.`)
    } catch (e) { setError(errorText(e)) }
    setRow(newDriver.i, { driver_phone: newDriver.phone, truck_plate: newDriver.plate.toUpperCase() })
    setNewDriver(null)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!customer.trim()) return setError('Cần chọn khách.')
    setSaving(true); setError('')
    try {
      const b: BookingDraft = base ? {
        ...base, customer_name: customer.trim(), pickup_location: from.trim(), delivery_location: to.trim(), transport_at: pack,
        vehicle_type: vtype.trim(), unit_count: rows.length, packing_area: area.trim(), supplier_name: supplier.trim(),
      } : {
        booking_date: vnToday(), transport_type: 'Domestic', customer_name: customer.trim(), pickup_location: from.trim(),
        delivery_location: to.trim(), transport_at: pack, vehicle_type: vtype.trim(), unit_count: rows.length, supplier_name: supplier.trim(),
        status: 'New', special_instructions: '', internal_notes: '', cutoff_at: null, empty_return_at: null, order_expiry_at: null,
        packing_area: area.trim(),
      }
      const units: UnitDraft[] = rows.map((r) => ({
        ...(r.base ?? {}),
        vehicle_type: r.base?.vehicle_type || vtype.trim(), driver_name: r.driver_name.trim(), driver_phone: r.driver_phone.trim(),
        truck_plate: r.truck_plate.trim().toUpperCase(), container_no: r.container_no.trim().toUpperCase(),
        pickup_at: r.own ? r.pack : pack, delivery_at: r.own ? r.del : del, status: r.base?.status ?? 'New', notes: r.base?.notes ?? '',
        packing_area: r.base?.packing_area ?? '', inspection: r.base?.inspection ?? false,
        trailer_plate: r.base?.trailer_plate ?? '', seal_no: r.base?.seal_no ?? '',
      }))
      const fresh = [
        ...(customer.trim() && !inMaster(cust, customer) ? [{ kind: 'customer' as const, name: customer.trim() }] : []),
        ...[from, to].filter((n) => n.trim() && !inMaster(loc, n)).map((n) => ({ kind: 'location' as const, name: n.trim() })),
        ...(vtype.trim() && !inMaster(vt, vtype) ? [{ kind: 'vehicle_type' as const, name: vtype.trim() }] : []),
        ...(supplier.trim() && !inMaster(sup, supplier) ? [{ kind: 'supplier' as const, name: supplier.trim() }] : []),
      ]
      const saved = await saveBooking(org.orgId, b, units, fresh)
      // Brotex: tài xế đóng hàng là "lần điều xe" (unit_trips), như khi điều xe ở trang chi tiết
      const c = cust.find((x) => x.name.trim().toLowerCase() === customer.trim().toLowerCase()) as (MasterItem & { flow?: string }) | undefined
      if (c?.flow === 'brotex_cotton') {
        const { units: su } = await getBooking(saved.id)
        for (const [i, r] of rows.entries()) {
          const u = su.find((x) => x.seq === i + 1)
          const at = r.own ? r.pack : pack
          if (u && r.driver_name.trim() && at && !packTrips.has(u.id))
            await addTrip(u.id, { purpose: 'pack', trip_at: at, supplier_name: supplier.trim(), driver_name: r.driver_name, driver_phone: r.driver_phone, truck_plate: r.truck_plate, notes: '' })
        }
      }
      toast(base ? `Đã lưu ${saved.booking_code}.` : `Đã tạo booking ${saved.booking_code}.`)
      nav(`/bookings/${saved.id}`)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="qb" onSubmit={submit}>
      <PageHeader title={base ? `Sửa ${code}` : 'New Booking'} subtitle={base ? 'Các mục khác giữ nguyên; sửa thêm ở "Thêm chi tiết"' : 'Chỉ các mục chính, chi tiết thêm sau cũng được'}
        actions={<Link to={base ? `/bookings/${base.id}` : '/bookings'} className="btn btn-ghost only-desktop"><Icon name="back" size={16} /> Quay lại</Link>} />
      <ErrorBox>{error}</ErrorBox>
      <fieldset disabled={saving} className="qb-body">
        <Pick label="1. Tên khách" required value={customer} onChange={setCustomer} list={names(cust)} />
        <div className="qb-2">
          <Pick label="2. Từ (điểm lấy hàng)" value={from} onChange={setFrom} list={names(loc)} />
          <Pick label="Đến (điểm giao)" value={to} onChange={setTo} list={names(loc)} />
        </div>
        <div className="qb-2">
          <Field label="Khu vực đóng hàng"><input value={area} maxLength={100} onChange={(e) => setArea(e.target.value)} placeholder="VD: Kho B2" /></Field>
          <Pick label="Nhà vận tải" value={supplier} onChange={setSupplier} list={names(sup)} />
        </div>
        <div className="qb-2">
          <Field label="3. Số lượng container">
            <span className="qb-step">
              <button type="button" className="btn" aria-label="Bớt 1" onClick={() => setCount(rows.length - 1)}>−</button>
              <b aria-live="polite">{rows.length}</b>
              <button type="button" className="btn" aria-label="Thêm 1" onClick={() => setCount(rows.length + 1)}>+</button>
            </span>
          </Field>
          <Pick label="Loại cont" value={vtype} onChange={setVtype} list={names(vt)} placeholder="VD: 40HC" />
        </div>
        <p className="muted small" style={{ margin: 0 }}>Số cont, tài xế: điền được sau.</p>
        <datalist id={driverList}>{drivers.filter((d) => d.active).map((d) => <option key={d.id} value={d.name} />)}</datalist>
        {rows.map((r, i) => (
          <div key={i} className="qb-row" data-testid="qb-row">
            <b className="qb-n">{i + 1}</b>
            <input aria-label={`Số cont ${i + 1}`} placeholder="Số cont" value={r.container_no} onChange={(e) => setRow(i, { container_no: e.target.value })} />
            <span className="qb-drv">
              <input aria-label={`Tài xế cont ${i + 1}`} placeholder="Tài xế" list={driverList} value={r.driver_name}
                onChange={(e) => pickDriver(i, e.target.value)} onBlur={() => checkNewDriver(i)} />
              {(r.driver_phone || r.truck_plate) && <span className="qb-sub">{[r.driver_phone, r.truck_plate].filter(Boolean).join(' · ')}</span>}
            </span>
            <span className="qb-own">
              <span className="muted small">{r.base && <span className="st3 st3-cg" style={{ marginRight: 6 }}>{STATUS_LABEL[r.base.status]}</span>}{r.own ? 'Dùng ngày riêng' : 'Dùng ngày chung'}</span>
              <button type="button" className="link-btn" aria-expanded={r.own} onClick={() => setRow(i, { own: !r.own, pack: r.pack ?? pack, del: r.del ?? del })}>
                {r.own ? 'Dùng ngày chung' : 'Ngày riêng'}</button>
            </span>
            {r.own && (
              <span className="qb-dates">
                <DateTimeInput label={`Đóng hàng cont ${i + 1}`} value={r.pack} onChange={(v) => setRow(i, { pack: v })} />
                <DateTimeInput label={`Giao hàng cont ${i + 1}`} value={r.del} onChange={(v) => setRow(i, { del: v })} />
              </span>
            )}
          </div>
        ))}
        <div className="qb-2">
          <Field label="4. Ngày đóng hàng (chung)"><DateTimeInput label="Ngày đóng hàng" value={pack} onChange={setPack} /></Field>
          <Field label="5. Ngày giao hàng (chung)"><DateTimeInput label="Ngày giao hàng" value={del} onChange={setDel} /></Field>
        </div>
        <Link to={base ? `/bookings/${base.id}/edit?full=1` : '/bookings/new?full=1'} className="qb-more"><Icon name="plus" size={16} /> Thêm chi tiết (cut-off, ghi chú…): mở form đầy đủ</Link>
      </fieldset>
      <div className="qb-save"><button className="btn btn-primary btn-block btn-lg" disabled={saving}>{saving ? 'Đang lưu…' : base ? 'Lưu thay đổi' : 'Lưu booking'}</button></div>
      {newDriver && (
        <Dialog title={`Tài xế mới: ${newDriver.name}`} onClose={() => setNewDriver(null)}
          footer={<><button type="button" className="btn" onClick={() => setNewDriver(null)}>Bỏ qua</button>
            <button type="button" className="btn btn-primary" onClick={saveNewDriver}>Lưu tài xế</button></>}>
          <p style={{ marginTop: 0 }}>Chưa có trong danh sách tài xế. Nhập thêm để lưu luôn cho lần sau:</p>
          <Field label="SĐT"><input inputMode="tel" value={newDriver.phone} onChange={(e) => setNewDriver({ ...newDriver, phone: e.target.value })} /></Field>
          <Field label="Biển số (không bắt buộc)"><input value={newDriver.plate} onChange={(e) => setNewDriver({ ...newDriver, plate: e.target.value })} /></Field>
        </Dialog>
      )}
    </form>
  )
}
