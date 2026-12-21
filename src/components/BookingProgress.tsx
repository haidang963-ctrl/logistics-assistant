// U2 (trang tổng duyệt bản 3, Dang chốt 20/12): tóm tắt từng cont + "Xem chi tiết tiến độ" (ẩn sẵn) với hàng vòng
// ngang cho từng cont, thanh ngày đóng / hôm nay / ngày giao, bấm vòng mở bảng nhỏ dẫn tới form đang có.
// Chỉ đọc dữ liệu sẵn có; mọi thay đổi vẫn làm ở trang chi tiết / sửa booking như trước.
import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from './Icon'
import { Dialog } from './ui'
import { STAGE_LABEL, addTrip, loadBrotexForBookings, replaceTrip, setStage } from '../lib/brotex'
import { updateUnit, type BookingUnit } from '../lib/bookings'
import { blankDriver, findDriver, loadDrivers, saveDriver, type Driver } from '../lib/drivers'
import { useOrg } from '../lib/auth'
import type { ContStage } from '../lib/database.types'
import { errorText } from '../lib/supabase'
import { DateTimeInput } from './DateTimeInputs'
import { useToast } from './toast'
import { STEP_STAGE, unitTimeline, type Timeline, type TlCont, type TlTrip, type TlUnit } from '../lib/progress'
import { supabase } from '../lib/supabase'
import { fmtDate, fmtDateTime, vnToday } from '../lib/time'

export type ProgressMap = Map<string, Timeline[]>
/** Sent after a dispatch saved from a step sheet: lists reload their progress */
const RELOAD = 'la-progress-reload'

/** Loads vehicles / containers and Brotex trips of the listed bookings and builds one timeline per live vehicle. */
export interface ProgBooking { id: string; unit_count: number; transport_at: string | null }

export async function loadProgress(orgId: string, bookings: ProgBooking[]): Promise<ProgressMap> {
  const map: ProgressMap = new Map()
  const bookingIds = bookings.map((b) => b.id)
  if (!bookingIds.length) return map
  const units: (TlUnit & { booking_id: string })[] = []
  for (let i = 0; i < bookingIds.length; i += 100) {
    const { data, error } = await supabase.from('booking_units')
      .select('id, booking_id, version, seq, status, truck_plate, driver_name, driver_phone, container_no, pickup_at, delivery_at, inspection, cont_stage, packed_at, delivered_at')
      .eq('org_id', orgId).in('booking_id', bookingIds.slice(i, i + 100)).order('seq').limit(5000)
    if (error) throw error
    units.push(...((data ?? []) as unknown as (TlUnit & { booking_id: string })[]))
  }
  const brx = await loadBrotexForBookings(bookingIds).catch(() => ({ containers: [], trips: [] }))
  const conts = new Map<string, TlCont>(brx.containers.map((c) => [c.unit_id, c]))
  const trips = brx.trips as unknown as TlTrip[]
  const today = vnToday()
  for (const u of units) {
    if (u.status === 'Cancelled') continue
    const list = map.get(u.booking_id) ?? []
    list.push(unitTimeline(u, conts.get(u.id), trips, today))
    map.set(u.booking_id, list)
  }
  // Booking chưa có dòng xe / cont nào (vd 1 × Xe tải 2T chưa nhập xe): vẫn hiện "Xe 1/1 · Chưa điều xe"
  for (const b of bookings) {
    if (map.has(b.id) || units.some((u) => u.booking_id === b.id)) continue
    map.set(b.id, Array.from({ length: Math.max(1, b.unit_count || 1) }, (_, i) => unitTimeline({
      id: `${b.id}-v${i + 1}`, seq: i + 1, status: 'New', truck_plate: null, driver_name: null, driver_phone: null,
      container_no: null, pickup_at: b.transport_at, delivery_at: null,
    }, undefined, [], today)))
  }
  return map
}

