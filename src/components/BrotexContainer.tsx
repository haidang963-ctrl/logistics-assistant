import { useState, type FormEvent } from 'react'
import { DateTimeInput } from './DateTimeInputs'
import MasterInput from './MasterInput'
import { Dialog, ErrorBox, Field, Segmented } from './ui'
import {
  PURPOSE_LABEL, STAGES, STAGE_LABEL, TRIP_STATE_LABEL, addTrip, anchorText, cancelTrip, replaceTrip, setStage,
  type BrotexContainer, type TripDraft, type UnitTrip,
} from '../lib/brotex'
import type { ContStage, TripPurpose } from '../lib/database.types'
import type { MasterItem } from '../lib/master'
import { useOnline } from '../lib/hooks'
import { errorText } from '../lib/supabase'
import { fmtDateTime } from '../lib/time'

const STAGE_CLASS: Record<ContStage, string> = {
  waiting_pack: 'st-pending', packed: 'st-confirmed', waiting_co: 'st-dispatched', waiting_delivery: 'st-intransit', delivered: 'st-delivered',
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

/** Stage buttons, packing / delivery times and the dispatch trips of ONE Brotex container. */
export default function BrotexPanel({ c, trips, canEdit, bookingSupplier, suppliers, onChanged }: {
  c: BrotexContainer; trips: UnitTrip[]; canEdit: boolean; bookingSupplier: string | null
  suppliers: MasterItem[]; onChanged: (msg: string) => void
}) {
  const [stageDlg, setStageDlg] = useState<{ stage: ContStage; edit?: boolean } | null>(null)
  const [tripDlg, setTripDlg] = useState<{ replace?: UnitTrip } | null>(null)
  const [cancelDlg, setCancelDlg] = useState<UnitTrip | null>(null)
  const [showOld, setShowOld] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const sorted = [...trips].sort((a, z) => z.trip_no - a.trip_no)
  const active = sorted.filter((t) => t.state === 'active')
  const old = sorted.filter((t) => t.state !== 'active')
  const activeOf = (p: TripPurpose) => active.find((t) => t.purpose === p)

  /** Moves that need no time input and clear nothing are applied at once; the others ask first. */
  async function pick(stage: ContStage) {
    if (stage === c.stage || busy) return
    const needsInput = stage === 'waiting_pack' || stage === 'delivered' || c.stage === 'delivered' || !c.packed_at
    if (needsInput) return setStageDlg({ stage })
    setBusy(true)
    setError('')
    try {
      await setStage(c, stage, c.packed_at, null)
      onChanged(`Đã chuyển ${c.container_no || 'container'} sang “${STAGE_LABEL[stage]}”.`)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const tripRow = (t: UnitTrip) => (
    <li key={t.id} className={`brx-trip ${t.state !== 'active' ? 'is-old' : ''}`} data-testid="brx-trip" data-state={t.state}>
      <div className="li-top">
        <span className="li-title">Lần {t.trip_no} · {PURPOSE_LABEL[t.purpose]} · <span className="mono">{fmtDateTime(t.trip_at)}</span></span>
        <span className={`badge ${t.state === 'active' ? 'st-confirmed' : t.state === 'replaced' ? 'st-completed' : 'st-cancelled'}`}>
          {TRIP_STATE_LABEL[t.state]}</span>
      </div>
      <div className="brx-trip-line">
        {[t.supplier_name, t.driver_name, t.driver_phone, t.truck_plate].filter(Boolean).join(' · ') || <span className="muted">Chưa có thông tin xe</span>}
      </div>
      {t.notes && <div className="brx-trip-line pre muted">{t.notes}</div>}
      {canEdit && t.state === 'active' && (
        <div className="brx-trip-actions">
          <button className="btn btn-sm" onClick={() => setTripDlg({ replace: t })}>Đổi tài xế/xe</button>
          <button className="btn btn-sm btn-ghost danger-text" onClick={() => setCancelDlg(t)}>Huỷ</button>
        </div>
      )}
    </li>
  )

  return (
    <div className="brx" data-testid="brx-panel">
      {canEdit && (
        <>
          <div className="only-desktop brx-stages" role="group" aria-label="Trạng thái container">
            <Segmented options={STAGES.map((s) => ({ value: s, label: STAGE_LABEL[s] }))} value={c.stage} onChange={pick} />
          </div>
          <label className="only-mobile brx-stage-select">
            <span className="fact-label">Trạng thái container</span>
            <select value={c.stage} disabled={busy} onChange={(e) => pick(e.target.value as ContStage)} aria-label="Trạng thái container">
              {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
            </select>
          </label>
        </>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}

      <div className="brx-dates">
        <span><span className="fact-label">Ngày giờ đóng hàng:</span> <strong className="mono" data-testid="brx-packed">{fmtDateTime(c.packed_at) || '—'}</strong></span>
        <span><span className="fact-label">Ngày giờ giao hàng:</span> <strong className="mono" data-testid="brx-delivered">{fmtDateTime(c.delivered_at) || '—'}</strong></span>
        {canEdit && c.stage !== 'waiting_pack' && (
          <button className="btn btn-sm btn-ghost" onClick={() => setStageDlg({ stage: c.stage, edit: true })}>Sửa ngày</button>
        )}
      </div>

      <div className="brx-trips-head">
        <strong>Lần điều xe ({active.length} đang thực hiện{old.length ? `, ${old.length} đã thay/huỷ` : ''})</strong>
        {canEdit && <button className="btn btn-sm" onClick={() => setTripDlg({})}>+ Lần điều xe</button>}
      </div>
      {sorted.length === 0 ? <p className="muted small" style={{ margin: '4px 0 0' }}>Chưa có lần điều xe.</p> : (
        <>
          <ul className="brx-trips">{active.map(tripRow)}</ul>
          {old.length > 0 && (
            <>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowOld((x) => !x)} aria-expanded={showOld}>
                {showOld ? 'Ẩn' : 'Xem'} {old.length} lần đã thay / huỷ
              </button>
              {showOld && <ul className="brx-trips">{old.map(tripRow)}</ul>}
            </>
          )}
        </>
      )}

      {stageDlg && (
        <StageDialog c={c} stage={stageDlg.stage} edit={stageDlg.edit}
          packDefault={c.packed_at ?? activeOf('pack')?.trip_at ?? nowMinute()}
          deliverDefault={c.delivered_at ?? activeOf('deliver')?.trip_at ?? nowMinute()}
          onClose={() => setStageDlg(null)}
          onDone={(msg) => { setStageDlg(null); onChanged(msg) }} />
      )}
      {tripDlg && (
        <TripDialog c={c} replace={tripDlg.replace} suppliers={suppliers}
          defaults={{
            purpose: activeOf('pack') || c.stage !== 'waiting_pack' ? 'deliver' : 'pack',
            supplier: sorted[0]?.supplier_name ?? bookingSupplier ?? '',
          }}
          onClose={() => setTripDlg(null)}
          onDone={(msg) => { setTripDlg(null); onChanged(msg) }} />
      )}
      {cancelDlg && <CancelTripDialog t={cancelDlg} onClose={() => setCancelDlg(null)}
        onDone={(msg) => { setCancelDlg(null); onChanged(msg) }} />}
    </div>
  )
}

function StageDialog({ c, stage, edit, packDefault, deliverDefault, onClose, onDone }: {
  c: BrotexContainer; stage: ContStage; edit?: boolean; packDefault: string; deliverDefault: string
  onClose: () => void; onDone: (msg: string) => void
}) {
  const online = useOnline()
  const [packed, setPacked] = useState<string | null>(stage === 'waiting_pack' ? null : packDefault)
  const [delivered, setDelivered] = useState<string | null>(stage === 'delivered' ? deliverDefault : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const clears = stage === 'waiting_pack' ? (c.packed_at ? 'Ngày giờ đóng hàng' + (c.delivered_at ? ' và ngày giờ giao hàng' : '') : '')
    : stage !== 'delivered' && c.delivered_at ? 'Ngày giờ giao hàng' : ''

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (stage !== 'waiting_pack' && !packed) return setError('Cần nhập ngày giờ đóng hàng.')
    if (stage === 'delivered' && !delivered) return setError('Cần nhập ngày giờ giao hàng.')
    setBusy(true)
    setError('')
    try {
      await setStage(c, stage, packed, delivered)
      onDone(edit ? 'Đã lưu ngày giờ. Số ngày neo được tính lại.' : `Đã chuyển ${c.container_no || 'container'} sang “${STAGE_LABEL[stage]}”.`)
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <Dialog title={edit ? `Sửa ngày · ${c.container_no || 'Container'}` : `${STAGE_LABEL[stage]} · ${c.container_no || 'Container'}`}
      onClose={() => !busy && onClose()}
      footer={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>Huỷ</button>
        <button type="submit" form="brx-stage" className="btn btn-primary" disabled={busy || !online}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
      </>}>
      <form id="brx-stage" onSubmit={save}>
        <fieldset disabled={busy}>
          {stage !== 'waiting_pack' && (
            <Field label="Ngày giờ đóng hàng" required hint="Giờ Việt Nam">
              <DateTimeInput label="Ngày giờ đóng hàng" value={packed} onChange={setPacked} />
            </Field>
          )}
          {stage === 'delivered' && (
            <Field label="Ngày giờ giao hàng" required hint="Không được trước ngày giờ đóng hàng">
              <DateTimeInput label="Ngày giờ giao hàng" value={delivered} onChange={setDelivered} />
            </Field>
          )}
          {clears && <p className="small warn-text">{clears} sẽ được xoá. Thay đổi vẫn được ghi trong lịch sử.</p>}
          {stage === 'waiting_pack' && !clears && <p className="small">Chuyển về “Chờ đóng hàng”.</p>}
        </fieldset>
        {error && <div style={{ marginTop: 12 }}><ErrorBox>{error}</ErrorBox></div>}
      </form>
    </Dialog>
  )
}

function TripDialog({ c, replace, suppliers, defaults, onClose, onDone }: {
  c: BrotexContainer; replace?: UnitTrip; suppliers: MasterItem[]
  defaults: { purpose: TripPurpose; supplier: string }
  onClose: () => void; onDone: (msg: string) => void
}) {
  const online = useOnline()
  const [f, setF] = useState<TripDraft>(replace ? {
    purpose: replace.purpose, trip_at: replace.trip_at, supplier_name: replace.supplier_name ?? '',
    driver_name: replace.driver_name ?? '', driver_phone: replace.driver_phone ?? '', truck_plate: replace.truck_plate ?? '', notes: '',
  } : {
    purpose: defaults.purpose, trip_at: nowMinute(), supplier_name: defaults.supplier,
    driver_name: '', driver_phone: '', truck_plate: '', notes: '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof TripDraft) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  const caps = { autoCapitalize: 'characters', autoCorrect: 'off', spellCheck: false } as const

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!f.trip_at) return setError('Cần nhập ngày giờ điều xe.')
    if (replace) {
      const same = (a: string | null, b: string) => (a ?? '').trim().toUpperCase() === b.trim().toUpperCase()
      if (same(replace.supplier_name, f.supplier_name) && same(replace.driver_name, f.driver_name)
          && same(replace.driver_phone, f.driver_phone) && same(replace.truck_plate, f.truck_plate))
        return setError('Chưa đổi nhà vận tải, tài xế, SĐT hoặc biển số.')
    }
    setBusy(true)
    setError('')
    try {
      if (replace) await replaceTrip(replace, f)
      else await addTrip(c.unit_id, f)
      onDone(replace ? `Đã đổi tài xế/xe. Lần ${replace.trip_no} chuyển sang “Đã thay”.` : 'Đã thêm lần điều xe.')
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <Dialog title={replace ? `Đổi tài xế/xe · Lần ${replace.trip_no} (${PURPOSE_LABEL[replace.purpose]})` : `Lần điều xe mới · ${c.container_no || 'Container'}`}
      onClose={() => !busy && onClose()}
      footer={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>Huỷ</button>
        <button type="submit" form="brx-trip" className="btn btn-primary" disabled={busy || !online}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
      </>}>
      <form id="brx-trip" onSubmit={save}>
        <fieldset disabled={busy}>
          {replace && <p className="small muted" style={{ marginTop: 0 }}>Lần {replace.trip_no} được giữ nguyên trong lịch sử với trạng thái “Đã thay”. Một lần điều xe mới được tạo.</p>}
          <div className="form-grid">
            {!replace && (
              <Field label="Mục đích" className="span-all">
                <Segmented options={(['pack', 'deliver'] as const).map((p) => ({ value: p, label: PURPOSE_LABEL[p] }))}
                  value={f.purpose} onChange={(v) => setF((x) => ({ ...x, purpose: v }))} />
              </Field>
            )}
            <Field label="Ngày giờ điều xe" required className="span-all">
              <DateTimeInput label="Ngày giờ điều xe" value={f.trip_at} onChange={(v) => setF((x) => ({ ...x, trip_at: v }))} />
            </Field>
            <MasterInput label="Nhà vận tải" value={f.supplier_name} list={suppliers}
              onChange={(v) => setF((x) => ({ ...x, supplier_name: v }))} />
            <Field label="Tài xế"><input value={f.driver_name} onChange={set('driver_name')} /></Field>
            <Field label="SĐT tài xế"><input type="tel" inputMode="tel" value={f.driver_phone} onChange={set('driver_phone')} /></Field>
            <Field label="Biển số xe"><input {...caps} value={f.truck_plate} onChange={set('truck_plate')} /></Field>
            <Field label="Ghi chú" className="span-all"><textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
          </div>
        </fieldset>
        {error && <div style={{ marginTop: 12 }}><ErrorBox>{error}</ErrorBox></div>}
      </form>
    </Dialog>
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
      onDone(`Đã huỷ lần ${t.trip_no}. Lần điều xe vẫn được giữ trong lịch sử.`)
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }
  return (
    <Dialog title={`Huỷ lần ${t.trip_no} (${PURPOSE_LABEL[t.purpose]})`} onClose={() => !busy && onClose()}
      footer={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>Không huỷ</button>
        <button type="submit" form="brx-cancel" className="btn btn-danger" disabled={busy || !online}>{busy ? 'Đang lưu…' : 'Huỷ lần điều xe'}</button>
      </>}>
      <form id="brx-cancel" onSubmit={save}>
        <p className="small" style={{ marginTop: 0 }}>{[t.driver_name, t.truck_plate].filter(Boolean).join(' · ') || 'Lần điều xe này'} sẽ chuyển sang “Đã huỷ”. Không xoá khỏi lịch sử.</p>
        <Field label="Lý do huỷ"><textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} disabled={busy} /></Field>
        {error && <div style={{ marginTop: 12 }}><ErrorBox>{error}</ErrorBox></div>}
      </form>
    </Dialog>
  )
}
