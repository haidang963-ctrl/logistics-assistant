// Phase 3C (migration 0013): prices on bookings. Giá bán per xe/cont (booking_units.sell_price, visible to members);
// giá mua per xe/cont or per Brotex trip (unit_buy_prices, ONLY owner + allowed, enforced by the database).
// Suggestions only: nothing is filled in automatically.
import { supabase } from './supabase'
import { canSeeBuyPrice, loadRates, lookupRates, norm, rateState, type SupplierRate } from './rates'
import { quoteState } from './quotes'
import { vnToday } from './time'

export interface UnitBuyPrice { id: string; unit_id: string; trip_id: string | null; buy_price: number | null; version: number }

const notMigrated = (e: { code?: string; message?: string }) =>
  e.code === 'PGRST205' || e.code === 'PGRST202' || e.code === '42P01' || e.code === '42703' || e.code === 'PGRST200'
  || /unit_buy_prices|set_unit_buy_price|customer_quote|can_see_buy_price|sell_price/.test(e.message ?? '')
export const PRICES_NOT_MIGRATED = 'Cơ sở dữ liệu chưa có phần giá theo xe (cần chạy migration 0013).'

/** Buy prices of one booking. Empty when not allowed (RLS) or not migrated. */
export async function loadUnitBuyPrices(bookingId: string): Promise<UnitBuyPrice[]> {
  const { data, error } = await supabase.from('unit_buy_prices' as never).select('*').eq('booking_id', bookingId)
  if (error) {
    if (notMigrated(error)) return []
    throw error
  }
  return (data ?? []) as unknown as UnitBuyPrice[]
}

/** Can this person see/enter buy prices on bookings? false also when 0011/0013 are not run yet. */
export async function canSeeUnitBuyPrices(orgId: string): Promise<boolean> {
  const ok = await canSeeBuyPrice(orgId).catch(() => null)
  if (!ok) return false
  const { error } = await supabase.from('unit_buy_prices' as never).select('id').limit(1)
  return !error
}

export async function setUnitBuyPrice(unitId: string, tripId: string | null, price: number | null): Promise<void> {
  const { error } = await supabase.rpc('set_unit_buy_price' as never, { p_unit: unitId, p_trip: tripId, p_price: price } as never)
  if (error) throw notMigrated(error) ? new Error(PRICES_NOT_MIGRATED) : error
}

export interface QuotedPrice { price: number; quote_code: string; accepted: boolean }

type QuoteLineRow = { price: number; route_from: string | null; route_to: string | null; vehicle_type: string | null
  customer_quotes: { quote_code: string; customer_name: string; status: 'draft' | 'sent' | 'accepted' | 'rejected' | 'cancelled'; valid_to: string | null; quote_date: string } }

/** Usable quoted lines of one customer (accepted / sent / draft, not expired) */
async function customerQuoteLines(orgId: string, customer: string): Promise<QuoteLineRow[]> {
  const { data, error } = await supabase.from('customer_quote_lines' as never)
    .select('price, route_from, route_to, vehicle_type, customer_quotes!inner(quote_code, customer_name, status, valid_to, quote_date)')
    .eq('org_id', orgId).limit(2000)
  if (error) {
    if (notMigrated(error)) return []
    throw error
  }
  const today = vnToday()
  return ((data ?? []) as unknown as QuoteLineRow[]).filter((r) => {
    const st = quoteState(r.customer_quotes, today)
    return norm(r.customer_quotes.customer_name) === norm(customer) && (st === 'accepted' || st === 'sent' || st === 'draft')
  })
}

export interface KnownRoute { from: string; to: string; type: string; label: string }
/**
 * Routes to pick from in the booking form, so the price suggestion matches exactly:
 * this customer's quoted routes first, then (only for people allowed to see buy prices) carrier price routes.
 */
export async function listKnownRoutes(orgId: string, customer: string): Promise<KnownRoute[]> {
  const out: KnownRoute[] = []
  const seen = new Set<string>()
  const add = (from: string | null, to: string | null, type: string | null, label: string) => {
    const k = [from, to, type].map(norm).join('|')
    if (seen.has(k) || !(from || to)) return
    seen.add(k)
    out.push({ from: from ?? '', to: to ?? '', type: type ?? '', label })
  }
  if (customer.trim()) {
    for (const r of await customerQuoteLines(orgId, customer).catch(() => [])) {
      add(r.route_from, r.route_to, r.vehicle_type, `${[r.route_from, r.route_to].filter(Boolean).join(' → ')}${r.vehicle_type ? ` · ${r.vehicle_type}` : ''} · báo giá ${r.customer_quotes.quote_code}`)
    }
  }
  const allowed = await canSeeBuyPrice(orgId).catch(() => false)
  if (allowed) {
    const today = vnToday()
    for (const r of await loadRates(orgId).catch(() => [] as SupplierRate[])) {
      const st = rateState(r, today)
      if (st !== 'active' && st !== 'expiring') continue
      add(r.route_from, r.route_to, r.vehicle_type, `${[r.route_from, r.route_to].filter(Boolean).join(' → ')}${r.vehicle_type ? ` · ${r.vehicle_type}` : ''} · giá NVT`)
    }
  }
  return out
}

/** Price already quoted to this customer for this route (+ vehicle type when given): accepted quotations first,
 *  then sent / draft ones that are not expired; newest first. Cancelled / rejected / expired are ignored. */
export async function findQuotedPrice(orgId: string, customer: string, from: string, to: string, type: string): Promise<QuotedPrice | null> {
  if (!customer.trim() || !(from.trim() || to.trim())) return null
  const rows = (await customerQuoteLines(orgId, customer)).filter((r) =>
    norm(r.route_from) === norm(from) && norm(r.route_to) === norm(to) && (!type.trim() || !r.vehicle_type || norm(r.vehicle_type) === norm(type))).sort((a, b) => Number(b.customer_quotes.status === 'accepted') - Number(a.customer_quotes.status === 'accepted')
    || b.customer_quotes.quote_date.localeCompare(a.customer_quotes.quote_date) || b.customer_quotes.quote_code.localeCompare(a.customer_quotes.quote_code))
  const r = rows[0]
  return r ? { price: Number(r.price), quote_code: r.customer_quotes.quote_code, accepted: r.customer_quotes.status === 'accepted' } : null
}

/** Cheapest usable carrier price for a route; null when not allowed / none. Rates are cached per page load. */
let ratesCache: { orgId: string; at: number; rates: Promise<SupplierRate[]> } | null = null
export async function cheapestBuy(orgId: string, from: string, to: string, type: string): Promise<SupplierRate | null> {
  if (!(from.trim() || to.trim())) return null
  if (!ratesCache || ratesCache.orgId !== orgId || Date.now() - ratesCache.at > 60_000) {
    ratesCache = { orgId, at: Date.now(), rates: canSeeBuyPrice(orgId).then((ok) => (ok ? loadRates(orgId) : [])).catch(() => []) }
  }
  return lookupRates(await ratesCache.rates, from, to, type).exact[0] ?? null
}
