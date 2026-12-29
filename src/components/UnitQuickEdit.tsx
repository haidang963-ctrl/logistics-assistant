import { useEffect, useState, type FormEvent } from 'react'
import DriverInput from './DriverInput'
import { useOrg } from '../lib/auth'
import { loadDrivers, type Driver } from '../lib/drivers'
import { useUsedNames, withUsedDrivers } from '../lib/usedNames'
import { DateTimeInput } from './DateTimeInputs'
import { Dialog, ErrorBox, Field } from './ui'
import { updateUnit, type Booking, type BookingUnit } from '../lib/bookings'
import { PURPOSE_LABEL, type UnitTrip } from '../lib/brotex'
import { cheapestBuy, findQuotedPrice, setUnitBuyPrice, type UnitBuyPrice } from '../lib/pricing'
import { fmtMoney, moneyDigits } from '../lib/rates'
import { useOnline } from '../lib/hooks'
import { STATUSES, STATUS_LABEL } from '../lib/labels'
import { errorText, supabase } from '../lib/supabase'

/** Quick update of ONE vehicle/container (dispatch and booking detail). Other units are never touched. */
/** Phase 3C: prices are shown only when the booking screen passes `pricing` (and migration 0013 is run). */
export interface UnitPricing { booking: Booking; trips: UnitTrip[]; buy: UnitBuyPrice[]; canSeeBuy: boolean }
type BuyLine = { key: string; trip: UnitTrip | null; label: string; value: string }

