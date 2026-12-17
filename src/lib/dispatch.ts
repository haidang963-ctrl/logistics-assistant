import { supabase } from './supabase'
import type { Booking, BookingUnit } from './bookings'
import { addDays, vnDayStart } from './time'

export type BookingLite = Pick<Booking, 'id' | 'booking_code' | 'customer_name' | 'pickup_location' | 'delivery_location' |
  'supplier_name' | 'transport_at' | 'vehicle_type' | 'unit_count' | 'status'>

export interface DispatchRow {
  key: string
  booking: BookingLite
  unit: BookingUnit | null // null = booking without any unit yet
  time: string | null
}

const BOOKING_COLS = 'id, booking_code, customer_name, pickup_location, delivery_location, supplier_name, transport_at, vehicle_type, unit_count, status'

/** Transport assignments between two Vietnam dates (inclusive) */
export async function loadDispatch(orgId: string, from: string, to: string): Promise<DispatchRow[]> {
  const start = vnDayStart(from)
  const end = vnDayStart(addDays(to, 1))
  // Units by their own pickup time, plus bookings in range (for units without a time, or no units yet)
  const [u, b] = await Promise.all([
    supabase.from('booking_units').select(`*, bookings!inner(${BOOKING_COLS})`).eq('org_id', orgId)
      .gte('pickup_at', start).lt('pickup_at', end).order('pickup_at'),
    supabase.from('bookings').select(`${BOOKING_COLS}, booking_units(*)`).eq('org_id', orgId)
      .gte('transport_at', start).lt('transport_at', end).neq('status', 'Cancelled').order('transport_at'),
  ])
  if (u.error) throw u.error
  if (b.error) throw b.error

  const rows: DispatchRow[] = []
  const seen = new Set<string>()
  for (const x of u.data ?? []) {
    const { bookings, ...unit } = x as unknown as BookingUnit & { bookings: BookingLite }
    seen.add(unit.id)
    rows.push({ key: unit.id, booking: bookings, unit, time: unit.pickup_at })
  }
  for (const x of b.data ?? []) {
    const { booking_units, ...booking } = x as unknown as BookingLite & { booking_units: BookingUnit[] }
    const units = booking_units ?? []
    if (!units.length) rows.push({ key: booking.id, booking, unit: null, time: booking.transport_at })
    for (const unit of units)
      if (!unit.pickup_at && !seen.has(unit.id)) rows.push({ key: unit.id, booking, unit, time: booking.transport_at })
  }
  rows.sort((a, z) => (a.time ?? '').localeCompare(z.time ?? '') || a.booking.booking_code.localeCompare(z.booking.booking_code) ||
    (a.unit?.seq ?? 0) - (z.unit?.seq ?? 0))
  return rows
}

export function unitText(u: BookingUnit): string {
  return [u.vehicle_type, u.container_no, u.truck_plate].filter(Boolean).join(' · ') || `Xe #${u.seq}`
}
