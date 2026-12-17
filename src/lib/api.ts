import { supabase } from './supabase'
import type { Booking, BookingInput } from './fields'

const PAGE = 1000

export interface ListFilter {
  search?: string
  status?: string
  from?: string
  to?: string
}

function applyFilter<T extends { or: Function; eq: Function; gte: Function; lte: Function }>(q: T, f: ListFilter): T {
  if (f.search) {
    const s = f.search.replace(/[%,()]/g, ' ').trim()
    if (s)
      q = q.or(
        ['booking_no', 'customer', 'shipper', 'consignee', 'carrier', 'container_no', 'pol', 'pod']
          .map((c) => `${c}.ilike.%${s}%`)
          .join(','),
      )
  }
  if (f.status) q = q.eq('status', f.status)
  if (f.from) q = q.gte('booking_date', f.from)
  if (f.to) q = q.lte('booking_date', f.to)
  return q
}

/** Fetches every matching booking (pages through Supabase's 1000-row limit). */
export async function listBookings(f: ListFilter = {}): Promise<Booking[]> {
  const all: Booking[] = []
  for (let from = 0; ; from += PAGE) {
    let q = supabase
      .from('bookings')
      .select('*')
      .order('booking_date', { ascending: false })
      .order('booking_no', { ascending: true })
      .range(from, from + PAGE - 1)
    q = applyFilter(q, f)
    const { data, error } = await q
    if (error) throw error
    all.push(...(data as Booking[]))
    if (!data || data.length < PAGE) break
  }
  return all
}

export async function getBooking(id: string): Promise<Booking> {
  const { data, error } = await supabase.from('bookings').select('*').eq('id', id).single()
  if (error) throw error
  return data as Booking
}

export async function createBooking(b: BookingInput): Promise<Booking> {
  const { data, error } = await supabase.from('bookings').insert(b).select().single()
  if (error) throw friendly(error)
  return data as Booking
}

export async function updateBooking(id: string, b: BookingInput): Promise<Booking> {
  const { data, error } = await supabase.from('bookings').update(b).eq('id', id).select().single()
  if (error) throw friendly(error)
  return data as Booking
}

export async function deleteBooking(id: string): Promise<void> {
  const { error } = await supabase.from('bookings').delete().eq('id', id)
  if (error) throw error
}

/** Restore from Excel: insert new booking numbers, update existing ones (matched by Booking No). */
export async function upsertBookings(rows: BookingInput[]): Promise<number> {
  let n = 0
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500)
    const { error } = await supabase.from('bookings').upsert(chunk, { onConflict: 'booking_no' })
    if (error) throw friendly(error)
    n += chunk.length
  }
  return n
}

function friendly(e: { code?: string; message: string }): Error {
  if (e.code === '23505') return new Error('This Booking No already exists. Please use a different one.')
  return new Error(e.message)
}
