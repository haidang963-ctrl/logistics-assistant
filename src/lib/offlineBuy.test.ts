import { afterEach, expect, it, vi } from 'vitest'
let ok = true
vi.mock('./supabase', () => ({ supabase: { rpc: async () => ({ data: ok, error: null }) } }))
import { canSeeBuyPrice } from './rates'

afterEach(() => vi.unstubAllGlobals())
it('mất mạng: nhớ quyền xem giá mua; bị thu quyền thì xoá giá mua đã lưu trên máy', async () => {
  const ls = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => ls.set(k, v), removeItem: (k: string) => ls.delete(k) })
  const base = 'https://a.supabase.co/rest/v1/'
  let kept = ['supplier_rates?select=*', 'unit_buy_prices?select=*', 'bookings?select=*'].map((x) => ({ url: base + x }))
  vi.stubGlobal('caches', { open: async () => ({ keys: async () => kept, delete: async (r: { url: string }) => { kept = kept.filter((x) => x !== r) } }) })
  vi.stubGlobal('navigator', { onLine: false })
  expect(await canSeeBuyPrice('o')).toBe(false) // chưa từng được phép
  vi.stubGlobal('navigator', { onLine: true })
  expect(await canSeeBuyPrice('o')).toBe(true)
  vi.stubGlobal('navigator', { onLine: false })
  expect(await canSeeBuyPrice('o')).toBe(true)
  expect(await canSeeBuyPrice('khac')).toBe(false)
  vi.stubGlobal('navigator', { onLine: true }); ok = false
  expect(await canSeeBuyPrice('o')).toBe(false)
  expect(kept.map((x) => x.url)).toEqual([`${base}bookings?select=*`])
  vi.stubGlobal('navigator', { onLine: false })
  expect(await canSeeBuyPrice('o')).toBe(false)
})
