import { useEffect, useState, type FormEvent } from 'react'
import DriverInput from './DriverInput'
import { useOrg } from '../lib/auth'
import { loadDrivers, type Driver } from '../lib/drivers'
import { DateTimeInput } from './DateTimeInputs'
import { Dialog, ErrorBox, Field } from './ui'
import { updateUnit, type BookingUnit } from '../lib/bookings'
import { useOnline } from '../lib/hooks'
import { STATUSES, STATUS_LABEL } from '../lib/labels'
import { errorText } from '../lib/supabase'

/** Quick update of ONE vehicle/container (dispatch and booking detail). Other units are never touched. */
export default function UnitQuickEdit({ unit, code, brotex = false, onClose, onSaved }: {
  unit: BookingUnit; code: string; onClose: () => void; onSaved: (changed: boolean) => void
  /** Brotex container: also shows "Khu vực đóng hàng" */
  brotex?: boolean
}) {
  const online = useOnline()
  const org = useOrg()
  const [drivers, setDrivers] = useState<Driver[]>([])
  useEffect(() => { loadDrivers(org.orgId).then(setDrivers).catch(() => {}) }, [org.orgId])
  const [f, setF] = useState({
    driver_name: unit.driver_name ?? '', driver_phone: unit.driver_phone ?? '', truck_plate: unit.truck_plate ?? '',
    trailer_plate: unit.trailer_plate ?? '', container_no: unit.container_no ?? '', seal_no: unit.seal_no ?? '',
    pickup_at: unit.pickup_at, delivery_at: unit.delivery_at, status: unit.status,
    packing_area: unit.packing_area ?? '', inspection: unit.inspection ?? false,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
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
      inspection: f.inspection, ...(brotex ? { packing_area: f.packing_area.trim() || null } : {}),
    }
    // Send only the fields the user changed: nothing is written (and no history entry appears) for an unchanged form.
    // Before migration 0006 inspection is absent: treat it as "not ticked" so it is only sent when ticked.
    const before: Partial<BookingUnit> = { ...unit, inspection: unit.inspection ?? false }
    const patch = Object.fromEntries(Object.entries(next).filter(([k, v]) => !sameValue(before[k as keyof BookingUnit], v)))
    try {
      if (Object.keys(patch).length) await updateUnit(unit, patch)
      onSaved(Object.keys(patch).length > 0)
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
            <Field label="Trạng thái xe" className="span-all" hint="Chỉ đổi xe/container này">
              <select value={f.status} onChange={set('status')}>
                {STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]}</option>)}
              </select>
            </Field>
            <DriverInput value={f.driver_name} drivers={drivers} onChange={(v) => setF((x) => ({ ...x, driver_name: v }))}
              onPick={(d) => setF((x) => ({ ...x, driver_phone: d.phone ?? x.driver_phone, truck_plate: d.truck_plate ?? x.truck_plate }))} />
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
            {brotex && (
              <Field label="Khu vực đóng hàng" className="span-all">
                <input maxLength={100} value={f.packing_area} onChange={set('packing_area')} placeholder="VD: Kho 3, cửa số 2" />
              </Field>
            )}
            <label className="check span-all">
              <input type="checkbox" checked={f.inspection} onChange={(e) => setF((x) => ({ ...x, inspection: e.target.checked }))} />
              <span>Kiểm hoá <span className="muted small">(chi tiết ghi ở Ghi chú / Remark)</span></span>
            </label>
          </div>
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
