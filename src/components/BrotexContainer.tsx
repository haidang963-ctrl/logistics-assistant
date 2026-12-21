import { useState, type FormEvent } from 'react'
import { DateTimeInput } from './DateTimeInputs'
import MasterInput from './MasterInput'
import DriverInput from './DriverInput'
import type { Driver } from '../lib/drivers'
import { Dialog, ErrorBox, Field, Segmented } from './ui'
// Gói 2C: the container shows only 2 boxes, Đóng hàng and Giao hàng, each with its last driver. "Đổi tài xế" edits
// right in the box (the database still keeps the old trip as "Đã thay"); older trips are behind "Xem lịch sử".
import {
  PURPOSE_LABEL, STAGE_LABEL, addTrip, packWord, stageLabel, stagesFor, anchorText, cancelTrip, replaceTrip, setStage,
  type BrotexContainer, type TripDraft, type UnitTrip,
} from '../lib/brotex'
import type { ContStage, TripPurpose } from '../lib/database.types'
import type { MasterItem } from '../lib/master'
import { useOnline } from '../lib/hooks'
import { errorText } from '../lib/supabase'
import { fmtDateTime } from '../lib/time'

const STAGE_CLASS: Record<ContStage, string> = {
  waiting_pack: 'st-pending', packed: 'st-confirmed', waiting_inspection: 'st-dispatched', waiting_co: 'st-dispatched', waiting_delivery: 'st-intransit', delivered: 'st-delivered',
}

export function StageBadge({ stage }: { stage: ContStage }) {
  return <span className={`badge ${STAGE_CLASS[stage]}`} data-testid="brx-stage">{STAGE_LABEL[stage]}</span>
}

/** Header of a Brotex container card: "số cont · seal · loại" */
export function brotexTitle(c: BrotexContainer): string {
  return [c.container_no || 'Chưa có số cont', c.seal_no ? `Seal ${c.seal_no}` : 'Chưa có seal', c.vehicle_type || 'Cont'].join(' · ')
}

export function AnchorTag({ c }: { c: BrotexContainer }) {
  const t = anchorText(c)
  if (!t) return null
  return <span className={`brx-anchor ${c.anchor_provisional ? 'provisional' : ''}`} data-testid="brx-anchor">Neo: {t}</span>
}

const nowMinute = () => { const d = new Date(); d.setSeconds(0, 0); return d.toISOString() }

/** Stage of one vehicle / container: what the stage buttons, the dates and "Sửa ngày" need (Brotex or normal, since 0016). */
export type StageTarget = Pick<BrotexContainer, 'unit_id' | 'version' | 'container_no' | 'stage' | 'packed_at' | 'delivered_at'>