export function useProgress(orgId: string, bookings: ProgBooking[]): ProgressMap {
  const [map, setMap] = useState<ProgressMap>(new Map())
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const on = () => setTick((n) => n + 1)
    window.addEventListener(RELOAD, on)
    return () => window.removeEventListener(RELOAD, on)
  }, [])
  const key = bookings.map((b) => `${b.id}|${b.unit_count}|${b.transport_at ?? ''}`).join(',')
  useEffect(() => {
    let live = true
    const list = key ? key.split(',').map((k) => { const [id, n, t] = k.split('|'); return { id, unit_count: Number(n), transport_at: t || null } }) : []
    loadProgress(orgId, list).then((m) => { if (live) setMap(m) }).catch(() => { if (live) setMap(new Map()) })
    return () => { live = false }
  }, [orgId, key, tick])
  return map
}

const TONE: Record<Timeline['tone'], string> = { late: 'pg-late', soon: 'pg-soon', ok: 'pg-ok', done: 'pg-done' }
const contName = (t: Timeline) => t.unit.container_no || (t.brotex ? 'chưa có số' : `Xe ${t.unit.seq}`)

/** One line per container: "Cont 1/4 · TSTU… · Neo chờ CO 1 ngày", then customs inspection */
export function ContLines({ list }: { list: Timeline[] | undefined }) {
  if (!list?.length) return null
  const insp = list.filter((t) => t.unit.inspection)
  return (
    <div className="pg-lines" data-testid="cont-lines">
      {list.map((t, i) => (
        <div key={t.unit.id} className="pg-line">
          <span>{t.brotex ? 'Cont' : 'Xe'} {i + 1}/{list.length} · <span className="muted">{contName(t)}</span></span>
          <b className={TONE[t.tone]}>{t.tone === 'late' ? t.label : t.text}</b>
        </div>
      ))}
      {insp.length > 0 && <div className="pg-insp">Kiểm hoá luồng đỏ · {insp.map((t) => `cont ${list.indexOf(t) + 1}`).join(', ')}</div>}
    </div>
  )
}

/** Hàng vòng tròn ngang. onPick(i) khi bấm một vòng. */
function Dots({ t, onPick, labels }: { t: Timeline; onPick?: (i: number) => void; labels?: boolean }) {
  return (
    <div className="pg-dots">
      {t.steps.map((s, i) => {
        const cls = i < t.step ? 'done' : i === t.step ? (t.tone === 'late' ? 'now late' : 'now') : ''
        return (
          <button key={s} type="button" className={`pg-dot ${cls}`} disabled={!onPick} onClick={() => onPick?.(i)}
            aria-label={`${s}${i < t.step ? ': xong' : i === t.step ? ': đang ở bước này' : ''}`}>
            <span className="pg-c" />{labels && <span className="pg-l">{s}</span>}
          </button>
        )
      })}
    </div>
  )
}

const dm = (iso: string | null) => (iso ? fmtDate(iso).slice(0, 5) : '—')

/** "Xem chi tiết tiến độ": tiến độ chung (cont chậm nhất) + từng cont có ngày */
export function ProgressDetail({ bookingId, list, canEdit }: { bookingId: string; list: Timeline[]; canEdit: boolean }) {
  const [pick, setPick] = useState<{ t: Timeline; i: number } | null>(null)
  if (!list.length) return <p className="muted small">Booking chưa có xe / cont.</p>
  const late = list.filter((t) => t.tone === 'late').length
  const unitWord = list[0].brotex ? 'cont' : 'xe'
  return (
    <div className="pg-detail" data-testid="progress-detail">
      <div className="pg-head"><b>Tiến độ từng {unitWord}</b>
        <span className={late ? 'pg-late' : 'muted small'}>{late ? `${late} ${unitWord} trễ` : 'bấm vòng tròn để xem / cập nhật giai đoạn'}</span></div>
      <div className="pg-labels" aria-hidden="true">{list[0].steps.map((s) => <span key={s}>{s}</span>)}</div>
      {list.map((t, n) => (
        <div key={t.unit.id} className="pg-unit" data-testid="pg-unit">
          <div className="pg-head"><b>{n + 1} · {contName(t)}</b><span className={TONE[t.tone]}>{t.label}</span></div>
          <Dots t={t} onPick={(i) => setPick({ t, i })} />
          <div className="pg-bar" aria-label={`Đóng ${dm(t.packAt)}, hôm nay ${dm(vnToday())}, giao ${dm(t.delAt)}`}>
            <span className="pg-track"><span className={`pg-fill ${TONE[t.tone]}`} style={{ width: `${t.pos}%` }} />
              {t.tone !== 'done' && <span className="pg-today" style={{ left: `${t.pos}%` }} />}</span>
            <span className="pg-dates">
              <span>Đóng {dm(t.packAt)}{t.packDone ? ' ✓' : ''}</span>
              {t.tone !== 'done' && t.pos > 20 && t.pos < 80 && <b style={{ left: `${t.pos}%` }}>Hôm nay {dm(vnToday())}</b>}
              <span>Giao {dm(t.delAt)}{t.delDone ? ' ✓' : ''}</span>
            </span>
          </div>
        </div>
      ))}
      {pick && <StepSheet bookingId={bookingId} t={pick.t} i={pick.i} canEdit={canEdit} onClose={() => setPick(null)} />}
    </div>
  )
}

