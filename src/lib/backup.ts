// Phase 4A / 4B: full backup to ONE Excel file (one sheet per table) and restore from that file.
// Layout of every data sheet: row 1 = Vietnamese column name, row 2 (hidden) = "key|type" read back on restore,
// data from row 3. ID columns are hidden. Times DD/MM/YYYY HH:mm (Vietnam), dates DD/MM/YYYY, yes/no "Có"/"Không".
// The file is INTERNAL: it holds buy prices only when the person downloading may see them (database rules decide).
// exceljs is loaded on demand.
import type { Workbook, Worksheet } from 'exceljs'
import { isOffline } from './offlineData'
import { supabase } from './supabase'
import { combineVn, fmtDate, fmtDateTime, parseTime, parseVnDate, vnToday } from './time'

export const BACKUP_MARK = 'SAO LƯU LOGISTICS ASSISTANT'
const INFO = 'Thông tin'

/** optional: bảng có thể chưa có trên database (migration chưa chạy) → sheet trống, không làm hỏng sao lưu */
export interface SheetDef { table: string; label: string; restore: boolean; order?: string; optional?: boolean }
export const SHEETS: SheetDef[] = [
  { table: 'customers', label: 'Khách hàng', restore: true },
  { table: 'suppliers', label: 'Nhà vận tải', restore: true },
  { table: 'locations', label: 'Địa điểm', restore: true },
  { table: 'vehicle_types', label: 'Loại xe', restore: true },
  { table: 'drivers', label: 'Tài xế', restore: true },
  { table: 'bookings', label: 'Booking', restore: true },
  { table: 'booking_units', label: 'Xe - Container', restore: true },
  { table: 'unit_trips', label: 'Lần điều xe (Brotex)', restore: false },
  { table: 'reminders', label: 'Nhắc việc', restore: true },
  { table: 'supplier_rates', label: 'Giá NVT', restore: true },
  { table: 'customer_quotes', label: 'Phiếu báo giá', restore: true },
  { table: 'customer_quote_lines', label: 'Dòng báo giá', restore: true, order: 'quote_id' },
  { table: 'unit_buy_prices', label: 'Giá mua theo xe', restore: true },
  // Kiểm dịch (migration 0017): chỉ sao lưu, chưa khôi phục
  { table: 'quarantine_lots', label: 'Kiểm Dịch Y Tế', restore: false, optional: true },
  // Phí cảng & cược (migration 0018): chỉ sao lưu, chưa khôi phục
  { table: 'port_fees', label: 'Phí cảng & cược', restore: false, optional: true },
]
const HISTORY: SheetDef = { table: 'audit_logs', label: 'Lịch sử thay đổi', restore: false, order: 'id' }

export type ColType = 'ts' | 'date' | 'bool' | 'num' | 'json' | 'text'
const DATE_KEYS = new Set(['booking_date', 'effective_date', 'expiry_date', 'quote_date', 'valid_to', 'id_issued_on', 'license_expires_on', 'filed_on', 'paid_on', 'refunded_on'])

/** Type of a column from its name and the first non-empty value */
export function columnType(key: string, sample: unknown): ColType {
  if (key.endsWith('_at')) return 'ts'
  if (DATE_KEYS.has(key)) return 'date'
  if (typeof sample === 'boolean') return 'bool'
  if (typeof sample === 'number') return 'num'
  if (sample !== null && typeof sample === 'object') return 'json'
  return 'text'
}
/** Column hidden in the sheet (technical ids) */
export const hiddenColumn = (key: string) => key === 'id' || key.endsWith('_id') || key.endsWith('_by') || key === 'assigned_to'
  || key === 'replaced_by' || key === 'copied_from' || key === 'version'

