import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { SHEETS, backupDue, cellIn, cellOut, columnType, readSheet, writeSheet } from './backup'

describe('backup cells (Vietnam time, readable, read back)', () => {
  it('column types', () => {
    expect(columnType('pickup_at', null)).toBe('ts')
    expect(columnType('quote_date', '2026-12-19')).toBe('date')
    expect(columnType('active', true)).toBe('bool')
    expect(columnType('price', 3000000)).toBe('num')
    expect(columnType('name', 'x')).toBe('text')
  })
  it('write → read', () => {
    expect(cellOut('ts', '2026-12-18T16:30:00Z')).toBe('18/12/2026 23:30')
    expect(cellIn('ts', '18/12/2026 23:30')).toBe('2026-12-18T16:30:00.000Z')
    expect(cellIn('ts', '19/12/2026 00:30:15')).toBe('2026-12-18T17:30:00.000Z')
    expect(cellIn('ts', new Date(Date.UTC(2026, 11, 18, 23, 30)))).toBe('2026-12-18T16:30:00.000Z') // Excel turned it into a date
    expect(cellIn('date', cellOut('date', '2027-02-28'))).toBe('2027-02-28')
    expect(cellIn('bool', cellOut('bool', false))).toBe(false)
    expect(cellIn('num', '3,000,000')).toBe(3000000)
    expect(cellIn('text', '  ')).toBe(null)
    expect(() => cellIn('ts', '31/02/2026 10:00')).toThrow(/DD\/MM\/YYYY HH:mm/)
    expect(() => cellIn('bool', 'maybe')).toThrow(/Có hoặc Không/)
  })
  it('a sheet comes back the same (times to the minute), with errors per row', async () => {
    const rows = [
      { id: crypto.randomUUID(), name: '[TEST] KH', active: true, pickup_at: '2026-12-19T01:05:00+00:00', price: 12.5, notes: null },
      { id: crypto.randomUUID(), name: 'B', active: false, pickup_at: null, price: 0, notes: 'x' },
    ]
    const wb = new ExcelJS.Workbook()
    writeSheet(wb, SHEETS[0], rows)
    const back = new ExcelJS.Workbook()
    await back.xlsx.load(await wb.xlsx.writeBuffer())
    const errors: { sheet: string; row: number | null; message: string }[] = []
    const read = readSheet(back.getWorksheet('Khách hàng')!, 'Khách hàng', errors)
    expect(errors).toEqual([])
    expect(read).toEqual([
      { _row: 3, ...rows[0], pickup_at: '2026-12-19T01:05:00.000Z' },
      { _row: 4, ...rows[1] },
    ])
    const ws = back.getWorksheet('Khách hàng')!
    ws.getRow(3).getCell(4).value = '32/12/2026 10:00'
    ws.getRow(4).getCell(1).value = ws.getRow(3).getCell(1).value
    const errs: typeof errors = []
    expect(readSheet(ws, 'Khách hàng', errs).length).toBe(0)
    expect(errs.map((e) => e.row)).toEqual([3, 4])
  })
})

// Round trip against the local test database (PostgREST), only when API is set: every sheet of a real backup,
// written to Excel and read back, must restore with no error and no change (preview, Toàn bộ).
const API = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.API
describe.skipIf(!API)('backup → Excel → restore preview against PostgREST', () => {
  it('no error, no change', async () => {
    const url64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const b64 = (o: object) => url64(new TextEncoder().encode(JSON.stringify(o)))
    const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: '11111111-1111-1111-1111-111111111111', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600 })}`
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('test-secret-test-secret-test-secret-123456'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const tok = `${body}.${url64(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))))}`
    const get = async (p: string) => (await fetch(`${API}${p}`, { headers: { Authorization: `Bearer ${tok}` } })).json()
    const [{ org_id: org }] = await get('/organization_members?select=org_id&user_id=eq.11111111-1111-1111-1111-111111111111')
    const wb = new ExcelJS.Workbook()
    for (const s of SHEETS) writeSheet(wb, s, await get(`/${s.table}?org_id=eq.${org}&order=${s.order ?? 'created_at'},id`))
    const back = new ExcelJS.Workbook()
    await back.xlsx.load(await wb.xlsx.writeBuffer())
    const errors: { sheet: string; row: number | null; message: string }[] = []
    const data: Record<string, unknown> = {}
    for (const s of SHEETS.filter((x) => x.restore)) data[s.table] = readSheet(back.getWorksheet(s.label)!, s.label, errors)
    expect(errors).toEqual([])
    const r = await (await fetch(`${API}/rpc/restore_backup`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_org: org, p_mode: 'full', p_data: data, p_dry_run: true }) })).json()
    expect(r.errors).toEqual([])
    expect((data.bookings as unknown[]).length).toBeGreaterThan(0)
    for (const t of r.tables) expect({ t: t.table, ins: t.insert, upd: t.update, off: t.off }).toEqual({ t: t.table, ins: 0, upd: 0, off: 0 })
  })
})

describe('backupDue (nhắc sao lưu)', () => {
  const now = Date.parse('2026-12-21T05:00:00Z')
  it('chưa sao lưu lần nào → nhắc', () => expect(backupDue(null, now)).toBe(Infinity))
  it('dưới 7 ngày → không nhắc', () => expect(backupDue('2026-12-15T06:00:00Z', now)).toBeNull())
  it('từ 7 ngày → số ngày', () => expect(backupDue('2026-12-14T04:00:00Z', now)).toBe(7))
})
