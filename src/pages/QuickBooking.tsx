// U3 (trang tổng duyệt, New Booking bản 4 Dang duyệt 20/12): form ngắn cho booking MỚI.
// Khách, Tuyến, Khu vực đóng hàng, Số lượng + Loại cont, mỗi cont một dòng Số cont | Tài xế (chọn từ danh sách,
// hiện SĐT + biển số; tài xế mới hỏi SĐT), ngày đóng / giao chung, "Ngày riêng" cho từng cont.
// Lưu bằng saveBooking như form đầy đủ (không đổi database); Brotex: tài xế đóng hàng / kéo giao thành lần điều xe.
// "Thêm chi tiết" mở form đầy đủ (/bookings/new?full=1). Sửa booking vẫn dùng form đầy đủ.
import { useEffect, useId, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { DateTimeInput } from '../components/DateTimeInputs'
import { Dialog, EmptyState, ErrorBox, Field, Loading, PageHeader } from '../components/ui'
import { useToast } from '../components/toast'
import { useOrg } from '../lib/auth'
import { getBooking, saveBooking, type BookingDraft, type UnitDraft } from '../lib/bookings'
import { addTrip, loadBookingBrotex, replaceTrip, type UnitTrip } from '../lib/brotex'
import { STATUS_LABEL, TRANSPORT_LABEL, TRANSPORT_TYPES } from '../lib/labels'
import { blankDriver, findDriver, loadDrivers, saveDriver, type Driver } from '../lib/drivers'
import { inMaster, loadMaster, type MasterItem, type MasterKind } from '../lib/master'
import { errorText } from '../lib/supabase'
import { vnToday } from '../lib/time'
import type { TransportType } from '../lib/database.types'

// Brotex (Dang 21/12): mỗi cont 2 tài xế, đóng hàng (driver_*) và kéo giao (del_*); mỗi người là một "lần điều xe".
interface Drv { name: string; phone: string; plate: string }
interface Row { base?: UnitDraft; container_no: string; driver_name: string; driver_phone: string; truck_plate: string; vt: string; pack: string | null; del: string | null
  delDrv: Drv; packTrip?: UnitTrip; delTrip?: UnitTrip }
const noDrv = (): Drv => ({ name: '', phone: '', plate: '' })
const blankRow = (): Row => ({ container_no: '', driver_name: '', driver_phone: '', truck_plate: '', vt: '', pack: null, del: null, delDrv: noDrv() })
const tripDrv = (t?: UnitTrip): Drv => ({ name: t?.driver_name ?? '', phone: t?.driver_phone ?? '', plate: t?.truck_plate ?? '' })
// Loại xe có 20 / 40 / 45 là xe cont: cột "Số cont / xe" là số cont; còn lại (xe tải) là biển số xe
const isCont = (t: string) => /(20|40|45)/.test(t)
const sameDrv = (a: Drv, b: Drv) => a.name.trim() === b.name.trim() && a.phone.trim() === b.phone.trim() && a.plate.trim().toUpperCase() === b.plate.trim().toUpperCase()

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
  const [loading, setLoading] = useState(!!id)
  const org = useOrg()
  const nav = useNavigate()
  const toast = useToast()
  const driverList = useId()
  const vtList = useId()
  const [cust, setCust] = useState<MasterItem[]>([])
  const [loc, setLoc] = useState<MasterItem[]>([])
  const [vt, setVt] = useState<MasterItem[]>([])
  const [sup, setSup] = useState<MasterItem[]>([])
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [customer, setCustomer] = useState('')
  const [ttype, setTtype] = useState<TransportType>('Domestic')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [area, setArea] = useState('')
  const [supplier, setSupplier] = useState('')
  const [rows, setRows] = useState<Row[]>([blankRow()])
  const [newDriver, setNewDriver] = useState<{ i: number; del: boolean; name: string; phone: string; plate: string } | null>(null)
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
      setCustomer(x.customer_name); setTtype(x.transport_type); setFrom(str(x.pickup_location)); setTo(str(x.delivery_location))
      setArea(str(x.packing_area)); setSupplier(str(x.supplier_name))
      const active = (unit: string, p: 'pack' | 'deliver') => brx.trips.filter((t) => t.unit_id === unit && t.purpose === p && t.state === 'active').at(-1)
      setRows(us.length ? us.map((u) => {
        const d: UnitDraft = {
          id: u.id, version: u.version, vehicle_type: str(u.vehicle_type), driver_name: str(u.driver_name), driver_phone: str(u.driver_phone),
          truck_plate: str(u.truck_plate), trailer_plate: str(u.trailer_plate), container_no: str(u.container_no), seal_no: str(u.seal_no),
          pickup_at: u.pickup_at, delivery_at: u.delivery_at, status: u.status, notes: str(u.notes), packing_area: str(u.packing_area),
          inspection: u.inspection ?? false,
        }
        const vt = d.vehicle_type || str(x.vehicle_type)
        const packTrip = active(u.id, 'pack'), delTrip = active(u.id, 'deliver')
        return { base: d, container_no: d.container_no || (isCont(vt) ? '' : d.truck_plate), driver_name: d.driver_name, driver_phone: d.driver_phone, truck_plate: d.truck_plate,
          vt, pack: u.pickup_at ?? x.transport_at, del: u.delivery_at, delDrv: tripDrv(delTrip), packTrip, delTrip }
      }) : [blankRow()])
    }).catch((e) => live && setError(errorText(e))).finally(() => live && setLoading(false))
    return () => { live = false }
  }, [id])

  if (!org.canEdit) return <EmptyState icon="user" title="Bạn chỉ có quyền xem" />
  if (loading) return <Loading />
  const names = (l: MasterItem[]) => l.filter((i) => i.active).map((i) => i.name)
  const custRow = cust.find((x) => x.name.trim().toLowerCase() === customer.trim().toLowerCase()) as (MasterItem & { flow?: string }) | undefined
  const brxCustomer = custRow?.flow === 'brotex_cotton'
  const brx = brxCustomer && ttype === 'Domestic'
  // Nhập khẩu (Dang 21/12): Ngày pickup thay Ngày đóng
  const imp = ttype === 'Import'
  const packCol = imp ? 'Ngày pickup' : 'Ngày đóng'
  const setRow = (i: number, p: Partial<Row>) => setRows((r) => r.map((x, n) => (n === i ? { ...x, ...p } : x)))
  // Thêm xe: chép loại xe + ngày của dòng trên cho nhanh
  const addRow = () => setRows((rs) => { const l = rs[rs.length - 1]; return [...rs, { ...blankRow(), vt: l?.vt ?? '', pack: l?.pack ?? null, del: l?.del ?? null }] })
  const removeRow = (i: number) => {
    if (rows[i].base?.id) return setError('Bớt xe / cont đã lưu: dùng "Thêm chi tiết" (form đầy đủ).')
    setRows((rs) => (rs.length > 1 ? rs.filter((_, n) => n !== i) : rs))
  }

  function pickDriver(i: number, name: string) {
    const d = findDriver(drivers, name)
    const r = rows[i]
    setRow(i, d ? { driver_name: d.name, driver_phone: d.phone ?? '', truck_plate: d.truck_plate ?? '',
      ...(!isCont(r.vt) && !r.container_no.trim() && d.truck_plate ? { container_no: d.truck_plate } : {}) } : { driver_name: name })
  }
  function pickDelDriver(i: number, name: string) {
    const d = findDriver(drivers, name)
    setRow(i, { delDrv: d ? { name: d.name, phone: d.phone ?? '', plate: d.truck_plate ?? '' } : { ...rows[i].delDrv, name } })
  }
  function checkNewDriver(i: number, del = false) {
    const r = rows[i]
    const d = del ? r.delDrv : { name: r.driver_name, phone: r.driver_phone, plate: r.truck_plate }
    if (d.name.trim() && !findDriver(drivers, d.name) && !d.phone)
      setNewDriver({ i, del, name: d.name.trim(), phone: '', plate: d.plate })
  }
  async function saveNewDriver() {
    if (!newDriver) return
    try {
      await saveDriver(org.orgId, { ...blankDriver(), name: newDriver.name, phone: newDriver.phone, truck_plate: newDriver.plate })
      setDrivers(await loadDrivers(org.orgId))
      toast(`Đã lưu tài xế ${newDriver.name}.`)
    } catch (e) { setError(errorText(e)) }
    const nd = newDriver
    setRows((rs) => rs.map((x, n) => (n !== nd.i ? x : nd.del
      ? { ...x, delDrv: { ...x.delDrv, phone: nd.phone, plate: nd.plate.toUpperCase() } }
      : { ...x, driver_phone: nd.phone, truck_plate: nd.plate.toUpperCase() })))
    setNewDriver(null)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!customer.trim()) return setError('Cần chọn khách.')
    const vtype = rows[0]?.vt.trim() ?? ''
    const pack = rows.map((r) => r.pack).filter(Boolean).sort()[0] ?? null
    if (brx) {
      const miss = rows.findIndex((r) => r.delDrv.name.trim() && !r.del)
      if (miss >= 0) return setError(`Cont ${miss + 1}: có tài xế giao thì cần ngày giao hàng.`)
      const missPack = rows.findIndex((r) => r.driver_name.trim() && !r.pack)
      if (missPack >= 0) return setError(`Cont ${missPack + 1}: có tài xế đóng hàng thì cần ngày đóng hàng.`)
    }
    setSaving(true); setError('')
    try {
      const b: BookingDraft = base ? {
        ...base, transport_type: ttype, customer_name: customer.trim(), pickup_location: from.trim(), delivery_location: to.trim(), transport_at: pack,
        vehicle_type: vtype.trim(), unit_count: rows.length, packing_area: area.trim(), supplier_name: supplier.trim(),
      } : {
        booking_date: vnToday(), transport_type: ttype, customer_name: customer.trim(), pickup_location: from.trim(),
        delivery_location: to.trim(), transport_at: pack, vehicle_type: vtype.trim(), unit_count: rows.length, supplier_name: supplier.trim(),
        status: 'New', special_instructions: '', internal_notes: '', cutoff_at: null, empty_return_at: null, order_expiry_at: null,
        packing_area: area.trim(),
      }
      const units: UnitDraft[] = rows.map((r) => ({
        ...(r.base ?? {}),
        vehicle_type: r.vt.trim(), driver_name: r.driver_name.trim(), driver_phone: r.driver_phone.trim(),
        truck_plate: (isCont(r.vt) ? r.truck_plate : r.container_no || r.truck_plate).trim().toUpperCase(),
        container_no: isCont(r.vt) || brx ? r.container_no.trim().toUpperCase() : '',
        pickup_at: r.pack, delivery_at: r.del, status: r.base?.status ?? 'New', notes: r.base?.notes ?? '',
        packing_area: r.base?.packing_area ?? '', inspection: r.base?.inspection ?? false,
        trailer_plate: r.base?.trailer_plate ?? '', seal_no: r.base?.seal_no ?? '',
      }))
      const fresh = [
        ...(customer.trim() && !inMaster(cust, customer) ? [{ kind: 'customer' as const, name: customer.trim() }] : []),
        ...[from, to].filter((n) => n.trim() && !inMaster(loc, n)).map((n) => ({ kind: 'location' as const, name: n.trim() })),
        ...[...new Set(rows.map((r) => r.vt).map((n) => n.trim()).filter((n) => n && !inMaster(vt, n)))]
          .map((n) => ({ kind: 'vehicle_type' as const, name: n })),
        ...(supplier.trim() && !inMaster(sup, supplier) ? [{ kind: 'supplier' as const, name: supplier.trim() }] : []),
      ]
      const saved = await saveBooking(org.orgId, b, units, fresh)
      // Brotex: tài xế đóng hàng / kéo giao là "lần điều xe" (unit_trips), như khi điều xe ở trang chi tiết.
      // Chưa có lần điều xe -> thêm; đã có và đổi tài xế / SĐT / biển số -> "Đổi tài xế/xe" (dòng cũ thành Đã thay).
      if (brx) {
        const { units: su } = await getBooking(saved.id)
        const sync = async (unitId: string, purpose: 'pack' | 'deliver', d: Drv, at: string | null, old?: UnitTrip) => {
          if (!d.name.trim() || !at) return
          const draft = { purpose, trip_at: at, supplier_name: supplier.trim(), driver_name: d.name.trim(), driver_phone: d.phone.trim(), truck_plate: d.plate.trim().toUpperCase(), notes: '' }
          if (!old) await addTrip(unitId, draft)
          else if (!sameDrv(d, tripDrv(old))) await replaceTrip(old, { ...draft, trip_at: old.trip_at })
        }
        for (const [i, r] of rows.entries()) {
          const u = su.find((x) => x.seq === i + 1)
          if (!u) continue
          await sync(u.id, 'pack', { name: r.driver_name, phone: r.driver_phone, plate: r.truck_plate }, r.pack, r.packTrip)
          await sync(u.id, 'deliver', r.delDrv, r.del, r.delTrip)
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
        <div className="qb-2">
          <Pick label="1. Tên khách" required value={customer} onChange={setCustomer} list={names(cust)} />
          <Field label="2. Loại hình">
            <select value={ttype} onChange={(e) => setTtype(e.target.value as TransportType)}>
              {[...TRANSPORT_TYPES.slice().reverse(), ...(ttype === 'Other' ? ['Other' as const] : [])].map((t) => <option key={t} value={t}>{TRANSPORT_LABEL[t]}</option>)}
            </select>
          </Field>
        </div>
        {brxCustomer && ttype !== 'Domestic' && <p className="qb-warn" role="alert">Khách Brotex: chọn Nội địa thì mới có điều xe đóng hàng / kéo giao cho từng cont.</p>}
        <div className="qb-2">
          <Pick label="3. Từ (điểm lấy hàng)" value={from} onChange={setFrom} list={names(loc)} />
          <Pick label="4. Đến (điểm giao)" value={to} onChange={setTo} list={names(loc)} />
        </div>
        <div className="qb-2">
          <Field label="5. Khu vực đóng hàng"><input value={area} maxLength={100} onChange={(e) => setArea(e.target.value)} placeholder="VD: Kho B2" /></Field>
          <Pick label="6. Nhà vận tải" value={supplier} onChange={setSupplier} list={names(sup)} />
        </div>
        <section className="qbt" aria-label="7. Số lượng và loại xe">
          <div className="qbt-head">
            <span className="qbt-title">7. Số lượng & loại xe</span>
            <span className="qbt-sum">{rows.length} xe{(() => { const m = new Map<string, number>(); rows.forEach((r) => { const k = r.vt.trim(); if (k) m.set(k, (m.get(k) ?? 0) + 1) })
              return m.size ? ' · ' + [...m].map(([k, c]) => `${c} × ${k}`).join(' + ') : '' })()}</span>
          </div>
          <datalist id={vtList}>{names(vt).map((n) => <option key={n} value={n} />)}</datalist>
          <datalist id={driverList}>{drivers.filter((d) => d.active).map((d) => <option key={d.id} value={d.name} />)}</datalist>
          <div className={`qbt-grid${brx ? ' qbt-brx' : ''}`}>
            <div className="qbt-tr qbt-th only-desktop" aria-hidden="true">
              <span>#</span><span>Loại xe</span><span>{brx ? 'Số cont' : 'Số cont / xe'}</span><span>{brx ? 'Tài xế đóng' : 'Tài xế'}</span>
              {brx && <span>Tài xế giao</span>}<span>{packCol}</span><span>Ngày giao</span><span />
            </div>
            {rows.map((r, i) => {
              const cont = brx || isCont(r.vt)
              return (
              <div key={i} className="qbt-tr" data-testid="qb-row">
                <span className="qbt-n">{i + 1}{r.base && <span className="st3 st3-cg qbt-st">{STATUS_LABEL[r.base.status]}</span>}</span>
                <label className="qbt-c qbt-type"><span className="qbt-l">Loại xe</span>
                  <input aria-label={`Loại xe ${i + 1}`} list={vtList} value={r.vt} placeholder="40HC" onChange={(e) => setRow(i, { vt: e.target.value })} /></label>
                <label className="qbt-c qbt-id"><span className="qbt-l">{cont ? 'Số cont' : 'Biển số xe'}</span>
                  <input aria-label={`Số cont ${i + 1}`} placeholder={cont ? 'Số cont' : 'Biển số'} value={r.container_no} onChange={(e) => setRow(i, { container_no: e.target.value })} /></label>
                <label className="qbt-c qbt-d1"><span className="qbt-l">{brx ? 'Tài xế đóng hàng' : 'Tài xế'}</span>
                  <input aria-label={brx ? `Tài xế đóng hàng cont ${i + 1}` : `Tài xế cont ${i + 1}`} placeholder="Tên tài xế" list={driverList} value={r.driver_name}
                    onChange={(e) => pickDriver(i, e.target.value)} onBlur={() => checkNewDriver(i)} />
                  {r.driver_phone && <span className="qb-sub">{r.driver_phone}</span>}</label>
                {brx && <label className="qbt-c qbt-d2"><span className="qbt-l">Tài xế kéo giao</span>
                  <input aria-label={`Tài xế kéo giao cont ${i + 1}`} placeholder="Tên tài xế" list={driverList} value={r.delDrv.name}
                    onChange={(e) => pickDelDriver(i, e.target.value)} onBlur={() => checkNewDriver(i, true)} />
                  {r.delDrv.phone && <span className="qb-sub">{r.delDrv.phone}</span>}</label>}
                <span className="qbt-c qbt-pk"><span className="qbt-l">{packCol}</span>
                  <DateTimeInput label={`${imp ? 'Pickup' : 'Đóng hàng'} cont ${i + 1}`} value={r.pack} onChange={(v) => setRow(i, { pack: v })} /></span>
                <span className="qbt-c qbt-dl"><span className="qbt-l">Ngày giao</span>
                  <DateTimeInput label={`Giao hàng cont ${i + 1}`} value={r.del} onChange={(v) => setRow(i, { del: v })} /></span>
                <button type="button" className="qbt-x" aria-label={`Bỏ xe ${i + 1}`} disabled={rows.length === 1 || !!r.base?.id}
                  title={r.base?.id ? 'Xe đã lưu: bớt ở form đầy đủ' : 'Bỏ dòng này'} onClick={() => removeRow(i)}><Icon name="close" size={16} /></button>
              </div>)
            })}
          </div>
          <button type="button" className="btn qbt-add" onClick={addRow}><Icon name="plus" size={16} /> Thêm xe</button>
        </section>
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