const LABEL: Record<string, string> = {
  name: 'Tên', phone: 'Điện thoại', email: 'Email', address: 'Địa chỉ', tax_code: 'Mã số thuế', notes: 'Ghi chú', active: 'Đang dùng',
  company_name: 'Tên công ty', contact_name: 'Người liên hệ', contact_phone: 'SĐT liên hệ', map_url: 'Vị trí (link bản đồ)', flow: 'Luồng',
  booking_code: 'Mã booking', booking_date: 'Ngày booking', transport_type: 'Loại V/C', customer_name: 'Khách hàng',
  pickup_location: 'Nơi lấy hàng', delivery_location: 'Nơi giao hàng', transport_at: 'Giờ vận chuyển', vehicle_type: 'Loại xe',
  unit_count: 'Số xe', supplier_name: 'Nhà vận tải', status: 'Trạng thái', special_instructions: 'Yêu cầu đặc biệt',
  internal_notes: 'Ghi chú nội bộ', cutoff_at: 'Cut-off', empty_return_at: 'Hạn trả rỗng', order_expiry_at: 'Hết hạn lệnh',
  packing_area: 'Khu vực đóng hàng', seq: 'STT', driver_name: 'Tài xế', driver_phone: 'SĐT tài xế', truck_plate: 'Biển số xe',
  trailer_plate: 'Biển số mooc', container_no: 'Số cont', seal_no: 'Số seal', pickup_at: 'Giờ lấy hàng', delivery_at: 'Giờ giao hàng',
  cont_stage: 'Giai đoạn cont', packed_at: 'Đóng xong lúc', delivered_at: 'Giao xong lúc', inspection: 'Kiểm hoá', sell_price: 'Giá bán',
  starred: 'Dấu sao', need_co: 'Xin CO', need_quarantine: 'Kiểm dịch', transport_type_other: 'Loại hình (gõ tay)',
  trip_no: 'Lần', purpose: 'Mục đích', trip_at: 'Thời điểm', state: 'Tình trạng',
  kind: 'Loại', title: 'Tiêu đề', due_at: 'Deadline', remind_at: 'Thời điểm nhắc', remind_before_min: 'Nhắc trước (phút)',
  source: 'Nguồn', priority: 'Ưu tiên', snooze_count: 'Số lần hoãn', snoozed_at: 'Hoãn lúc', completed_at: 'Hoàn thành lúc',
  cancelled_at: 'Huỷ lúc', cancel_reason: 'Lý do huỷ', unit_removed: 'Xe đã xoá',
  route_from: 'Tuyến từ', route_to: 'Tuyến đến', currency: 'Tiền tệ', base_price: 'Đơn giá', is_current: 'Bản hiện hành',
  version_no: 'Phiên bản', free_waiting_hours: 'Giờ chờ miễn phí', waiting_charge: 'Neo xe', loading_charge: 'Nâng hạ',
  inspection_charge: 'PT kiểm hoá', other_surcharges: 'Phụ thu khác', vat_percent: 'VAT %', vat_included: 'Đã gồm VAT',
  conditions: 'Điều kiện', effective_date: 'Hiệu lực từ', expiry_date: 'Hết hiệu lực', fuel_pct: 'PT xăng dầu %',
  off_route_charge: 'PT hạ trái tuyến', cancelled: 'Đã huỷ', quote_code: 'Số báo giá', quote_date: 'Ngày báo giá',
  valid_to: 'Hiệu lực đến', vat_text: 'VAT', terms: 'Điều khoản', price: 'Giá', buy_price: 'Giá mua',
  id_number: 'Số CCCD', id_issued_on: 'Ngày cấp CCCD', license_no: 'Số GPLX', license_expires_on: 'GPLX hết hạn',
  created_at: 'Tạo lúc', updated_at: 'Sửa lúc', table_name: 'Bảng', record_id: 'ID bản ghi', action: 'Thao tác', field: 'Cột',
  old_value: 'Giá trị cũ', new_value: 'Giá trị mới', changed_at: 'Lúc',
  filed_on: 'Ngày nộp KD', lot_code: 'Mã số lô KD', lot_count: 'Số lô', fee_kd: 'Phí KD (HĐ)', fee_ops: 'Phí DV OPS',
  fee_advance: 'Phí chi hộ', total: 'Tổng', done: 'Xong',
  paid_on: 'Ngày chi', fee_kind: 'Loại phí', place: 'Nơi thu', payer: 'Ai trả', payer_name: 'Tên người trả', fee_name: 'Tên phí khác', amount: 'Số tiền', invoice_no: 'Số HĐ',
  len_m: 'Dài (m)', width_m: 'Rộng (m)', height_m: 'Cao (m)',
  collected: 'Đã thu khách', deposit_state: 'Cược', refunded_on: 'Ngày hoàn',
}
export const labelOf = (key: string) => LABEL[key] ?? key

/** Value written to a cell */
export function cellOut(type: ColType, v: unknown): string | number | null {
  if (v === null || v === undefined) return null
  switch (type) {
    case 'ts': return fmtDateTime(String(v))
    case 'date': return fmtDate(String(v))
    case 'bool': return v ? 'Có' : 'Không'
    case 'num': return Number(v)
    case 'json': return JSON.stringify(v)
    default: return String(v)
  }
}

