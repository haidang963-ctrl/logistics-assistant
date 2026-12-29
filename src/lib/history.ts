// Lịch sử sửa của booking thành từng dòng dễ đọc (dùng ở trang chi tiết điện thoại và thẻ Khác trên laptop).
import { STAGE_LABEL } from './brotex'
import type { AuditLogRow, BookingStatus, ContStage } from './database.types'
import { FIELD_LABEL, STATUS_LABEL, TRANSPORT_LABEL } from './labels'
import { fmtDate, fmtDateTime } from './time'

// Link columns are derived from names; showing them in history would only add noise.
const HIDDEN_FIELDS = new Set(['customer_id', 'supplier_id', 'pickup_location_id', 'delivery_location_id', 'vehicle_type_id', 'seq',
  // nhắc việc: đã có dòng Trạng thái, khỏi lặp
  'completed_by', 'completed_at', 'snoozed_at', 'snooze_count'])
const REMINDER_STATUS: Record<string, string> = { open: 'Đang mở', done: 'Đã xong', cancelled: 'Đã huỷ' }
const YES_NO = new Set(['inspection', 'need_co', 'need_quarantine', 'starred'])

function showValue(field: string | null, v: string | null): string {
  if (v === null || v === '') return '(trống)'
  if (field === 'status' && v in STATUS_LABEL) return STATUS_LABEL[v as BookingStatus]
  if (field === 'status' && v in REMINDER_STATUS) return REMINDER_STATUS[v]
  if (field === 'cont_stage' && v in STAGE_LABEL) return STAGE_LABEL[v as ContStage]
  if (field === 'transport_type' && v in TRANSPORT_LABEL) return TRANSPORT_LABEL[v as keyof typeof TRANSPORT_LABEL]
  if (field && /_at$/.test(field)) return fmtDateTime(v)
  if (field === 'booking_date') return fmtDate(v)
  if (field && YES_NO.has(field)) return v === 'true' ? 'Có' : 'Không'
  return v
}

function deletedUnitLabel(oldJson: string | null): string {
  try {
    const u = oldJson ? JSON.parse(oldJson) : null
    return u ? `Xe/Cont #${u.seq}${u.container_no ? ` (${u.container_no})` : ''}` : 'Xe/Cont'
  } catch {
    return 'Xe/Cont'
  }
}

export interface HistoryRow { id: number; at: string; who: string; what: string; oldV: string | null; newV: string | null }

export function historyRows(h: { logs: AuditLogRow[]; users: Map<string, string> }, units: { id: string; seq: number; container_no: string | null }[]): HistoryRow[] {
  const unitLabel = new Map(units.map((u) => [u.id, `Xe/Cont #${u.seq}${u.container_no ? ` (${u.container_no})` : ''}`]))
  return h.logs
    .filter((l) => !l.field || !HIDDEN_FIELDS.has(l.field))
    .map((l) => {
      const target = l.table_name === 'reminders' ? 'Nhắc việc: ' : l.table_name === 'booking_units' ? (unitLabel.get(l.record_id) ?? deletedUnitLabel(l.old_value)) + ': ' : ''
      const what =
        l.action === 'INSERT' ? (l.table_name === 'bookings' ? 'Tạo shipment' : `${target}Thêm mới`)
        : l.action === 'DELETE' ? `${target}Đã xoá`
        : target + (FIELD_LABEL[l.field ?? ''] ?? l.field)
      return {
        id: l.id, at: l.changed_at, what,
        who: (l.changed_by && h.users.get(l.changed_by)) || '—',
        oldV: l.action === 'UPDATE' ? showValue(l.field, l.old_value) : null,
        newV: l.action === 'UPDATE' ? showValue(l.field, l.new_value) : null,
      }
    })
}