/** Stage buttons (6 shared stages), packing / delivery times and "Sửa ngày". Optional stages can simply be skipped. */
export function StageControl({ c, canEdit, what, packDefault, deliverDefault, importing = false, inspection = false, onInspection, onChanged }: {
  c: StageTarget; canEdit: boolean; what: string; packDefault?: string | null; deliverDefault?: string | null
  /** Nhập khẩu: Chờ lấy hàng → (Chờ kiểm hoá) → Đang giao hàng → Đã giao hàng */
  importing?: boolean; inspection?: boolean; onInspection?: (v: boolean) => Promise<void>
  onChanged: (msg: string) => void
}) {
  const insp = inspection || c.stage === 'waiting_inspection'
  const stages = stagesFor(importing, insp, c.stage)
  const word = packWord(importing)
  const [stageDlg, setStageDlg] = useState<{ stage: ContStage; edit?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const name = c.container_no || what

  /** Moves that need no time input and clear nothing are applied at once; the others ask first. */
  async function pick(stage: ContStage) {
    if (stage === c.stage || busy) return
    const needsInput = stage === 'waiting_pack' || stage === 'delivered' || c.stage === 'delivered' || !c.packed_at
    if (needsInput) return setStageDlg({ stage })
    setBusy(true)
    setError('')
    try {
      await setStage(c, stage, c.packed_at, null)
      onChanged(`Đã chuyển ${name} sang “${stageLabel(stage, importing)}”.`)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  async function toggleInsp(v: boolean) {
    if (!onInspection || busy) return
    setBusy(true)
    setError('')
    try { await onInspection(v) } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }

  /** Giờ thực tế; chưa có thì hiện giờ dự kiến (mờ) thay cho "—" */
  const when = (done: string | null, plan: string | null | undefined, id: string) => done
    ? <strong className="mono" data-testid={id}>{fmtDateTime(done)}</strong>
    : plan ? <span className="muted" data-testid={id}>dự kiến <span className="mono">{fmtDateTime(plan)}</span></span>
      : <strong className="mono" data-testid={id}>—</strong>

  return (
    <>
      {canEdit && (
        <>
          <div className="only-desktop brx-stages" role="group" aria-label={`Trạng thái ${what}`}>
            <Segmented options={stages.map((s) => ({ value: s, label: stageLabel(s, importing) }))} value={c.stage} onChange={pick} />
          </div>
          <label className="only-mobile brx-stage-select">
            <span className="fact-label">Trạng thái {what}</span>
            <select value={c.stage} disabled={busy} onChange={(e) => pick(e.target.value as ContStage)} aria-label={`Trạng thái ${what}`}>
              {stages.map((s) => <option key={s} value={s}>{stageLabel(s, importing)}</option>)}
            </select>
          </label>
          {importing
            ? <label className="check brx-insp">
                <input type="checkbox" checked={insp} disabled={busy || c.stage === 'waiting_inspection' || !onInspection}
                  onChange={(e) => void toggleInsp(e.target.checked)} />
                <span>Có kiểm hoá <span className="muted small">(thêm bước Chờ kiểm hoá)</span></span>
              </label>
            : <p className="muted small brx-optional">Chờ kiểm hoá và Đang neo chờ CO: không có thì bỏ qua.</p>}
        </>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}

      <div className="brx-dates">
        <span><span className="fact-label">Ngày giờ {word}:</span> {when(c.packed_at, packDefault, 'brx-packed')}</span>
        <span><span className="fact-label">Ngày giờ giao hàng:</span> {when(c.delivered_at, deliverDefault, 'brx-delivered')}</span>
        {canEdit && c.stage !== 'waiting_pack' && (
          <button className="btn btn-sm btn-ghost" onClick={() => setStageDlg({ stage: c.stage, edit: true })}>Sửa ngày</button>
        )}
      </div>

      {stageDlg && (
        <StageDialog c={c} what={what} stage={stageDlg.stage} edit={stageDlg.edit} importing={importing}
          packDefault={c.packed_at ?? packDefault} deliverDefault={c.delivered_at ?? deliverDefault}
          onClose={() => setStageDlg(null)}
          onDone={(msg) => { setStageDlg(null); onChanged(msg) }} />
      )}
    </>
  )
}

/** Stage buttons, packing / delivery times and the dispatch trips of ONE Brotex container. */
export default function BrotexPanel({ c, trips, canEdit, bookingSupplier, suppliers, drivers = [], onChanged }: {
  c: BrotexContainer; trips: UnitTrip[]; canEdit: boolean; bookingSupplier: string | null
  suppliers: MasterItem[]; drivers?: Driver[]; onChanged: (msg: string) => void
}) {
  const [cancelDlg, setCancelDlg] = useState<UnitTrip | null>(null)

  const sorted = [...trips].sort((a, z) => z.trip_no - a.trip_no)
  const active = sorted.filter((t) => t.state === 'active')
  const activeOf = (p: TripPurpose) => active.find((t) => t.purpose === p)

  return (
    <div className="brx" data-testid="brx-panel">
      <StageControl c={c} canEdit={canEdit} what="container" onChanged={onChanged}
        packDefault={activeOf('pack')?.trip_at} deliverDefault={activeOf('deliver')?.trip_at} />

      <div className="brx-boxes">
        {(['pack', 'deliver'] as const).map((p) => (
          <TripBox key={p} c={c} purpose={p} trips={sorted.filter((t) => t.purpose === p)} canEdit={canEdit} suppliers={suppliers} drivers={drivers}
            defaultSupplier={sorted[0]?.supplier_name ?? bookingSupplier ?? ''}
            doneAt={p === 'pack' ? c.packed_at : c.delivered_at}
            onCancel={setCancelDlg} onChanged={onChanged} />
        ))}
      </div>

      {cancelDlg && <CancelTripDialog t={cancelDlg} onClose={() => setCancelDlg(null)}
        onDone={(msg) => { setCancelDlg(null); onChanged(msg) }} />}
    </div>
  )
}

function StageDialog({ c, what, stage, edit, packDefault, deliverDefault, importing = false, onClose, onDone }: {
  c: StageTarget; what: string; stage: ContStage; edit?: boolean; packDefault?: string | null; deliverDefault?: string | null
  importing?: boolean; onClose: () => void; onDone: (msg: string) => void
}) {
  const packLabel = `Ngày giờ ${packWord(importing)}`
  const label = stageLabel(stage, importing)
  const online = useOnline()
  const [packed, setPacked] = useState<string | null>(() => (stage === 'waiting_pack' ? null : packDefault ?? nowMinute()))
  const [delivered, setDelivered] = useState<string | null>(() => (stage === 'delivered' ? deliverDefault ?? nowMinute() : null))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const clears = stage === 'waiting_pack' ? (c.packed_at ? packLabel + (c.delivered_at ? ' và ngày giờ giao hàng' : '') : '')
    : stage !== 'delivered' && c.delivered_at ? 'Ngày giờ giao hàng' : ''

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (stage !== 'waiting_pack' && !packed) return setError(`Cần nhập ${packLabel.toLowerCase()}.`)
    if (stage === 'delivered' && !delivered) return setError('Cần nhập ngày giờ giao hàng.')
    setBusy(true)
    setError('')
    try {
      await setStage(c, stage, packed, delivered)
      onDone(edit ? 'Đã lưu ngày giờ.' : `Đã chuyển ${c.container_no || what} sang “${label}”.`)
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <Dialog title={edit ? `Sửa ngày · ${c.container_no || what}` : `${label} · ${c.container_no || what}`}
      onClose={() => !busy && onClose()}
      footer={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>Huỷ</button>
        <button type="submit" form="brx-stage" className="btn btn-primary" disabled={busy || !online}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
      </>}>
      <form id="brx-stage" onSubmit={save}>
        <fieldset disabled={busy}>
          {stage !== 'waiting_pack' && (
            <Field label={packLabel} required hint="Giờ Việt Nam">
              <DateTimeInput label={packLabel} value={packed} onChange={setPacked} />
            </Field>
          )}
          {stage === 'delivered' && (
            <Field label="Ngày giờ giao hàng" required hint={`Không được trước ${packLabel.toLowerCase()}`}>
              <DateTimeInput label="Ngày giờ giao hàng" value={delivered} onChange={setDelivered} />
            </Field>
          )}
          {clears && <p className="small warn-text">{clears} sẽ được xoá. Thay đổi vẫn được ghi trong lịch sử.</p>}
          {stage === 'waiting_pack' && !clears && <p className="small">Chuyển về “{stageLabel('waiting_pack', importing)}”.</p>}
        </fieldset>
        {error && <div style={{ marginTop: 12 }}><ErrorBox>{error}</ErrorBox></div>}
      </form>
    </Dialog>
  )
}

const TRIP_STATE_TEXT = { active: '', replaced: 'đã thay', cancelled: 'đã huỷ' } as const

/** One box (Đóng hàng or Giao hàng): last driver, inline "Đổi tài xế" / "Điều xe", history behind a small button. */
function TripBox({ c, purpose, trips, canEdit, suppliers, drivers, defaultSupplier, doneAt, onCancel, onChanged }: {
  c: BrotexContainer; purpose: TripPurpose; trips: UnitTrip[]; canEdit: boolean; suppliers: MasterItem[]; drivers: Driver[]
  defaultSupplier: string; doneAt: string | null; onCancel: (t: UnitTrip) => void; onChanged: (msg: string) => void
}) {
  const online = useOnline()
  const cur = trips.find((t) => t.state === 'active')
  const old = trips.filter((t) => t.state !== 'active')
  const [editing, setEditing] = useState(false)
  const [showOld, setShowOld] = useState(false)
  const [f, setF] = useState<TripDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof TripDraft) => (e: { target: { value: string } }) => setF((x) => x && ({ ...x, [k]: e.target.value }))
  const caps = { autoCapitalize: 'characters', autoCorrect: 'off', spellCheck: false } as const
  const label = PURPOSE_LABEL[purpose]

  function start() {
    setF(cur ? {
      purpose, trip_at: cur.trip_at, supplier_name: cur.supplier_name ?? '', driver_name: cur.driver_name ?? '',
      driver_phone: cur.driver_phone ?? '', truck_plate: cur.truck_plate ?? '', notes: '',
    } : { purpose, trip_at: nowMinute(), supplier_name: defaultSupplier, driver_name: '', driver_phone: '', truck_plate: '', notes: '' })
    setError('')
    setEditing(true)
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy || !f) return
    if (!f.trip_at) return setError('Cần nhập ngày giờ điều xe.')
    if (cur) {
      const same = (a: string | null, b: string) => (a ?? '').trim().toUpperCase() === b.trim().toUpperCase()
      if (same(cur.supplier_name, f.supplier_name) && same(cur.driver_name, f.driver_name)
          && same(cur.driver_phone, f.driver_phone) && same(cur.truck_plate, f.truck_plate))
        return setError('Chưa đổi nhà vận tải, tài xế, SĐT hoặc biển số.')
    }
    setBusy(true)
    setError('')
    try {
      if (cur) await replaceTrip(cur, f)
      else await addTrip(c.unit_id, f)
      setEditing(false)
      onChanged(cur ? `Đã đổi tài xế ${label.toLowerCase()}.` : `Đã điều xe ${label.toLowerCase()}.`)
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="brx-box" data-testid={`brx-box-${purpose}`}>
      <div className="brx-box-head">
        <strong>{label}</strong>
        {doneAt && <span className="small muted">{purpose === 'pack' ? 'Đã đóng' : 'Đã giao'} <span className="mono">{fmtDateTime(doneAt)}</span></span>}
      </div>
      {editing && f ? (
        <form onSubmit={save} className="brx-box-form" aria-label={`${cur ? 'Đổi tài xế' : 'Điều xe'} ${label}`}>
          <fieldset disabled={busy}>
            <div className="form-grid">
              <Field label="Ngày giờ điều xe" required className="span-all">
                <DateTimeInput label="Ngày giờ điều xe" value={f.trip_at} onChange={(v) => setF((x) => x && ({ ...x, trip_at: v }))} />
              </Field>
              <MasterInput label="Nhà vận tải" value={f.supplier_name} list={suppliers}
                onChange={(v) => setF((x) => x && ({ ...x, supplier_name: v }))} />
              <DriverInput value={f.driver_name} drivers={drivers} onChange={(v) => setF((x) => x && ({ ...x, driver_name: v }))}
                onPick={(d) => setF((x) => x && ({ ...x, driver_phone: d.phone ?? x.driver_phone, truck_plate: d.truck_plate ?? x.truck_plate,
                  supplier_name: d.supplier_name ?? x.supplier_name }))} />
              <Field label="SĐT tài xế"><input type="tel" inputMode="tel" value={f.driver_phone} onChange={set('driver_phone')} /></Field>
              <Field label="Biển số xe"><input {...caps} value={f.truck_plate} onChange={set('truck_plate')} /></Field>
              <Field label="Ghi chú" className="span-all"><textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
            </div>
          </fieldset>
          {error && <div style={{ marginTop: 8 }}><ErrorBox>{error}</ErrorBox></div>}
          <div className="brx-trip-actions">
            <button type="button" className="btn btn-sm" onClick={() => setEditing(false)} disabled={busy}>Huỷ</button>
            <button type="submit" className="btn btn-sm btn-primary" disabled={busy || !online}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
          </div>
        </form>
      ) : cur ? (
        <>
          <div className="brx-trip-line" data-testid="brx-driver">
            <span className="mono">{fmtDateTime(cur.trip_at)}</span>
            {' · '}{[cur.supplier_name, cur.driver_name, cur.driver_phone, cur.truck_plate].filter(Boolean).join(' · ') || <span className="muted">Chưa có thông tin xe</span>}
          </div>
          {cur.notes && <div className="brx-trip-line pre muted">{cur.notes}</div>}
          {canEdit && (
            <div className="brx-trip-actions">
              <button className="btn btn-sm" onClick={start}>Đổi tài xế</button>
              <button className="btn btn-sm btn-ghost danger-text" onClick={() => onCancel(cur)}>Huỷ chuyến</button>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="brx-trip-line muted" data-testid="brx-driver">Chưa điều xe</div>
          {canEdit && <div className="brx-trip-actions"><button className="btn btn-sm" onClick={start}>Điều xe {label.toLowerCase()}</button></div>}
        </>
      )}
      {old.length > 0 && (
        <div>
          <button className="btn btn-ghost btn-sm brx-history-btn" onClick={() => setShowOld((x) => !x)} aria-expanded={showOld}>
            {showOld ? 'Ẩn lịch sử' : 'Xem lịch sử'}
          </button>
          {showOld && (
            <ul className="brx-trips">
              {old.map((t) => (
                <li key={t.id} className="brx-trip is-old" data-testid="brx-trip" data-state={t.state}>
                  <span className="mono">{fmtDateTime(t.trip_at)}</span>{' · '}
                  {[t.supplier_name, t.driver_name, t.driver_phone, t.truck_plate].filter(Boolean).join(' · ') || 'Chưa có thông tin xe'}
                  {' '}<span className="muted">({TRIP_STATE_TEXT[t.state]})</span>
                  {t.notes && <div className="pre muted">{t.notes}</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

function CancelTripDialog({ t, onClose, onDone }: { t: UnitTrip; onClose: () => void; onDone: (msg: string) => void }) {
  const online = useOnline()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await cancelTrip(t, reason)
      onDone(`Đã huỷ chuyến ${PURPOSE_LABEL[t.purpose].toLowerCase()}. Vẫn giữ trong lịch sử.`)
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }
  return (
    <Dialog title={`Huỷ chuyến ${PURPOSE_LABEL[t.purpose].toLowerCase()}`} onClose={() => !busy && onClose()}
      footer={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>Không huỷ</button>
        <button type="submit" form="brx-cancel" className="btn btn-danger" disabled={busy || !online}>{busy ? 'Đang lưu…' : 'Huỷ chuyến'}</button>
      </>}>
      <form id="brx-cancel" onSubmit={save}>
        <p className="small" style={{ marginTop: 0 }}>{[t.driver_name, t.truck_plate].filter(Boolean).join(' · ') || 'Chuyến này'} sẽ bị huỷ. Không xoá khỏi lịch sử.</p>
        <Field label="Lý do huỷ"><textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} disabled={busy} /></Field>
        {error && <div style={{ marginTop: 12 }}><ErrorBox>{error}</ErrorBox></div>}
      </form>
    </Dialog>
  )
}