/** Bấm vòng: thông tin bước + nút dẫn tới đúng chỗ đang có trong app */
function StepSheet({ bookingId, t, i, canEdit, onClose }: { bookingId: string; t: Timeline; i: number; canEdit: boolean; onClose: () => void }) {
  const s = t.steps[i]
  const deliverStep = i >= 5
  const trip = deliverStep ? t.deliver : t.pack
  const driver = trip?.driver_name ?? t.unit.driver_name
  const phone = trip?.driver_phone ?? t.unit.driver_phone
  const plate = trip?.truck_plate ?? t.unit.truck_plate
  const when = deliverStep ? t.delAt : t.packAt
  const [form, setForm] = useState<'dispatch' | 'stage' | null>(null)
  const target = STEP_STAGE[i]
  const canStage = canEdit && target && target !== t.stage && t.unit.version !== undefined
  return (
    <Dialog title={`${contName(t)} · ${s}`} onClose={onClose}>
      <div className="pg-sheet">
        <p style={{ margin: 0 }}>{i < t.step ? 'Đã xong.' : i === t.step ? 'Đang ở bước này.' : 'Chưa tới.'} {t.label}</p>
        <p className="muted" style={{ margin: 0 }}>
          {driver ? <><b>{driver}</b>{plate && ` · ${plate}`}{phone && ` · ${phone}`}</> : 'Chưa có tài xế.'}
          {trip?.supplier_name && <><br />Nhà vận tải: {trip.supplier_name}</>}
          {when && <><br />{deliverStep ? 'Giao' : 'Đóng hàng'}: {fmtDateTime(when)}</>}
        </p>
        {form === 'dispatch' ? <DispatchForm t={t} deliverStep={deliverStep} trip={trip} onDone={onClose} onCancel={() => setForm(null)} />
          : form === 'stage' && target ? <StageForm t={t} stage={target} back={i < t.step} onDone={onClose} onCancel={() => setForm(null)} /> : (
        <div className="pg-actions">
          {canStage && <button type="button" className="btn btn-primary" onClick={() => setForm('stage')} data-testid="pg-stage">
            Cập nhật: {STAGE_LABEL[target]}</button>}
          {canEdit && <button type="button" className={`btn ${canStage ? '' : 'btn-primary'}`} onClick={() => setForm('dispatch')} data-testid="pg-dispatch">
            <Icon name="truck" size={16} /> {driver ? 'Đổi tài xế / xe' : 'Điều xe'}</button>}
          {phone && <a className="btn" href={`tel:${phone.replace(/[^\d+]/g, '')}`}><Icon name="phone" size={16} /> Gọi {phone}</a>}
          {canEdit && <Link className="btn" to={`/bookings/${bookingId}`}>Mở chi tiết</Link>}
          {canEdit && <Link className="btn" to={`/bookings/${bookingId}/edit`}><Icon name="edit" size={16} /> Sửa booking</Link>}
        </div>)}
      </div>
    </Dialog>
  )
}