const pad = (n: number) => String(n).padStart(2, '0')
/** Cell value read back; throws a Vietnamese message when it cannot be understood */
export function cellIn(type: ColType, raw: unknown): unknown {
  if (raw && typeof raw === 'object' && 'richText' in raw) raw = (raw as { richText: { text: string }[] }).richText.map((t) => t.text).join('')
  if (raw && typeof raw === 'object' && 'result' in raw) raw = (raw as { result: unknown }).result
  if (raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) return null
  // Excel may turn typed text into a date: its UTC parts are what the person saw (Vietnam time)
  const asText = raw instanceof Date
    ? `${pad(raw.getUTCDate())}/${pad(raw.getUTCMonth() + 1)}/${raw.getUTCFullYear()} ${pad(raw.getUTCHours())}:${pad(raw.getUTCMinutes())}`
    : String(raw).trim()
  switch (type) {
    case 'ts': {
      const m = /^(\S+)\s+(\d{1,2}:\d{2})(?::\d{2})?$/.exec(asText)
      const d = parseVnDate(m ? m[1] : asText)
      const t = m ? parseTime(m[2]) : '00:00'
      if (!d || !t) throw new Error(`ngày giờ "${asText}" không đúng dạng DD/MM/YYYY HH:mm`)
      return combineVn(d, t)
    }
    case 'date': {
      const d = parseVnDate(asText.split(' ')[0])
      if (!d) throw new Error(`ngày "${asText}" không đúng dạng DD/MM/YYYY`)
      return d
    }
    case 'bool': {
      const s = asText.toLowerCase()
      if (['có', 'co', 'true', '1', 'x'].includes(s)) return true
      if (['không', 'khong', 'false', '0'].includes(s)) return false
      throw new Error(`"${asText}" phải là Có hoặc Không`)
    }
    case 'num': {
      const n = typeof raw === 'number' ? raw : Number(asText.replace(/[\s,]/g, ''))
      if (!Number.isFinite(n)) throw new Error(`"${asText}" không phải là số`)
      return n
    }
    case 'json': try { return JSON.parse(asText) } catch { throw new Error(`"${asText}" không đọc được`) }
    default: return asText
  }
}

// ---------- Backup -------------------------------------------------------------

/** The typed client only knows tables by literal name; backup works on table names given as strings. */
interface AnyQuery extends PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> {
  select(c: string): AnyQuery; eq(k: string, v: unknown): AnyQuery; order(c: string, o?: { ascending?: boolean }): AnyQuery
  range(a: number, b: number): AnyQuery; limit(n: number): AnyQuery; insert(v: object): AnyQuery; in(k: string, v: unknown[]): AnyQuery
}
const from = (t: string) => (supabase as unknown as { from: (t: string) => AnyQuery }).from(t)

/** Lỗi "bảng chưa có" từ PostgREST (PGRST205) hoặc Postgres (42P01) */
export function isMissingTable(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code
  return code === 'PGRST205' || code === '42P01'
}

async function loadTable(orgId: string, table: string, order: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = []
  for (let start = 0; ; start += 1000) {
    const { data, error } = await from(table).select('*').eq('org_id', orgId).order(order).order('id').range(start, start + 999)
    if (error) throw error
    out.push(...((data ?? []) as Record<string, unknown>[]))
    if (!data || data.length < 1000) return out
  }
}

export function writeSheet(wb: Workbook, def: SheetDef, rows: Record<string, unknown>[]) {
  const keys: string[] = ['id']
  for (const r of rows) for (const k of Object.keys(r)) if (!keys.includes(k)) keys.push(k)
  const types = keys.map((k) => columnType(k, rows.find((r) => r[k] !== null && r[k] !== undefined)?.[k] ?? null))
  const ws = wb.addWorksheet(def.label, { views: [{ state: 'frozen', ySplit: 2 }] })
  ws.addRow(keys.map(labelOf))
  ws.addRow(keys.map((k, i) => `${k}|${types[i]}`))
  for (const r of rows) ws.addRow(keys.map((k, i) => cellOut(types[i], r[k])))
  ws.getRow(1).font = { bold: true }
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF4' } }
  ws.getRow(2).hidden = true
  keys.forEach((k, i) => {
    const col = ws.getColumn(i + 1)
    col.width = types[i] === 'ts' ? 17 : types[i] === 'date' ? 12 : Math.min(40, Math.max(10, labelOf(k).length + 2))
    if (hiddenColumn(k)) col.hidden = true
  })
}

export const backupFileName = () => {
  const now = new Date(Date.now() + 7 * 3600e3).toISOString()
  return `sao-luu-logistics-${now.slice(0, 10).replaceAll('-', '')}-${now.slice(11, 16).replace(':', '')}.xlsx`
}

