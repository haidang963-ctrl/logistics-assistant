// Single source of truth for booking fields.
// The form, the list, the Excel export and the Excel import all read from here,
// so adding or renaming a field only needs a change here plus a DB migration.

export type FieldType = 'text' | 'textarea' | 'date' | 'int' | 'decimal' | 'select'

export interface FieldDef {
  key: keyof Booking
  label: string
  type: FieldType
  required?: boolean
  options?: readonly string[]
  width?: number // Excel column width
  inList?: boolean // shown as a column in the bookings list
}

export const STATUSES = ['Pending', 'Confirmed', 'In Transit', 'Delivered', 'Cancelled'] as const
export type Status = (typeof STATUSES)[number]

export interface Booking {
  id: string
  booking_no: string
  booking_date: string
  status: Status
  customer: string
  shipper: string | null
  consignee: string | null
  carrier: string | null
  vessel_voyage: string | null
  pol: string | null
  pod: string | null
  etd: string | null
  eta: string | null
  container_type: string | null
  container_qty: number | null
  container_no: string | null
  commodity: string | null
  gross_weight_kg: number | null
  volume_cbm: number | null
  notes: string | null
  created_at: string
  updated_at: string
}

export type BookingInput = Omit<Booking, 'id' | 'created_at' | 'updated_at'>

export const FIELDS: readonly FieldDef[] = [
  { key: 'booking_no', label: 'Booking No', type: 'text', required: true, width: 16, inList: true },
  { key: 'booking_date', label: 'Booking Date', type: 'date', required: true, width: 13, inList: true },
  { key: 'status', label: 'Status', type: 'select', options: STATUSES, required: true, width: 12, inList: true },
  { key: 'customer', label: 'Customer', type: 'text', required: true, width: 24, inList: true },
  { key: 'shipper', label: 'Shipper', type: 'text', width: 24 },
  { key: 'consignee', label: 'Consignee', type: 'text', width: 24 },
  { key: 'carrier', label: 'Carrier', type: 'text', width: 16, inList: true },
  { key: 'vessel_voyage', label: 'Vessel / Voyage', type: 'text', width: 20 },
  { key: 'pol', label: 'POL', type: 'text', width: 14, inList: true },
  { key: 'pod', label: 'POD', type: 'text', width: 14, inList: true },
  { key: 'etd', label: 'ETD', type: 'date', width: 12, inList: true },
  { key: 'eta', label: 'ETA', type: 'date', width: 12, inList: true },
  { key: 'container_type', label: 'Container Type', type: 'text', width: 14 },
  { key: 'container_qty', label: 'Container Qty', type: 'int', width: 12 },
  { key: 'container_no', label: 'Container No', type: 'text', width: 18 },
  { key: 'commodity', label: 'Commodity', type: 'text', width: 20 },
  { key: 'gross_weight_kg', label: 'Gross Weight (kg)', type: 'decimal', width: 16 },
  { key: 'volume_cbm', label: 'Volume (CBM)', type: 'decimal', width: 13 },
  { key: 'notes', label: 'Notes', type: 'textarea', width: 40 },
]

export function emptyBooking(): BookingInput {
  const today = new Date().toISOString().slice(0, 10)
  const b: Record<string, unknown> = {}
  for (const f of FIELDS) b[f.key] = null
  b.booking_no = ''
  b.customer = ''
  b.booking_date = today
  b.status = 'Pending'
  return b as unknown as BookingInput
}

/** Validate & normalise raw values (from the form or from Excel). Returns errors per field. */
export function normalise(raw: Record<string, unknown>): { value: BookingInput; errors: string[] } {
  const errors: string[] = []
  const out: Record<string, unknown> = {}
  for (const f of FIELDS) {
    let v = raw[f.key]
    if (typeof v === 'string') v = v.trim()
    if (v === '' || v === undefined) v = null

    if (v !== null) {
      switch (f.type) {
        case 'date': {
          const d = toIsoDate(v)
          if (!d) errors.push(`${f.label}: invalid date "${String(v)}"`)
          v = d
          break
        }
        case 'int':
        case 'decimal': {
          const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''))
          if (!Number.isFinite(n) || n < 0 || (f.type === 'int' && !Number.isInteger(n))) {
            errors.push(`${f.label}: invalid number "${String(v)}"`)
            v = null
          } else v = n
          break
        }
        case 'select': {
          const match = f.options?.find((o) => o.toLowerCase() === String(v).toLowerCase())
          if (!match) errors.push(`${f.label}: must be one of ${f.options?.join(', ')}`)
          v = match ?? null
          break
        }
        default:
          v = String(v)
      }
    }
    if (f.required && v === null && !errors.some((e) => e.startsWith(f.label))) {
      errors.push(`${f.label} is required`)
    }
    out[f.key] = v
  }
  return { value: out as unknown as BookingInput, errors }
}

/** Accepts Date, ISO strings, dd/mm/yyyy and Excel serial numbers. Returns yyyy-mm-dd or null. */
export function toIsoDate(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) {
    // ExcelJS returns dates as UTC midnight
    return v.toISOString().slice(0, 10)
  }
  if (typeof v === 'number' && v > 59 && v < 100000) {
    const ms = Math.round((v - 25569) * 86400 * 1000)
    return new Date(ms).toISOString().slice(0, 10)
  }
  const s = String(v).trim()
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s)
  if (m) return valid(+m[1], +m[2], +m[3])
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s) // dd/mm/yyyy
  if (m) return valid(+m[3], +m[2], +m[1])
  return null
}

function valid(y: number, mo: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null
  return dt.toISOString().slice(0, 10)
}

export function formatDate(iso: string | null): string {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}