/** Bấm vòng → "Cập nhật: <giai đoạn>" (set_unit_stage, cùng quy tắc với thẻ trong trang chi tiết).
 *  Hỏi ngày giờ đóng / giao khi cần; lùi bước thì báo trước những ngày sẽ bị xoá. */
function StageForm({ t, stage, back, onDone, onCancel }: { t: Timeline; stage: ContStage; back: boolean; onDone: () => void; onCancel: () => void }) {
  const toast = useToast()
  const nowIso = () => { const d = new Date(); d.setSeconds(0, 0); return d.toISOString() }
  const needPack = stage !== 'waiting_pack' && !t.packedAt
  const needDel = stage === 'delivered'
  const [packed, setPacked] = useState<string | null>(needPack ? t.packAt ?? nowIso() : t.packedAt)
  const [delivered, setDelivered] = useState<string | null>(needDel ? t.deliveredAt ?? t.delAt ?? nowIso() : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const clears = stage === 'waiting_pack' ? (t.packedAt ? 'Ngày giờ đóng hàng' + (t.deliveredAt ? ' và giao hàng' : '') : '')
    : stage !== 'delivered' && t.deliveredAt ? 'Ngày giờ giao hàng' : ''
  async function save() {
    if (stage !== 'waiting_pack' && !packed) return setError('Cần nhập ngày giờ đóng hàng.')
    if (needDel && !delivered) return setError('Cần nhập ngày giờ giao hàng.')
    setBusy(true); setError('')
    try {
      await setStage({ unit_id: t.unit.id, version: t.unit.version as number }, stage, stage === 'waiting_pack' ? null : packed, needDel ? delivered : null)
      toast(`Đã chuyển ${contName(t)} sang “${STAGE_LABEL[stage]}”.`)
      window.dispatchEvent(new Event(RELOAD))
      onDone()
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  return (
    <div className="pg-form" data-testid="pg-stage-form">
      <b>Chuyển sang “{STAGE_LABEL[stage]}”</b>
      {needPack && <label>Ngày giờ đóng hàng<DateTimeInput label="Ngày giờ đóng hàng" value={packed} onChange={setPacked} /></label>}
      {needDel && <label>Ngày giờ giao hàng<DateTimeInput label="Ngày giờ giao hàng" value={delivered} onChange={setDelivered} /></label>}
      {back && <p className="small warn-text" style={{ margin: 0 }}>Lùi về bước trước.{clears && ` ${clears} sẽ được xoá.`} Thay đổi vẫn ghi trong lịch sử.</p>}
      {error && <p className="danger-text small" style={{ margin: 0 }}>{error}</p>}
      <div className="pg-actions">
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>Huỷ</button>
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
      </div>
    </div>
  )
}

/** Laptop table cell: one summary line + mini bar + label */
export function ProgressCell({ list }: { list: Timeline[] | undefined }) {
  if (!list?.length) return <span className="muted">—</span>
  const slowest = list.reduce((a, b) => (b.step < a.step ? b : a))
  const worst = list.find((t) => t.tone === 'late') ?? slowest
  const late = list.filter((t) => t.tone === 'late').length
  return (
    <span className="pg-cell">
      <span className="ov-mini">{slowest.steps.map((s, i) => <i key={s} className={i < slowest.step ? 'on' : ''} />)}</span>
      <span className={TONE[worst.tone]}>{late > 1 ? `${late} cont trễ` : worst.tone === 'late' ? worst.label : slowest.text}</span>
    </span>
  )
}

/** Điều xe ngay trong bảng nhỏ (Dang duyệt 20/12): Brotex = lần điều xe đóng / giao (add_trip / replace_trip),
 *  xe thường = tài xế, SĐT, biển số của xe. Cùng các thao tác đang có, không đổi database. */
function DispatchForm({ t, deliverStep, trip, onDone, onCancel }: { t: Timeline; deliverStep: boolean; trip?: TlTrip; onDone: () => void; onCancel: () => void }) {
  const org = useOrg()
  const toast = useToast()
  const list = useId()
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [cont, setCont] = useState(t.unit.container_no ?? '')
  const [name, setName] = useState(trip?.driver_name ?? t.unit.driver_name ?? '')
  const [phone, setPhone] = useState(trip?.driver_phone ?? t.unit.driver_phone ?? '')
  const [plate, setPlate] = useState(trip?.truck_plate ?? t.unit.truck_plate ?? '')
  const [supplier, setSupplier] = useState(trip?.supplier_name ?? '')
  const [at, setAt] = useState<string | null>((deliverStep ? t.delAt : t.packAt) ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { loadDrivers(org.orgId).then(setDrivers).catch(() => setDrivers([])) }, [org.orgId])
  const virtual = t.unit.version === undefined
  function pick(v: string) {
    setName(v)
    const d = findDriver(drivers, v)
    if (d) { setPhone(d.phone ?? ''); setPlate(d.truck_plate ?? ''); if (d.supplier_name && !supplier) setSupplier(d.supplier_name) }
  }
  async function save() {
    if (!name.trim()) return setError('Cần nhập tài xế.')
    setBusy(true); setError('')
    try {
      // Tài xế mới: lưu vào danh sách tài xế cho lần sau
      if (!findDriver(drivers, name)) await saveDriver(org.orgId, { ...blankDriver(), name: name.trim(), phone, truck_plate: plate, supplier_name: supplier })
      // Số cont: lưu vào xe / cont như form Cập nhật (lịch sử ghi số cũ và mới)
      const newCont = cont.trim().toUpperCase()
      let ver = t.unit.version
      if (newCont !== (t.unit.container_no ?? '') && ver !== undefined) {
        const u2 = await updateUnit({ id: t.unit.id, version: ver } as BookingUnit, { container_no: newCont || null })
        ver = u2.version
      }
      if (t.brotex) {
        const d = { purpose: (deliverStep ? 'deliver' : 'pack') as 'pack' | 'deliver', trip_at: at, supplier_name: supplier, driver_name: name, driver_phone: phone, truck_plate: plate, notes: '' }
        if (trip?.id && trip.version !== undefined) await replaceTrip({ id: trip.id, version: trip.version }, d)
        else await addTrip(t.unit.id, d)
      } else {
        const early = ['New', 'Pending', 'Confirmed'].includes(t.unit.status)
        await updateUnit({ id: t.unit.id, version: ver } as BookingUnit, {
          driver_name: name.trim(), driver_phone: phone.trim() || null, truck_plate: plate.trim().toUpperCase() || null,
          ...(at ? (deliverStep ? { delivery_at: at } : { pickup_at: at }) : {}),
          ...(early ? { status: 'Dispatched' as const } : {}),
        })
      }
      toast('Đã lưu điều xe.')
      window.dispatchEvent(new Event(RELOAD))
      onDone()
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  if (virtual) return <p className="muted" style={{ margin: 0 }}>Booking chưa có dòng xe / cont nào. Bấm "Sửa booking" để thêm xe trước.</p>
  return (
    <div className="pg-form" data-testid="pg-dispatch-form">
      <label>Số cont<input value={cont} onChange={(e) => setCont(e.target.value)} autoCapitalize="characters" placeholder="VD: TSTU1234567" /></label>
      <label>Tài xế (chọn từ danh sách, tự điền SĐT và biển số)
        <input list={list} value={name} onChange={(e) => pick(e.target.value)} autoComplete="off" /></label>
      <datalist id={list}>{drivers.filter((d) => d.active).map((d) => <option key={d.id} value={d.name} />)}</datalist>
      <div className="pg-form-2">
        <label>SĐT<input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
        <label>Biển số<input value={plate} onChange={(e) => setPlate(e.target.value)} /></label>
      </div>
      {t.brotex && <label>Nhà vận tải<input value={supplier} onChange={(e) => setSupplier(e.target.value)} /></label>}
      <label>{deliverStep ? 'Giờ giao' : 'Giờ đóng hàng / lấy hàng'}<DateTimeInput label="Giờ điều xe" value={at} onChange={setAt} /></label>
      {error && <p className="danger-text small" style={{ margin: 0 }}>{error}</p>}
      <div className="pg-actions">
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>Huỷ</button>
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu điều xe'}</button>
      </div>
    </div>
  )
}
