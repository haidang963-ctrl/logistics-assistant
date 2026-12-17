import { supabase } from './supabase'
import type { ReminderKind, ReminderPriority, ReminderRow, ReminderSource, ReminderStatus } from './database.types'
import { addDays, vnDayStart } from './time'

export type Reminder = ReminderRow

export const KIND_LABEL: Record<ReminderKind, string> = {
  book_truck: 'Đặt xe',
  confirm_supplier: 'Xác nhận nhà vận tải',
  cutoff: 'Cut-off',
  stuffing: 'Hạn đóng hàng',
  container_drop: 'Hạn hạ container',
  empty_return: 'Hạn trả container rỗng',
  delivery: 'Hạn giao hàng',
  free_time: 'Hết miễn phí neo container',
  other: 'Nhắc việc khác',
}
export const KINDS = Object.keys(KIND_LABEL) as ReminderKind[]
/** Short badge text for lists */
export const KIND_SHORT: Record<ReminderKind, string> = {
  book_truck: 'Đặt xe', confirm_supplier: 'Xác nhận NVT', cutoff: 'Cut-off', stuffing: 'Đóng hàng',
  container_drop: 'Hạ cont', empty_return: 'Trả rỗng', delivery: 'Giao hàng', free_time: 'Miễn phí neo', other: 'Khác',
}
export const STATUS_TEXT: Record<ReminderStatus, string> = { open: 'Chưa hoàn thành', done: 'Đã hoàn thành', cancelled: 'Đã huỷ' }
export const PRIORITY_LABEL: Record<ReminderPriority, string> = { low: 'Thấp', normal: 'Bình thường', high: 'Cao' }
export const SOURCE_LABEL: Record<ReminderSource, string> = {
  manual: 'Nhập tay', booking_transport: 'Giờ vận chuyển (booking)', unit_pickup: 'Giờ lấy hàng (xe)', unit_delivery: 'Giờ giao hàng (xe)',
}
/** "Nhắc trước" choices in minutes */
export const BEFORE_OPTIONS: { min: number; label: string }[] = [
  { min: 0, label: 'Đúng hạn' }, { min: 30, label: '30 phút' }, { min: 120, label: '2 giờ' },
  { min: 1440, label: '1 ngày' }, { min: 2880, label: '2 ngày' },
]
export function beforeLabel(min: number | null): string {
  if (min === null) return 'Tự chọn'
  return BEFORE_OPTIONS.find((o) => o.min === min)?.label ?? `${min} phút`
}

export type Tab = 'today' | 'tomorrow' | 'upcoming' | 'overdue' | 'done' | 'cancelled'
export const TABS: { value: Tab; label: string }[] = [
  { value: 'today', label: 'Hôm nay' },
  { value: 'tomorrow', label: 'Ngày mai' },
  { value: 'upcoming', label: 'Sắp tới' },
  { value: 'overdue', label: 'Quá hạn' },
  { value: 'done', label: 'Đã hoàn thành' },
  { value: 'cancelled', label: 'Đã huỷ' },
]

/** "Quá hạn" is computed, never stored: not completed and the deadline has passed */
export const isOverdue = (r: Pick<Reminder, 'status' | 'due_at'>, now = Date.now()) =>
  r.status === 'open' && Date.parse(r.due_at) < now

/** Every reminder belongs to exactly one tab (days in Vietnam time) */
export function tabOf(r: Pick<Reminder, 'status' | 'due_at' | 'remind_at'>, now = Date.now()): Tab {
  if (r.status === 'done') return 'done'
  if (r.status === 'cancelled') return 'cancelled'
  if (isOverdue(r, now)) return 'overdue'
  const today = new Date(now + 7 * 3600_000).toISOString().slice(0, 10) // Vietnam date (UTC+7, no DST)
  const remind = Date.parse(r.remind_at)
  if (remind < Date.parse(vnDayStart(addDays(today, 1)))) return 'today'
  if (remind < Date.parse(vnDayStart(addDays(today, 2)))) return 'tomorrow'
  return 'upcoming'
}

/** Snoozed and the new reminder time is still ahead */
export const isSnoozed = (r: Reminder, now = Date.now()) =>
  r.status === 'open' && r.snooze_count > 0 && Date.parse(r.remind_at) > now

export const remindAtFrom = (dueIso: string, beforeMin: number) => new Date(Date.parse(dueIso) - beforeMin * 60_000).toISOString()

// ---------- Data access ---------------------------------------------------------

export type ReminderItem = Reminder & {
  bookings: { booking_code: string; customer_name: string } | null
  booking_units: { seq: number; container_no: string | null; truck_plate: string | null } | null
  customers: { name: string } | null
}
const SELECT = '*, bookings(booking_code, customer_name), booking_units(seq, container_no, truck_plate), customers(name)'

/** Open reminders (all) + the latest completed / cancelled ones */
export async function loadReminders(orgId: string, closedLimit = 300): Promise<ReminderItem[]> {
  const [open, done, cancelled] = await Promise.all([
    supabase.from('reminders').select(SELECT).eq('org_id', orgId).eq('status', 'open').order('remind_at').limit(2000),
    supabase.from('reminders').select(SELECT).eq('org_id', orgId).eq('status', 'done').order('completed_at', { ascending: false }).limit(closedLimit),
    supabase.from('reminders').select(SELECT).eq('org_id', orgId).eq('status', 'cancelled').order('cancelled_at', { ascending: false }).limit(closedLimit),
  ])
  for (const r of [open, done, cancelled]) if (r.error) throw r.error
  return [...(open.data ?? []), ...(done.data ?? []), ...(cancelled.data ?? [])] as unknown as ReminderItem[]
}

export async function loadBookingReminders(bookingId: string): Promise<ReminderItem[]> {
  const { data, error } = await supabase.from('reminders').select(SELECT).eq('booking_id', bookingId).order('due_at')
  if (error) throw error
  return (data ?? []) as unknown as ReminderItem[]
}

export async function getReminder(id: string): Promise<ReminderItem> {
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
  const { data, error } = await supabase.from('reminders').insert({ ...d, org_id: orgId }).select().single()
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
  const { data, error } = await supabase.from('audit_logs').select('*').eq('table_name', 'reminders').eq('record_id', id)
    .order('changed_at', { ascending: false }).order('id', { ascending: false }).limit(200)
  if (error) throw error
  return data ?? []
}

export function linkText(r: ReminderItem): string {
  const parts: string[] = []
  if (r.bookings) parts.push(r.bookings.booking_code)
  if (r.booking_units) parts.push(`Xe ${r.booking_units.seq}${r.booking_units.container_no ? ` · ${r.booking_units.container_no}` : ''}`)
  return parts.join(' · ')
}
export const customerText = (r: ReminderItem) => r.customers?.name ?? r.bookings?.customer_name ?? ''
