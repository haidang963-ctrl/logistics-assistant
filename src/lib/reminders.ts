import { supabase } from './supabase'
import type { ReminderKind, ReminderPriority, ReminderRow, ReminderSource, ReminderStatus } from './database.types'
import { isOffline, offlineSpans } from './offlineData'
import { addDays, vnDayStart } from './time'

export type Reminder = ReminderRow

export const KIND_LABEL: Record<ReminderKind, string> = {
  book_truck: 'Đặt xe',
  confirm_supplier: 'Xác nhận nhà vận tải / tài xế',
  cutoff: 'Giao hàng trước cut-off',
  stuffing: 'Hạn đóng hàng',
  container_drop: 'Hạn hạ container',
  empty_return: 'Hạn trả rỗng',
  delivery: 'Hạn giao hàng',
  free_time: 'Hết hạn lệnh / hết miễn phí neo',
  other: 'Nhắc việc khác',
}
export const KINDS = Object.keys(KIND_LABEL) as ReminderKind[]
/** Gói 2A: the only kinds offered for new reminders and shown in "Việc gấp". Old reminders of other kinds stay. */
export const MAIN_KINDS: ReminderKind[] = ['book_truck', 'cutoff', 'empty_return', 'free_time']
/** Short badge text for lists */
export const KIND_SHORT: Record<ReminderKind, string> = {
  book_truck: 'Đặt xe', confirm_supplier: 'Xác nhận NVT', cutoff: 'Cut-off', stuffing: 'Đóng hàng',
  container_drop: 'Hạ cont', empty_return: 'Trả rỗng', delivery: 'Giao hàng', free_time: 'Hết hạn lệnh', other: 'Khác',
}
export const STATUS_TEXT: Record<ReminderStatus, string> = { open: 'Chưa hoàn thành', done: 'Đã hoàn thành', cancelled: 'Đã huỷ' }
export const PRIORITY_LABEL: Record<ReminderPriority, string> = { low: 'Thấp', normal: 'Bình thường', high: 'Cao' }
export const SOURCE_LABEL: Record<ReminderSource, string> = {
  manual: 'Nhập tay', booking_transport: 'Giờ vận chuyển (shipment)', unit_pickup: 'Giờ lấy hàng (xe)', unit_delivery: 'Giờ giao hàng (xe)',
  booking_cutoff: 'Tự động từ mốc cut-off của shipment', booking_empty_return: 'Tự động từ hạn trả rỗng của shipment',
  booking_order_expiry: 'Tự động từ hạn lệnh của shipment',
  unit_cutoff: 'Tự động từ giờ cắt máng của xe', unit_empty_return: 'Tự động từ hạn trả rỗng của xe',
  unit_order_expiry: 'Tự động từ hạn lệnh của xe',
}
/** Gói 2A: fixed "nhắc trước": 1 day (reminder time) + a second notification 2 hours before the deadline */
export const FIXED_BEFORE_MIN = 1440
export const isAutoSource = (s: ReminderSource) =>
  /^(booking|unit)_(cutoff|empty_return|order_expiry)$/.test(s)
/** "Nhắc trước" choices in minutes */
export const BEFORE_OPTIONS: { min: number; label: string }[] = [
  { min: 0, label: 'Đúng hạn' }, { min: 30, label: '30 phút' }, { min: 120, label: '2 giờ' },
  { min: 1440, label: '1 ngày' }, { min: 2880, label: '2 ngày' },
]
export function beforeLabel(min: number | null): string {
  if (min === null) return 'Tự chọn'
  return BEFORE_OPTIONS.find((o) => o.min === min)?.label ?? `${min} phút`
}

export type Tab = 'today' | 'tomorrow' | 'upcoming' | 'overdue' | 'nodeadline' | 'done' | 'cancelled'
export const TABS: { value: Tab; label: string }[] = [
  { value: 'today', label: 'Hôm nay' },
  { value: 'tomorrow', label: 'Ngày mai' },
  { value: 'upcoming', label: 'Sắp tới' },
  { value: 'overdue', label: 'Quá hạn' },
  { value: 'nodeadline', label: 'Chưa thiết lập Deadline' }, // only old reminders; tab shown only when not empty
  { value: 'done', label: 'Đã hoàn thành' },
  { value: 'cancelled', label: 'Đã huỷ' },
]

