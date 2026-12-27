import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { DateTimeInput } from './DateTimeInputs'
import Icon from './Icon'
import { Dialog, ErrorBox, Field } from './ui'
import { useAuth, useOrg } from '../lib/auth'
import type { ReminderKind, ReminderPriority, ReminderSource } from '../lib/database.types'
import { useOnline } from '../lib/hooks'
import { loadMaster, type MasterItem } from '../lib/master'
import {
  FIXED_BEFORE_MIN, KIND_LABEL, MAIN_KINDS, PRIORITY_LABEL, SOURCE_LABEL, createReminder, isAutoSource, loadMembers, remindAtFrom, updateReminder,
  type Member, type ReminderDraft, type ReminderItem,
} from '../lib/reminders'
import { errorText, supabase } from '../lib/supabase'
import { fmtDateTime } from '../lib/time'
import { combo } from '../lib/combo'

interface BookingOpt { id: string; booking_code: string; customer_name: string; customer_id: string | null; transport_at: string | null }
interface UnitOpt { id: string; seq: number; container_no: string | null; truck_plate: string | null; pickup_at: string | null; delivery_at: string | null }

export interface ReminderPreset { booking_id?: string | null; unit_id?: string | null; kind?: ReminderKind; due_at?: string | null }

/** Create / edit one reminder. Phone: bottom sheet; desktop: dialog. Saves only after the server confirms. */
export default function ReminderForm({ existing, preset, onClose, onSaved }: {
  existing?: ReminderItem; preset?: ReminderPreset; onClose: () => void; onSaved: (changed: boolean) => void
}) {
  const org = useOrg()
  const me = useAuth().session?.user.id ?? null
  const online = useOnline()
  const [members, setMembers] = useState<Member[]>([])
  const [customers, setCustomers] = useState<MasterItem[]>([])
  const [bookings, setBookings] = useState<BookingOpt[]>([])
  const [units, setUnits] = useState<UnitOpt[]>([])

  const [kind, setKind] = useState<ReminderKind>(existing?.kind ?? preset?.kind ?? 'cutoff')
  const [title, setTitle] = useState(existing?.title ?? '')
  const [titleTouched, setTitleTouched] = useState(!!existing)
  const [bookingId, setBookingId] = useState<string | null>(existing?.booking_id ?? preset?.booking_id ?? null)
  const [bookingText, setBookingText] = useState(existing?.bookings?.booking_code ?? '')
  const [unitId, setUnitId] = useState<string | null>(existing?.unit_id ?? preset?.unit_id ?? null)
  const [customerId, setCustomerId] = useState<string | null>(existing?.customer_id ?? null)
  const [due, setDue] = useState<string | null>(existing?.due_at ?? preset?.due_at ?? null)
  const [source, setSource] = useState<ReminderSource>(existing?.source ?? 'manual')
  // Gói 2A: only 4 kinds for new reminders; an old reminder of another kind keeps (and shows) its kind
  const kinds = existing && !MAIN_KINDS.includes(existing.kind) ? [...MAIN_KINDS, existing.kind] : MAIN_KINDS
  const auto = isAutoSource(source)
  const [assignee, setAssignee] = useState<string | null>(existing?.assigned_to ?? me)
  const [priority, setPriority] = useState<ReminderPriority>(existing?.priority ?? 'normal')
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([
      loadMembers(org.orgId),
      loadMaster(org.orgId, 'customer'),
      supabase.from('bookings').select('id, booking_code, customer_name, customer_id, transport_at').eq('org_id', org.orgId)
        .order('created_at', { ascending: false }).limit(1000),
    ]).then(([m, c, b]) => {
      setMembers(m)
      setCustomers(c)
      setBookings((b.data ?? []) as BookingOpt[])
    }).catch((e) => setError(errorText(e)))
  }, [org.orgId])

  const booking = bookings.find((b) => b.id === bookingId) ?? null
  useEffect(() => {
    if (booking && !bookingText) {
      setBookingText(booking.booking_code)
      // Booking given in advance (from a booking page): take its customer too
      if (!existing && booking.customer_id) setCustomerId((c) => c ?? booking.customer_id)
    }
  }, [booking, bookingText, existing])
  useEffect(() => {
    if (!bookingId) { setUnits([]); return }
    supabase.from('booking_units').select('id, seq, container_no, truck_plate, pickup_at, delivery_at').eq('booking_id', bookingId).order('seq')
      .then(({ data }) => setUnits((data ?? []) as UnitOpt[]))
  }, [bookingId])
  const unit = units.find((u) => u.id === unitId) ?? null

  // Title follows type / booking / unit until the user types their own
  const autoTitle = useMemo(() => kind === 'other' ? '' :
    [KIND_LABEL[kind], booking?.booking_code, unit && (units.length > 1 ? `Xe ${unit.seq}/${units.length}` : unit.container_no)]
      .filter(Boolean).join(' · '), [kind, booking, unit, units.length])
  const shownTitle = titleTouched ? title : autoTitle

  function pickBooking(text: string) {
    setBookingText(text)
    const b = bookings.find((x) => x.booking_code.toLowerCase() === text.trim().toLowerCase())
    if ((b?.id ?? null) !== bookingId) {
      setBookingId(b?.id ?? null)
      setUnitId(null)
      if (b?.customer_id) setCustomerId(b.customer_id)
      if (source !== 'manual') setSource('manual')
    }
  }

  // Deadline shortcuts taken from the booking / unit
  const dueChoices: { source: ReminderSource; label: string; at: string }[] = []
  if (booking?.transport_at) dueChoices.push({ source: 'booking_transport', label: 'Giờ vận chuyển', at: booking.transport_at })
  if (unit?.pickup_at) dueChoices.push({ source: 'unit_pickup', label: `Giờ lấy hàng xe ${unit.seq}`, at: unit.pickup_at })
  if (unit?.delivery_at) dueChoices.push({ source: 'unit_delivery', label: `Giờ giao hàng xe ${unit.seq}`, at: unit.delivery_at })

  // Gói 2A: "nhắc trước" is fixed (1 ngày + 2 giờ), nothing to choose. Editing without changing the deadline keeps
  // the current reminder time (e.g. after a snooze).
  const dueChanged = !existing || existing.due_at === null || !due || Date.parse(existing.due_at) !== Date.parse(due)
  const remindAt = !due ? null : dueChanged ? remindAtFrom(due, FIXED_BEFORE_MIN) : existing!.remind_at
  const before = dueChanged ? FIXED_BEFORE_MIN : existing!.remind_before_min
  const twoHours = due ? remindAtFrom(due, 120) : null

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!online) return setError('Đang mất mạng. Nhắc việc CHƯA được lưu.')
    if (!shownTitle.trim()) return setError('Vui lòng nhập tiêu đề.')
    if (!due) return setError('Vui lòng nhập Deadline (ngày và giờ).')
    if (!remindAt) return setError('Vui lòng chọn thời điểm nhắc.')
    if (Date.parse(remindAt) > Date.parse(due)) return setError('Thời điểm nhắc phải trước hoặc đúng Deadline.')
    if (bookingText.trim() && !bookingId) return setError(`Không tìm thấy shipment "${bookingText.trim()}".`)
    const draft: ReminderDraft = {
      kind, title: shownTitle.trim(), notes: notes.trim() || null, booking_id: bookingId, unit_id: unitId,
      customer_id: customerId, due_at: due, remind_at: remindAt, remind_before_min: before, source, priority, assigned_to: assignee,
    }
    setBusy(true)
    setError('')
    try {
      if (existing) onSaved((await updateReminder(existing, draft)) !== null)
      else { await createReminder(org.orgId, draft); onSaved(true) }
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <Dialog title={existing ? 'Sửa nhắc việc' : 'Nhắc việc mới'} onClose={() => !busy && onClose()}
      footer={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>Huỷ</button>
        <button type="submit" form="reminder-form" className="btn btn-primary" disabled={busy || !online}>
          {busy ? 'Đang lưu…' : existing ? 'Lưu thay đổi' : 'Tạo nhắc việc'}
        </button>
      </>}>
      <form id="reminder-form" onSubmit={save} noValidate>
        <fieldset disabled={busy}>
          <div className="field-label" id="kind-label">Loại nhắc việc</div>
          <div className="kind-grid kind-grid-4" role="radiogroup" aria-labelledby="kind-label">
            {kinds.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'active' : ''}
                onClick={() => setKind(k)} title={KIND_LABEL[k]}>{KIND_LABEL[k]}</button>
            ))}
          </div>

          <div className="form-grid">
            <Field label="Shipment" hint="Không bắt buộc. Gõ mã shipment">
              <input {...combo('reminder-bookings')} value={bookingText} placeholder="HD…" autoCapitalize="characters" autoCorrect="off"
                spellCheck={false} onChange={(e) => pickBooking(e.target.value)} />
            </Field>
            <datalist id="reminder-bookings">
              {bookings.map((b) => <option key={b.id} value={b.booking_code}>{b.customer_name}</option>)}
            </datalist>
            <Field label="Xe / container">
              <select value={unitId ?? ''} onChange={(e) => { setUnitId(e.target.value || null); if (source.startsWith('unit')) setSource('manual') }}
                disabled={!units.length}>
                <option value="">{units.length ? 'Cả shipment' : 'Chọn shipment trước'}</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>Xe {u.seq}/{units.length}{u.container_no ? ` · ${u.container_no}` : ''}{u.truck_plate ? ` · ${u.truck_plate}` : ''}</option>
                ))}
              </select>
            </Field>
            <Field label="Khách hàng" className="span-all">
              <select value={customerId ?? ''} onChange={(e) => setCustomerId(e.target.value || null)}>
                <option value="">— Không gắn khách hàng —</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>

            <Field label="Deadline *" className="span-all"
              hint={auto ? `${SOURCE_LABEL[source]}: đổi ngày trong shipment` : source !== 'manual' ? `Lấy từ: ${dueChoices.find((d) => d.source === source)?.label ?? 'booking'}` : 'Thời hạn phải hoàn thành'}>
              {auto ? <div className="mono" data-testid="auto-deadline">{fmtDateTime(due)}</div>
                : <DateTimeInput label="Deadline" value={due} onChange={(v) => { setDue(v); setSource('manual') }} />}
            </Field>
            {dueChoices.length > 0 && !auto && (
              <div className="chips span-all" aria-label="Lấy deadline từ shipment">
                {dueChoices.map((d) => (
                  <button key={d.source} type="button" className={`chip ${source === d.source ? 'active' : ''}`}
                    onClick={() => { setDue(d.at); setSource(d.source) }}>{d.label}: {fmtDateTime(d.at)}</button>
                ))}
              </div>
            )}

            <p className="small remind-preview span-all" data-testid="remind-preview">
              <Icon name="bell" size={14} /> {!remindAt ? 'Chọn Deadline để tính giờ nhắc'
                : dueChanged ? <>Sẽ nhắc lúc <strong>{fmtDateTime(remindAt)}</strong> (trước 1 ngày) và <strong>{fmtDateTime(twoHours)}</strong> (trước 2 giờ)</>
                : <>Giữ giờ nhắc hiện tại <strong>{fmtDateTime(remindAt)}</strong>{before === FIXED_BEFORE_MIN && <> và nhắc lại lúc <strong>{fmtDateTime(twoHours)}</strong> (trước 2 giờ)</>}</>}
            </p>

            <Field label="Tiêu đề *" className="span-all">
              <input value={shownTitle} onChange={(e) => { setTitleTouched(true); setTitle(e.target.value) }}
                placeholder={kind === 'other' ? 'Ví dụ: Gọi xác nhận chứng từ' : ''} />
            </Field>
            <Field label="Người phụ trách">
              <select value={assignee ?? ''} onChange={(e) => setAssignee(e.target.value || null)}>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === me ? ' (tôi)' : ''}</option>)}
              </select>
            </Field>
            <div>
              <div className="field-label" id="prio-label">Ưu tiên</div>
              <div className="segmented" role="radiogroup" aria-labelledby="prio-label">
                {(['low', 'normal', 'high'] as const).map((p) => (
                  <button key={p} type="button" role="radio" aria-checked={priority === p} className={priority === p ? 'active' : ''}
                    onClick={() => setPriority(p)}>{PRIORITY_LABEL[p]}</button>
                ))}
              </div>
            </div>
            <Field label="Nội dung" className="span-all">
              <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </div>
        </fieldset>
        {error && <div style={{ marginTop: 12 }}><ErrorBox>{error}</ErrorBox></div>}
      </form>
    </Dialog>
  )
}