/** Builds the backup workbook, starts the download and records it in "Lịch sử xuất file". */
export async function downloadBackup(o: { orgId: string; orgName: string; userEmail: string; withHistory: boolean; reason?: string },
  progress?: (s: string) => void): Promise<{ fileName: string; rows: number }> {
  // Bản sao trên máy không đủ mọi bảng: không tạo file sao lưu thiếu
  if (isOffline()) throw new Error('Đang mất mạng: file sao lưu toàn bộ chỉ tải được khi có mạng, để không bị thiếu dữ liệu.')
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Logistics Assistant'
  const info = wb.addWorksheet(INFO)
  const defs = o.withHistory ? [...SHEETS, HISTORY] : SHEETS
  const counts: Record<string, number> = {}
  const data: [SheetDef, Record<string, unknown>[]][] = []
  for (const def of defs) {
    progress?.(`Đang đọc: ${def.label}…`)
    let rows: Record<string, unknown>[]
    try {
      rows = await loadTable(o.orgId, def.table, def.order ?? 'created_at')
    } catch (e) {
      if (!def.optional || !isMissingTable(e)) throw e
      rows = [] // bảng chưa có (chưa chạy migration)
    }
    counts[def.label] = rows.length
    data.push([def, rows])
  }
  const fileName = backupFileName()
  info.addRows([
    ['Loại file', BACKUP_MARK], ['Phiên bản', 1], ['Tổ chức', o.orgName], ['org_id', o.orgId],
    ['Sao lưu lúc', fmtDateTime(new Date().toISOString())], ['Người tải', o.userEmail],
    ['Kèm lịch sử thay đổi', o.withHistory ? 'Có' : 'Không'], ...(o.reason ? [['Lý do', o.reason]] : []), [],
    ['Sheet', 'Số dòng'], ...defs.map((d) => [d.label, counts[d.label]]), [],
    ['Lưu ý', 'File nội bộ. Không gửi cho khách. Không sửa dòng 2 (ẩn) và cột ID (ẩn) nếu muốn khôi phục.'],
  ])
  info.getColumn(1).width = 24
  info.getColumn(2).width = 60
  info.getColumn(1).font = { bold: true }
  for (const [def, rows] of data) writeSheet(wb, def, rows)
  progress?.('Đang tạo file…')
  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  const total = Object.values(counts).reduce((s, n) => s + n, 0)
  const { data: u } = await supabase.auth.getUser()
  await from('export_history').insert({
    org_id: o.orgId, user_id: u.user?.id, file_name: fileName, file_type: 'xlsx', scope: o.reason ? 'auto_backup_before_restore' : 'full_backup',
    scope_detail: { sheets: counts, history: o.withHistory }, record_count: total, status: 'success',
  })
  window.dispatchEvent(new Event('la-backup')) // dòng nhắc và menu cập nhật ngay
  return { fileName, rows: total }
}

// ---------- Read a backup file ----------------------------------------------------

export interface ParsedBackup {
  orgId: string
  orgName: string
  savedAt: string
  data: Record<string, Record<string, unknown>[]>
  sheets: { label: string; rows: number }[]
  errors: { sheet: string; row: number | null; message: string }[]
}

/** Reads every restorable sheet of one worksheet set; pure apart from exceljs objects (unit tested) */
export function readSheet(ws: Worksheet, label: string, errors: ParsedBackup['errors']): Record<string, unknown>[] {
  const spec = (ws.getRow(2).values as unknown[]).slice(1).map((v) => String(v ?? ''))
  const cols = spec.map((s) => { const [key, type] = s.split('|'); return { key, type: (type || 'text') as ColType } })
  if (!cols.length || cols[0].key !== 'id') {
    errors.push({ sheet: label, row: 2, message: 'Thiếu dòng 2 (ẩn) chứa tên cột: file không phải file sao lưu của app hoặc đã bị sửa.' })
    return []
  }
  const out: Record<string, unknown>[] = []
  const seen = new Set<string>()
  for (let n = 3; n <= ws.rowCount; n++) {
    const row = ws.getRow(n)
    if (!row.hasValues) continue
    const obj: Record<string, unknown> = { _row: n }
    let ok = true
    cols.forEach((c, i) => {
      if (!c.key) return
      try { obj[c.key] = cellIn(c.type, row.getCell(i + 1).value) }
      catch (e) { ok = false; errors.push({ sheet: label, row: n, message: `cột "${labelOf(c.key)}": ${(e as Error).message}` }) }
    })
    const id = String(obj.id ?? '')
    if (!/^[0-9a-f-]{36}$/i.test(id)) { errors.push({ sheet: label, row: n, message: 'thiếu hoặc sai ID (cột ẩn)' }); continue }
    if (seen.has(id)) { errors.push({ sheet: label, row: n, message: 'ID bị trùng trong sheet' }); continue }
    seen.add(id)
    if (ok) out.push(obj)
  }
  return out
}