/** "Quá hạn" is computed, never stored: not completed and the deadline has passed */
export const isOverdue = (r: Pick<Reminder, 'status' | 'due_at'>, now = Date.now()) =>
  r.status === 'open' && r.due_at !== null && Date.parse(r.due_at) < now

/** Deadline for display: old reminders may have none */
export const NO_DEADLINE = 'Chưa thiết lập Deadline'

/** Old reminder (from before Phase 2) that never had a deadline: never overdue, never notified, until one is set */
export const noDeadline = (r: Pick<Reminder, 'status' | 'due_at'>) => r.status === 'open' && r.due_at === null

/** Every reminder belongs to exactly one tab (days in Vietnam time) */
export function tabOf(r: Pick<Reminder, 'status' | 'due_at' | 'remind_at'>, now = Date.now()): Tab {
  if (r.status === 'done') return 'done'
  if (r.status === 'cancelled') return 'cancelled'
  if (r.due_at === null || r.remind_at === null) return 'nodeadline'
  if (isOverdue(r, now)) return 'overdue'
  const today = new Date(now + 7 * 3600_000).toISOString().slice(0, 10) // Vietnam date (UTC+7, no DST)
  const remind = Date.parse(r.remind_at)
  if (remind < Date.parse(vnDayStart(addDays(today, 1)))) return 'today'
  if (remind < Date.parse(vnDayStart(addDays(today, 2)))) return 'tomorrow'
  return 'upcoming'
}

/** Snoozed and the new reminder time is still ahead */
export const isSnoozed = (r: Reminder, now = Date.now()) =>
  r.status === 'open' && r.snooze_count > 0 && r.remind_at !== null && Date.parse(r.remind_at) > now

export const remindAtFrom = (dueIso: string, beforeMin: number) => new Date(Date.parse(dueIso) - beforeMin * 60_000).toISOString()

// ---------- Data access ---------------------------------------------------------

export type ReminderItem = Reminder & {
  bookings: { booking_code: string; customer_name: string } | null
  booking_units: { seq: number; container_no: string | null; truck_plate: string | null } | null
  customers: { name: string } | null
}
const SELECT = '*, bookings(booking_code, customer_name), booking_units(seq, container_no, truck_plate), customers(name)'

/** All open reminders (completed / cancelled ones are paged from the server, see loadClosed) */
export async function loadOpenReminders(orgId: string): Promise<ReminderItem[]> {
  const { data, error } = await supabase.from('reminders').select(SELECT).eq('org_id', orgId).eq('status', 'open').order('remind_at').limit(5000)
  if (error) throw error
  return (data ?? []) as unknown as ReminderItem[]
}

/** Việc đang mở + mọi việc có hạn trong khoảng đã tải sẵn, để xem khi mất mạng */
export async function loadRemindersWide(orgId: string, s = offlineSpans().cal): Promise<ReminderItem[]> {
  const { data, error } = await supabase.from('reminders').select(SELECT).eq('org_id', orgId)
    .or(`status.eq.open,and(due_at.gte.${vnDayStart(s.from)},due_at.lt.${vnDayStart(addDays(s.to, 1))})`).order('due_at', { ascending: false }).limit(5000)
  if (error) throw error
  return (data ?? []) as unknown as ReminderItem[]
}

export interface ReminderFilter { who: string; me: string; kind: string; prio: string; customer: string; bookingQ: string }

