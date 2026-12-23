import { supabase } from './supabase'
import type { Booking, BookingUnit } from './bookings'
import { addDays, vnDayStart } from './time'

export type BookingLite = Pick<Booking, 'id' | 'booking_code' | 'customer_name' | 'pickup_location' | 'delivery_location' |
  'supplier_name' | 'transport_at' | 'vehicle_type' | 'unit_count' | 'status' | 'transport_type'>

export interface DispatchRow {
  key: string
  booking: BookingLite
  unit: BookingUnit | null // null = booking without any unit yet
  time: string | null
  /** false = the unit has no pickup time yet; `time` is the booking's planned time */
  ownTime: boolean
  /** Number of units of the booking (so a card can say "Xe 2/3") */
  unitTotal: number
}

const BOOKING_COLS = 'id, booking_code, customer_name, pickup_location, delivery_location, supplier_name, transport_at, transport_type, vehicle_type, unit_count, status'

/**
 * Transport assignments between two Vietnam dates (inclusive), one row per unit:
 * - a unit with its own pickup time is listed on that day;
 * - a unit without pickup time follows its booking: it is listed when the booking's transport date is in range
 *   or when another unit of the same booking is in range (so a multi-unit booking never shows only part of its
 *   unscheduled units);
 * - a booking without units is listed by its transport date ("chưa điều xe").
 * Cancelled bookings are left out. Cancelled units of active bookings stay visible with their own status.
 */
export async function loadDispatch(orgId: string, from: string, to: string): Promise<DispatchRow[]> {
  const start = vnDayStart(from)
  const end = vnDayStart(addDays(to, 1))
  const [u, b] = await Promise.all([
    supabase.from('booking_units').select(`*, bookings!inner(${BOOKING_COLS})`).eq('org_id', orgId)
      .gte('pickup_at', start).lt('pickup_at', end).neq('bookings.status', 'Cancelled').order('pickup_at'),
    supabase.from('bookings').select(`${BOOKING_COLS}, booking_units(*)`).eq('org_id', orgId)
      .gte('transport_at', start).lt('transport_at', end).neq('status', 'Cancelled').order('transport_at'),
  ])
  if (u.error) throw u.error
  if (b.error) throw b.error

  const bookings = new Map<string, { booking: BookingLite; units: BookingUnit[] }>()
  for (const x of b.data ?? []) {
    const { booking_units, ...booking } = x as unknown as BookingLite & { booking_units: BookingUnit[] }
    bookings.set(booking.id, { booking, units: booking_units ?? [] })
  }
  const timed = (u.data ?? []).map((x) => {
    const { bookings: booking, ...unit } = x as unknown as BookingUnit & { bookings: BookingLite }
    return { booking, unit: unit as BookingUnit }
  })
  // Bookings reached only through a unit: load their other units too
  const missing = [...new Set(timed.map((t) => t.booking.id).filter((id) => !bookings.has(id)))]
  if (missing.length) {
    const { data, error } = await supabase.from('booking_units').select('*').in('booking_id', missing)
    if (error) throw error
    for (const t of timed) if (!bookings.has(t.booking.id)) bookings.set(t.booking.id, { booking: t.booking, units: [] })
    for (const unit of data ?? []) bookings.get(unit.booking_id)?.units.push(unit)
  }

  const rows: DispatchRow[] = []
  const seen = new Set<string>()
  for (const { booking, unit } of timed) {
    seen.add(unit.id)
    rows.push({ key: unit.id, booking, unit, time: unit.pickup_at, ownTime: true, unitTotal: bookings.get(booking.id)?.units.length ?? 1 })
  }
  for (const { booking, units } of bookings.values()) {
    if (!units.length) rows.push({ key: booking.id, booking, unit: null, time: booking.transport_at, ownTime: false, unitTotal: 0 })
    for (const unit of units)
      if (!unit.pickup_at && !seen.has(unit.id))
        rows.push({ key: unit.id, booking, unit, time: booking.transport_at, ownTime: false, unitTotal: units.length })
  }
  rows.sort((a, z) => (a.time ?? '').localeCompare(z.time ?? '') || a.booking.booking_code.localeCompare(z.booking.booking_code) ||
    (a.unit?.seq ?? 0) - (z.unit?.seq ?? 0))
  return rows
}

export function unitText(u: BookingUnit): string {
  return [u.vehicle_type, u.container_no, u.truck_plate].filter(Boolean).join(' · ') || `Xe #${u.seq}`
}