export default function UnitQuickEdit({ unit, code, onClose, onSaved, pricing }: {
  unit: BookingUnit; code: string; onClose: () => void; onSaved: (changed: boolean) => void; pricing?: UnitPricing
}) {
  const online = useOnline()
  const org = useOrg()
  const [drivers, setDrivers] = useState<Driver[]>([])
  const used = useUsedNames()
  useEffect(() => { loadDrivers(org.orgId).then(setDrivers).catch(() => {}) }, [org.orgId])
  // Cont Brotex đã có lần điều xe đang thực hiện: tài xế / SĐT / biển số theo lần điều xe (đổi bằng "Đổi tài xế/xe"),
  // sửa ở đây sẽ làm lệch với lần điều xe nên khoá lại.
  const [tripLocked, setTripLocked] = useState(false)
  useEffect(() => {
    let live = true
    supabase.from('unit_trips').select('id').eq('unit_id', unit.id).eq('state', 'active').limit(1)
      .then(({ data, error }) => { if (live && !error) setTripLocked((data?.length ?? 0) > 0) })
    return () => { live = false }
  }, [unit.id])
  const [f, setF] = useState({
    driver_name: unit.driver_name ?? '', driver_phone: unit.driver_phone ?? '', truck_plate: unit.truck_plate ?? '',
    trailer_plate: unit.trailer_plate ?? '', container_no: unit.container_no ?? '', seal_no: unit.seal_no ?? '',
    pickup_at: unit.pickup_at, delivery_at: unit.delivery_at, status: unit.status,
    packing_area: unit.packing_area ?? '', inspection: unit.inspection ?? false,
  })
  const [sell, setSell] = useState(unit.sell_price == null ? '' : String(Number(unit.sell_price)))
  const startBuy = (): BuyLine[] => {
    if (!pricing?.canSeeBuy) return []
    const val = (trip: string | null) => {
      const r = pricing.buy.find((x) => x.unit_id === unit.id && (x.trip_id ?? null) === trip)
      return r?.buy_price == null ? '' : String(Number(r.buy_price))
    }
    const active = pricing.trips.filter((t) => t.unit_id === unit.id && t.state === 'active')
      .sort((a, z) => (a.purpose === z.purpose ? z.trip_no - a.trip_no : a.purpose === 'pack' ? -1 : 1))
      .filter((t, i, all) => all.findIndex((x) => x.purpose === t.purpose) === i)
    if (!active.length) return [{ key: 'unit', trip: null, label: 'Giá mua (VND)', value: val(null) }]
    return active.map((t) => ({ key: t.id, trip: t, label: `Giá mua – ${PURPOSE_LABEL[t.purpose]}${t.supplier_name ? ` (${t.supplier_name})` : ''}`, value: val(t.id) }))
  }
  const [buyStart] = useState(startBuy)
  const [buy, setBuy] = useState(buyStart)
  const [hint, setHint] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const route = pricing ? { from: pricing.booking.pickup_location ?? '', to: pricing.booking.delivery_location ?? '',
    type: unit.vehicle_type || pricing.booking.vehicle_type || '' } : null
  async function fromQuote() {
    if (!pricing || !route) return
    setHint('')
    const q = await findQuotedPrice(org.orgId, pricing.booking.customer_name, route.from, route.to, route.type).catch(() => null)
    if (!q) return setHint('Chưa có phiếu báo giá còn hiệu lực cho khách + tuyến này.')
    setSell(String(q.price))
    setHint(`Theo ${q.quote_code}${q.accepted ? ' (khách đã đồng ý)' : ''}.`)
  }
  async function cheapest(i: number) {
    if (!route) return
    setHint('')
    const r = await cheapestBuy(org.orgId, route.from, route.to, route.type)
    if (!r) return setHint('Chưa có giá NVT còn hiệu lực cho tuyến này.')
    setBuy((b) => b.map((x, k) => (k === i ? { ...x, value: String(Number(r.base_price)) } : x)))
    setHint(`Giá NVT rẻ nhất: ${r.supplier_name}.`)
  }
  const buyTotal = buy.reduce((n, b) => n + (b.value ? Number(b.value) : 0), 0)
  const margin = sell && buy.some((b) => b.value) ? Number(sell) - buyTotal : null
  const set = (k: Exclude<keyof typeof f, 'inspection'>) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  const caps = { autoCapitalize: 'characters', autoCorrect: 'off', spellCheck: false } as const

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const up = (v: string) => v.trim().toUpperCase() || null
    const next: Partial<BookingUnit> = {
      driver_name: f.driver_name.trim() || null, driver_phone: f.driver_phone.trim() || null,
      truck_plate: up(f.truck_plate), trailer_plate: up(f.trailer_plate), container_no: up(f.container_no),
      seal_no: up(f.seal_no), pickup_at: f.pickup_at, delivery_at: f.delivery_at, status: f.status,
      inspection: f.inspection, packing_area: f.packing_area.trim() || null,
      ...(pricing ? { sell_price: sell ? Number(sell) : null } : {}),
    }
    // Send only the fields the user changed: nothing is written (and no history entry appears) for an unchanged form.
    // Before migration 0006 inspection is absent: treat it as "not ticked" so it is only sent when ticked.
    const before: Partial<BookingUnit> = { ...unit, inspection: unit.inspection ?? false }
    if (tripLocked) { delete next.driver_name; delete next.driver_phone; delete next.truck_plate }
    const patch = Object.fromEntries(Object.entries(next).filter(([k, v]) => !sameValue(before[k as keyof BookingUnit], v)))
    const buyChanged = buy.filter((b, i) => b.value !== buyStart[i]?.value)
    try {
      if (Object.keys(patch).length) await updateUnit(unit, patch)
      for (const b of buyChanged) await setUnitBuyPrice(unit.id, b.trip?.id ?? null, b.value ? Number(b.value) : null)
      onSaved(Object.keys(patch).length > 0 || buyChanged.length > 0)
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
            <Field label="Trạng thái xe" className="span-all" hint={unit.cont_stage ? 'Theo giai đoạn trên thẻ xe (Chờ đóng hàng … Đã giao hàng); ở đây chỉ huỷ được' : 'Chỉ đổi xe/container này'}>
              <select value={f.status} onChange={set('status')}>
                {(unit.cont_stage ? [...new Set([unit.status, 'Cancelled' as const])] : STATUSES)
                  .map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
              </select>
            </Field>
            {tripLocked ? (
              <Field label="Tài xế · SĐT · Biển số" className="span-all" hint='Theo lần điều xe đang thực hiện. Muốn đổi, dùng "Đổi tài xế/xe" ở mục điều xe.'>
                <input value={[f.driver_name, f.driver_phone, f.truck_plate].filter(Boolean).join(' · ') || '—'} readOnly disabled data-testid="trip-locked-driver" />
              </Field>
            ) : <>
              <DriverInput value={f.driver_name} drivers={withUsedDrivers(drivers, used)} onChange={(v) => setF((x) => ({ ...x, driver_name: v }))}
                onPick={(d) => setF((x) => ({ ...x, driver_phone: d.phone ?? x.driver_phone, truck_plate: d.truck_plate ?? x.truck_plate }))} />
              <Field label="SĐT tài xế"><input type="tel" inputMode="tel" value={f.driver_phone} onChange={set('driver_phone')} /></Field>
              <Field label="Biển số xe"><input {...caps} value={f.truck_plate} onChange={set('truck_plate')} /></Field>
            </>}
            <Field label="Biển số rơ moóc"><input {...caps} value={f.trailer_plate} onChange={set('trailer_plate')} /></Field>
            <Field label="Số container"><input {...caps} value={f.container_no} onChange={set('container_no')} /></Field>
            <Field label="Số seal"><input {...caps} value={f.seal_no} onChange={set('seal_no')} /></Field>
            <Field label="Giờ lấy hàng">
              <DateTimeInput label="Giờ lấy hàng" value={f.pickup_at} onChange={(v) => setF((x) => ({ ...x, pickup_at: v }))} />
            </Field>
            <Field label="Giờ giao hàng">
              <DateTimeInput label="Giờ giao hàng" value={f.delivery_at} onChange={(v) => setF((x) => ({ ...x, delivery_at: v }))} />
            </Field>
            <Field label="Khu vực đóng hàng" className="span-all" hint="Chỉ khi cont này khác khu vực của shipment">
              <input maxLength={100} value={f.packing_area} onChange={set('packing_area')} placeholder="VD: Kho 3, cửa số 2" />
            </Field>
            <label className="check span-all">
              <input type="checkbox" checked={f.inspection} onChange={(e) => setF((x) => ({ ...x, inspection: e.target.checked }))} />
              <span>Kiểm hoá <span className="muted small">(chi tiết ghi ở Ghi chú / Remark)</span></span>
            </label>
          </div>
          {pricing && (
            <div className="price-block" data-testid="unit-prices">
              <div className="field-label">Giá <span className="muted small">(không bắt buộc · VND, chưa VAT)</span></div>
              <div className="form-grid">
                <Field label="Giá bán cho khách" hint={<button type="button" className="link-btn" onClick={fromQuote}>Lấy theo báo giá</button>}>
                  <input aria-label="Giá bán" inputMode="decimal" value={fmtMoney(sell)} placeholder="—" onChange={(e) => setSell(moneyDigits(e.target.value))} />
                </Field>
                {buy.map((b, i) => (
                  <Field key={b.key} label={b.label} hint={<button type="button" className="link-btn" onClick={() => cheapest(i)}>Giá NVT rẻ nhất</button>}>
                    <input aria-label={b.trip ? `Giá mua ${PURPOSE_LABEL[b.trip.purpose]}` : 'Giá mua'} inputMode="decimal" value={fmtMoney(b.value)} placeholder="—"
                      onChange={(e) => setBuy((all) => all.map((x, k) => (k === i ? { ...x, value: moneyDigits(e.target.value) } : x)))} />
                  </Field>
                ))}
              </div>
              {hint && <p className="muted small" style={{ margin: '4px 0 0' }}>{hint}</p>}
              {margin !== null && <p className="small" style={{ margin: '4px 0 0' }} data-testid="unit-margin">Lãi dự kiến: <strong style={{ color: margin >= 0 ? 'var(--success)' : 'var(--danger)' }}>{fmtMoney(margin)}</strong>
                <span className="muted"> (nội bộ)</span></p>}
            </div>
          )}
        </fieldset>
        {error && <div style={{ marginTop: 12 }}><ErrorBox>{error}</ErrorBox></div>}
      </form>
    </Dialog>
  )
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a == null || b == null) return a == b
  if (typeof a === 'string' && typeof b === 'string' && /^\d{4}-\d\d-\d\dT/.test(a) && /^\d{4}-\d\d-\d\dT/.test(b))
    return Date.parse(a) === Date.parse(b)
  return a === b
}
