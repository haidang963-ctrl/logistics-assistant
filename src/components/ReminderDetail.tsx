import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { DateTimeInput } from './DateTimeInputs'
import Icon from './Icon'
import ReminderForm from './ReminderForm'
import { useToast } from './toast'
import { Dialog, ErrorBox, Field, InfoGrid, Loading } from './ui'
import { useAuth, useOrg } from '../lib/auth'
import type { AuditLogRow } from '../lib/database.types'
import { useNotifications } from '../lib/notifications'
import {
  KIND_LABEL, PRIORITY_LABEL, draftOf, SOURCE_LABEL, STATUS_TEXT, beforeLabel, customerText, getReminder, getReminderHistory, isOverdue,
  isSnoozed, linkText, loadMembers, remindAfterDeadlineChange, setReminderStatus, snoozeReminder, updateReminder, type Member, type Reminder,
  type ReminderItem, NO_DEADLINE, noDeadline,
} from '../lib/reminders'
import { errorText, supabase } from '../lib/supabase'
import { addDays, fmtDateTime, vnToday } from '../lib/time'

/** Can the signed-in user change this reminder? (same rule as the database RLS) */
export function useCanAct() {
  const org = useOrg()
  const me = useAuth().session?.user.id
  return (r: Reminder) => org.isAdmin || (org.canEdit && (r.created_by === me || r.assigned_to === me))
}

/** Status pill: Quá hạn / Đã hoãn are computed labels, not statuses */
export function ReminderBadges({ r }: { r: Reminder }) {
  return (
    <span className="r-badges">
      {r.status !== 'open' && <span className={`rb rb-${r.status}`}>{STATUS_TEXT[r.status]}</span>}
      {isOverdue(r) && <span className="rb rb-overdue">Quá hạn</span>}
      {noDeadline(r) && <span className="rb rb-nodeadline">{NO_DEADLINE}</span>}
      {isSnoozed(r) && <span className="rb rb-snoozed">Đã hoãn đến {fmtDateTime(r.remind_at)}</span>}
      {r.priority === 'high' && r.status === 'open' && <span className="rb rb-high">Ưu tiên cao</span>}
    </span>
  )
}