export async function readBackupFile(file: File): Promise<ParsedBackup> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await file.arrayBuffer())
  const info = wb.getWorksheet(INFO)
  const infoMap = new Map<string, string>()
  info?.eachRow((r) => { infoMap.set(String(r.getCell(1).value ?? ''), String(r.getCell(2).value ?? '')) })
  if (infoMap.get('Loại file') !== BACKUP_MARK) throw new Error('Đây không phải file sao lưu của Logistics Assistant (thiếu sheet "Thông tin").')
  const errors: ParsedBackup['errors'] = []
  const data: ParsedBackup['data'] = { file_name: file.name } as unknown as ParsedBackup['data']
  const sheets: ParsedBackup['sheets'] = []
  for (const def of SHEETS.filter((s) => s.restore)) {
    const ws = wb.getWorksheet(def.label)
    if (!ws) continue // a missing sheet is left untouched by the restore
    const rows = readSheet(ws, def.label, errors)
    data[def.table] = rows
    sheets.push({ label: def.label, rows: rows.length })
  }
  // Booking codes must be unique
  const codes = new Map<string, number>()
  for (const b of data.bookings ?? []) {
    const c = String(b.booking_code ?? '').trim().toLowerCase()
    if (!c) continue
    if (codes.has(c)) errors.push({ sheet: 'Booking', row: b._row as number, message: `mã booking trùng với dòng ${codes.get(c)}` })
    else codes.set(c, b._row as number)
  }
  return { orgId: infoMap.get('org_id') ?? '', orgName: infoMap.get('Tổ chức') ?? '', savedAt: infoMap.get('Sao lưu lúc') ?? '', data, sheets, errors }
}

// ---------- Restore ---------------------------------------------------------------

export type RestoreMode = 'merge' | 'full'
export interface RestoreTable { table: string; label: string; rows: number; insert: number; update: number; keep: number; skip: number; off: number }
export interface RestoreResult { mode: RestoreMode; dry_run: boolean; tables: RestoreTable[]; errors: { sheet: string; row: number | null; message: string }[] }

export async function runRestore(orgId: string, mode: RestoreMode, data: ParsedBackup['data'], dryRun: boolean): Promise<RestoreResult> {
  const { data: res, error } = await supabase.rpc('restore_backup' as never, { p_org: orgId, p_mode: mode, p_data: data, p_dry_run: dryRun } as never)
  if (error) throw error
  return res as unknown as RestoreResult
}

export interface ExportHistoryRow { id: string; file_name: string; scope: string; record_count: number | null; status: string; created_at: string; user_id: string | null }
export async function loadExportHistory(orgId: string): Promise<ExportHistoryRow[]> {
  const { data, error } = await from('export_history').select('id, file_name, scope, record_count, status, created_at, user_id')
    .eq('org_id', orgId).order('created_at', { ascending: false }).limit(20)
  if (error) throw error
  return (data ?? []) as unknown as ExportHistoryRow[]
}
/** Lần sao lưu (file Excel toàn bộ) gần nhất của tổ chức, null nếu chưa có */
export async function lastBackupAt(orgId: string): Promise<string | null> {
  const { data, error } = await from('export_history').select('created_at').eq('org_id', orgId).eq('status', 'success')
    .in('scope', ['full_backup', 'auto_backup_before_restore']).order('created_at', { ascending: false }).limit(1)
  if (error) throw error
  return ((data ?? []) as unknown as { created_at: string }[])[0]?.created_at ?? null
}
/** Nhắc sao lưu khi quá 7 ngày (Dang 21/12) */
export const BACKUP_EVERY_DAYS = 7
export function backupDue(last: string | null, now = Date.now()): number | null {
  if (!last) return Infinity
  const days = Math.floor((now - Date.parse(last)) / 864e5)
  return days >= BACKUP_EVERY_DAYS ? days : null
}
export const SCOPE_LABEL: Record<string, string> = {
  full_backup: 'Sao lưu', auto_backup_before_restore: 'Tự sao lưu trước khôi phục', restore_merge: 'Khôi phục (gộp)',
  restore_full: 'Khôi phục (toàn bộ)', bookings_filtered: 'Excel booking',
}
export const today = vnToday