/** One page (newest first) of completed or cancelled reminders, filtered on the server, plus the total count */
export async function loadClosed(orgId: string, status: 'done' | 'cancelled', f: ReminderFilter, limit: number):
  Promise<{ rows: ReminderItem[]; count: number }> {
  const q = f.bookingQ.trim()
  if (isOffline()) {
    const who = f.who === 'me' ? f.me : f.who === 'all' ? '' : f.who
    const at = (r: ReminderItem) => (status === 'done' ? r.completed_at : r.cancelled_at) ?? ''
    const all = (await loadRemindersWide(orgId)).filter((r) => r.status === status && (!who || (r.assigned_to ?? r.created_by) === who) && (!f.kind || r.kind === f.kind)
      && (!f.prio || r.priority === f.prio) && (!f.customer || r.customer_id === f.customer) && (!q || !!r.bookings?.booking_code.toLowerCase().includes(q.toLowerCase())))
      .sort((a, b) => at(b).localeCompare(at(a)))
    return { rows: all.slice(0, limit), count: all.length }
  }
  let query = supabase.from('reminders')
    .select(q ? SELECT.replace('bookings(', 'bookings!inner(') : SELECT, { count: 'exact' })
    .eq('org_id', orgId).eq('status', status)
  const owner = f.who === 'me' ? f.me : f.who === 'all' ? '' : f.who
  if (owner) query = query.or(`assigned_to.eq.${owner},and(assigned_to.is.null,created_by.eq.${owner})`)
  if (f.kind) query = query.eq('kind', f.kind as ReminderKind)
  if (f.prio) query = query.eq('priority', f.prio as ReminderPriority)
  if (f.customer) query = query.eq('customer_id', f.customer)
  if (q) query = query.ilike('bookings.booking_code', `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`)
  const { data, error, count } = await query
    .order(status === 'done' ? 'completed_at' : 'cancelled_at', { ascending: false }).order('id')
    .range(0, limit - 1)
  if (error) throw error
  return { rows: (data ?? []) as unknown as ReminderItem[], count: count ?? 0 }
}

/** Open, reminder time from tomorrow up to the end of the 7th day ahead (Vietnam days) — "Sắp tới (7 ngày)" */
export function inNext7Days(r: Pick<Reminder, 'status' | 'due_at' | 'remind_at'>, now = Date.now()): boolean {
  const t = tabOf(r, now)
  if (t !== 'tomorrow' && t !== 'upcoming') return false
  const today = new Date(now + 7 * 3600_000).toISOString().slice(0, 10)
  return Date.parse(r.remind_at!) < Date.parse(vnDayStart(addDays(today, 8)))
}

export async function loadBookingReminders(bookingId: string): Promise<ReminderItem[]> {
  const { data, error } = await supabase.from('reminders').select(SELECT).eq('booking_id', bookingId).order('due_at')
  if (error) throw error
  return (data ?? []) as unknown as ReminderItem[]
}

export async function getReminder(id: string, orgId: string): Promise<ReminderItem> {
  const kept = isOffline() ? (await loadRemindersWide(orgId)).find((r) => r.id === id) : undefined
  if (kept) return kept
  const { data, error } = await supabase.from('reminders').select(SELECT).eq('id', id).single()
  if (error) throw error
  return data as unknown as ReminderItem
}

export type ReminderDraft = Pick<Reminder, 'kind' | 'title' | 'notes' | 'booking_id' | 'unit_id' | 'customer_id' | 'due_at' |
  'remind_at' | 'remind_before_min' | 'source' | 'priority' | 'assigned_to'>

export const draftOf = (r: Reminder): ReminderDraft => ({
  kind: r.kind, title: r.title, notes: r.notes, booking_id: r.booking_id, unit_id: r.unit_id, customer_id: r.customer_id,
  due_at: r.due_at, remind_at: r.remind_at, remind_before_min: r.remind_before_min, source: r.source, priority: r.priority,
  assigned_to: r.assigned_to,
})

export async function createReminder(orgId: string, d: ReminderDraft): Promise<Reminder> {
  if (!d.due_at) throw new Error('Cần nhập Deadline.')
  const { data, error } = await supabase.from('reminders').insert({ ...d, due_at: d.due_at, org_id: orgId }).select().single()
  if (error) throw error
  return data
}