/** Complete with a 6-second "Hoàn tác" */
export function useComplete(after: () => void) {
  const toast = useToast()
  const { refresh } = useNotifications()
  return async (r: Reminder) => {
    try {
      const done = await setReminderStatus(r, 'done')
      after()
      void refresh()
      toast('Đã hoàn thành nhắc việc.', 'success', {
        label: 'Hoàn tác',
        onClick: () => { setReminderStatus(done, 'open').then(() => { after(); void refresh() }).catch((e) => toast(errorText(e), 'error')) },
      })
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
}

const FIELD: Record<string, string> = {
  title: 'Tiêu đề', kind: 'Loại', notes: 'Nội dung', due_at: 'Deadline', remind_at: 'Thời điểm nhắc', status: 'Trạng thái',
  priority: 'Ưu tiên', assigned_to: 'Người phụ trách', booking_id: 'Shipment', unit_id: 'Xe/container', customer_id: 'Khách hàng',
  cancel_reason: 'Lý do huỷ', unit_removed: 'Xe đã bị xoá khỏi shipment',
}

export default function ReminderDetail({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast()
  const canAct = useCanAct()
  const { refresh, tick } = useNotifications()
  const [r, setR] = useState<ReminderItem | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [history, setHistory] = useState<AuditLogRow[]>([])
  const [linkedTime, setLinkedTime] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'view' | 'edit' | 'snooze' | 'cancel'>('view')
  const [busy, setBusy] = useState(false)
  const org = useOrg()

  const load = useCallback(async () => {
    try {
      const x = await getReminder(id, org.orgId)
      setR(x)
      setHistory(await getReminderHistory(id) as AuditLogRow[])
      // Current booking / unit time for a deadline taken from it (warn when it changed)
      let t: string | null = null
      if (x.source === 'booking_transport' && x.booking_id)
        t = (await supabase.from('bookings').select('transport_at').eq('id', x.booking_id).single()).data?.transport_at ?? null
      if ((x.source === 'unit_pickup' || x.source === 'unit_delivery') && x.unit_id) {
        const u = (await supabase.from('booking_units').select('pickup_at, delivery_at').eq('id', x.unit_id).single()).data
        t = (x.source === 'unit_pickup' ? u?.pickup_at : u?.delivery_at) ?? null
      }
      setLinkedTime(t)
    } catch (e) {
      setError(errorText(e))
    }
  }, [id, org.orgId])
  useEffect(() => { void load() }, [load, tick])
  useEffect(() => { loadMembers(org.orgId).then(setMembers).catch(() => {}) }, [org.orgId])

  const name = (uid: string | null) => (uid && members.find((m) => m.id === uid)?.name) || '—'
  const changed = () => { void load(); onChanged(); void refresh() }
  const complete = useComplete(changed)

  async function act(fn: () => Promise<unknown>, msg: string) {
    if (busy) return
    setBusy(true)
    try {
      await fn()
      toast(msg)
      setMode('view')
      changed()
    } catch (e) {
      toast(errorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  if (!r) return <Dialog title="Nhắc việc" onClose={onClose}>{error ? <ErrorBox>{error}</ErrorBox> : <Loading />}</Dialog>
  if (mode === 'edit')
    return <ReminderForm existing={r} onClose={() => setMode('view')}
      onSaved={(c) => { toast(c ? 'Đã lưu lên máy chủ.' : 'Không có thay đổi.'); setMode('view'); if (c) changed() }} />
  if (mode === 'snooze')
    return <SnoozeDialog r={r} busy={busy} onClose={() => setMode('view')}
      onSnooze={(until) => act(() => snoozeReminder(r, until), `Đã hoãn, sẽ nhắc lại lúc ${fmtDateTime(until)}.`)} />
  if (mode === 'cancel')
    return <CancelDialog busy={busy} onClose={() => setMode('view')}
      onCancel={(reason) => act(() => setReminderStatus(r, 'cancelled', reason), 'Đã huỷ nhắc việc.')} />

  const allowed = canAct(r)
  const timeChanged = linkedTime && r.due_at !== null && Date.parse(linkedTime) !== Date.parse(r.due_at)
  const snoozeIds = new Set(history.filter((h) => h.field === 'snooze_count').map((h) => h.changed_at))
  const rows = history.filter((h) => h.action === 'INSERT' || (h.field && h.field in FIELD))

  return (
    <Dialog title={r.title} onClose={onClose}
      footer={allowed ? (r.status === 'open' ? (
        <div className="r-actions">
          <button className="btn btn-primary" onClick={() => complete(r)} disabled={busy}><Icon name="check" size={16} /> Hoàn thành</button>
          {r.due_at !== null && <button className="btn" onClick={() => setMode('snooze')} disabled={busy}><Icon name="snooze" size={16} /> Hoãn</button>}
          <button className="btn" onClick={() => setMode('edit')} disabled={busy}><Icon name="edit" size={16} /> Sửa</button>
          <button className="btn btn-danger" onClick={() => setMode('cancel')} disabled={busy}>Huỷ</button>
        </div>
      ) : (
        <button className="btn" disabled={busy} onClick={() => act(() => setReminderStatus(r, 'open'), 'Đã mở lại nhắc việc.')}>Mở lại</button>
      )) : <span className="muted small">Bạn chỉ xem được nhắc việc này (không phải người tạo hoặc người phụ trách).</span>}>
      <div className="r-detail">
        <ReminderBadges r={r} />
        {r.unit_removed && !r.unit_id && (
          <div className="status-note warn" role="status" data-testid="unit-removed-note">
            <Icon name="alert" size={16} />
            <span>Nhắc việc này được tạo cho <strong>{r.unit_removed}</strong>, nhưng xe này đã bị xoá khỏi shipment. Nhắc việc vẫn được giữ và nay thuộc cả shipment. {allowed && r.status === 'open' ? 'Bấm "Sửa" để chọn lại xe nếu cần.' : ''}</span>
          </div>
        )}
        {noDeadline(r) && (
          <div className="status-note" role="status" data-testid="no-deadline-note">
            <Icon name="alert" size={16} />
            <span>Nhắc việc cũ này chưa có Deadline nên không bị tính quá hạn và chưa được nhắc. {allowed ? 'Bấm "Sửa" để đặt Deadline.' : ''}</span>
          </div>
        )}
        {timeChanged && (
          <div className="status-note warn" role="status">
            <Icon name="alert" size={16} />
            <span>{SOURCE_LABEL[r.source]} đã đổi thành <strong>{fmtDateTime(linkedTime)}</strong>. Deadline không tự đổi theo.</span>
            {allowed && r.status === 'open' && (
              <button className="btn btn-sm" disabled={busy} onClick={() => act(() => updateReminder(r, {
                ...draftOf(r), due_at: linkedTime!, remind_at: remindAfterDeadlineChange(r, linkedTime!),
              }), 'Đã cập nhật Deadline theo giờ mới.')}>Cập nhật theo giờ mới</button>
            )}
          </div>
        )}
        <InfoGrid items={[
          { label: 'Loại', value: KIND_LABEL[r.kind] },
          { label: 'Trạng thái', value: isOverdue(r) ? 'Chưa hoàn thành · Quá hạn' : STATUS_TEXT[r.status] },
          { label: 'Deadline', value: r.due_at ? <strong className={isOverdue(r) ? 'danger-text' : ''}>{fmtDateTime(r.due_at)}</strong> : <span className="muted">{NO_DEADLINE}</span> },
          { label: 'Thời điểm nhắc', value: r.remind_at === null ? '' : `${fmtDateTime(r.remind_at)}${r.remind_before_min !== null && !r.snooze_count ? ` (trước ${beforeLabel(r.remind_before_min).toLowerCase()})` : ''}` },
          { label: 'Shipment / xe', value: r.booking_id ? <Link to={`/bookings/${r.booking_id}`} onClick={onClose}>{linkText(r)}</Link> : '' },
          { label: 'Khách hàng', value: customerText(r) },
          { label: 'Người phụ trách', value: name(r.assigned_to) },
          { label: 'Ưu tiên', value: PRIORITY_LABEL[r.priority] },
          { label: 'Người tạo', value: `${name(r.created_by)} · ${fmtDateTime(r.created_at)}` },
          ...(r.completed_at ? [{ label: 'Hoàn thành', value: `${name(r.completed_by)} · ${fmtDateTime(r.completed_at)}` }] : []),
          ...(r.cancelled_at ? [{ label: 'Đã huỷ', value: `${name(r.cancelled_by)} · ${fmtDateTime(r.cancelled_at)}${r.cancel_reason ? ` · ${r.cancel_reason}` : ''}` }] : []),
          ...(r.snooze_count ? [{ label: 'Đã hoãn', value: `${r.snooze_count} lần` }] : []),
          ...(r.notes ? [{ label: 'Nội dung', value: <span className="pre">{r.notes}</span>, wide: true }] : []),
        ]} />
        {r.booking_id && (
          <Link to={`/bookings/${r.booking_id}`} className="btn btn-ghost" onClick={onClose}><Icon name="arrow" size={16} /> Mở shipment liên quan</Link>
        )}

        <h3 className="r-h3">Lịch sử</h3>
        <ol className="timeline r-history" data-testid="reminder-history">
          {rows.map((h) => (
            <li key={h.id}>
              <div className="tl-head">{fmtDateTime(h.changed_at)} · {name(h.changed_by)}</div>
              <div className="tl-change"><strong>
                {h.action === 'INSERT' ? 'Tạo nhắc việc'
                  : h.field === 'remind_at' && snoozeIds.has(h.changed_at) ? 'Hoãn nhắc: Thời điểm nhắc' : FIELD[h.field!]}
              </strong></div>
              {h.action === 'UPDATE' && (
                <div className="tl-change small"><span className="tl-old">{show(h.field, h.old_value, name)}</span> → {show(h.field, h.new_value, name)}</div>
              )}
            </li>
          ))}
        </ol>
      </div>
    </Dialog>
  )
}

function show(field: string | null, v: string | null, name: (id: string | null) => string): string {
  if (v === null || v === '') return '(trống)'
  if (field === 'due_at' || field === 'remind_at') return fmtDateTime(v)
  if (field === 'status') return STATUS_TEXT[v as keyof typeof STATUS_TEXT] ?? v
  if (field === 'priority') return PRIORITY_LABEL[v as keyof typeof PRIORITY_LABEL] ?? v
  if (field === 'kind') return KIND_LABEL[v as keyof typeof KIND_LABEL] ?? v
  if (field === 'assigned_to') return name(v)
  if (field?.endsWith('_id')) return 'đã đổi liên kết'
  return v
}

/** Snooze moves the reminder time only. The deadline never changes here. */
function SnoozeDialog({ r, busy, onClose, onSnooze }: { r: Reminder; busy: boolean; onClose: () => void; onSnooze: (until: string) => void }) {
  const [custom, setCustom] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const now = Date.now()
  const options = [
    { label: '1 giờ', at: new Date(now + 3600_000).toISOString() },
    { label: '3 giờ', at: new Date(now + 3 * 3600_000).toISOString() },
    { label: '8:00 sáng mai', at: new Date(`${addDays(vnToday(), 1)}T08:00:00+07:00`).toISOString() },
  ]
  const choose = (at: string) => (r.due_at && Date.parse(at) > Date.parse(r.due_at) ? setPending(at) : onSnooze(at))
  return (
    <Dialog title="Hoãn nhắc việc" onClose={() => !busy && onClose()}
      footer={<button type="button" className="btn" onClick={onClose} disabled={busy}>Đóng</button>}>
      <p className="muted small" style={{ marginTop: 0 }}>
        Chỉ đổi thời điểm nhắc. Deadline giữ nguyên: <strong>{fmtDateTime(r.due_at)}</strong>.
      </p>
      {pending ? (
        <div className="status-note warn">
          <span>Giờ nhắc mới ({fmtDateTime(pending)}) sau Deadline. Việc vẫn hiện Quá hạn khi qua Deadline. Vẫn hoãn?</span>
          <button className="btn btn-sm" onClick={() => setPending(null)} disabled={busy}>Chọn lại</button>
          <button className="btn btn-sm btn-primary" onClick={() => onSnooze(pending)} disabled={busy}>Vẫn hoãn</button>
        </div>
      ) : (
        <>
          <div className="snooze-options">
            {options.map((o) => (
              <button key={o.label} type="button" className="btn" disabled={busy} onClick={() => choose(o.at)}>
                {o.label}<span className="sub">{fmtDateTime(o.at)}</span>
              </button>
            ))}
          </div>
          <Field label="Hoặc chọn giờ">
            <DateTimeInput label="Giờ nhắc lại" value={custom} onChange={setCustom} />
          </Field>
          <button type="button" className="btn btn-primary btn-block" style={{ marginTop: 12 }}
            disabled={busy || !custom || Date.parse(custom) <= Date.now()} onClick={() => custom && choose(custom)}>Hoãn đến giờ đã chọn</button>
        </>
      )}
    </Dialog>
  )
}

function CancelDialog({ busy, onClose, onCancel }: { busy: boolean; onClose: () => void; onCancel: (reason: string) => void }) {
  const [reason, setReason] = useState('')
  return (
    <Dialog title="Huỷ nhắc việc" onClose={() => !busy && onClose()}
      footer={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>Không huỷ</button>
        <button type="button" className="btn btn-danger" onClick={() => onCancel(reason)} disabled={busy}>Huỷ nhắc việc</button>
      </>}>
      <p className="muted small" style={{ marginTop: 0 }}>Nhắc việc được giữ lại trong mục "Đã huỷ" kèm lịch sử, có thể mở lại.</p>
      <Field label="Lý do huỷ (không bắt buộc)">
        <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Dialog>
  )
}