/** Saves only the changed fields, version-checked (a stale form never overwrites newer data) */
export async function updateReminder(r: Reminder, d: ReminderDraft): Promise<Reminder | null> {
  const patch: Partial<Reminder> = {}
  for (const k of Object.keys(d) as (keyof ReminderDraft)[]) {
    const a = r[k], b = d[k]
    const same = a === b || (typeof a === 'string' && typeof b === 'string' && /T\d\d:/.test(a) && Date.parse(a) === Date.parse(b))
    if (!same) (patch as Record<string, unknown>)[k] = b
  }
  if (!Object.keys(patch).length) return null
  const { data, error } = await supabase.from('reminders').update(patch).eq('id', r.id).eq('version', r.version).select()
  if (error) throw error
  if (!data?.length) throw new Error('Nhắc việc vừa được người khác cập nhật, hoặc bạn không có quyền sửa. Hãy tải lại.')
  return data[0]
}

export async function snoozeReminder(r: Reminder, until: string): Promise<Reminder> {
  const { data, error } = await supabase.rpc('snooze_reminder', { p_id: r.id, p_version: r.version, p_until: until })
  if (error) throw error
  return data as Reminder
}

export async function setReminderStatus(r: Reminder, status: ReminderStatus, reason?: string): Promise<Reminder> {
  const { data, error } = await supabase.rpc('set_reminder_status', { p_id: r.id, p_version: r.version, p_status: status, p_reason: reason ?? null })
  if (error) throw error
  return data as Reminder
}

export interface Member { id: string; name: string; role: string }
export async function loadMembers(orgId: string): Promise<Member[]> {
  const { data, error } = await supabase.from('organization_members').select('user_id, role, profiles(full_name, email)').eq('org_id', orgId)
  if (error) throw error
  return (data ?? []).map((m) => {
    const p = (m as unknown as { profiles: { full_name: string | null; email: string | null } | null }).profiles
    return { id: m.user_id, role: m.role, name: p?.full_name || p?.email || '—' }
  }).sort((a, b) => a.name.localeCompare(b.name, 'vi'))
}

export async function getReminderHistory(id: string) {
  if (isOffline()) return [] // không giữ lịch sử thay đổi trên máy
  const { data, error } = await supabase.from('audit_logs').select('*').eq('table_name', 'reminders').eq('record_id', id)
    .order('changed_at', { ascending: false }).order('id', { ascending: false }).limit(200)
  if (error) throw error
  return data ?? []
}

export function linkText(r: ReminderItem): string {
  const parts: string[] = []
  if (r.bookings) parts.push(r.bookings.booking_code)
  if (r.booking_units) parts.push(`Xe ${r.booking_units.seq}${r.booking_units.container_no ? ` · ${r.booking_units.container_no}` : ''}`)
  else if (r.unit_removed) parts.push(`${r.unit_removed} (đã xoá khỏi shipment)`)
  return parts.join(' · ')
}
export const customerText = (r: ReminderItem) => r.customers?.name ?? r.bookings?.customer_name ?? ''

/**
 * Reminder time to keep when only the deadline changes.
 * "Nhắc trước X" (time still = deadline − X) follows the deadline, as the user chose a relative time.
 * A hand-picked or snoozed time is kept as is, unless it would now fall after the new deadline.
 */
export function remindAfterDeadlineChange(r: Pick<Reminder, 'due_at' | 'remind_at' | 'remind_before_min'>, newDue: string): string {
  if (r.due_at === null || r.remind_at === null) return remindAtFrom(newDue, r.remind_before_min ?? 0)
  const relative = r.remind_before_min !== null && remindAtFrom(r.due_at, r.remind_before_min) === new Date(r.remind_at).toISOString()
  if (relative) return remindAtFrom(newDue, r.remind_before_min!)
  if (Date.parse(r.remind_at) <= Date.parse(newDue)) return r.remind_at
  return r.remind_before_min !== null ? remindAtFrom(newDue, r.remind_before_min) : newDue
}
