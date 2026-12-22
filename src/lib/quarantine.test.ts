import { describe, expect, it } from 'vitest'
import { isMissingTable, monthLabel, pickCustomer, splitDone, monthRange, newRowDate, quarantineFileName, quarantineTotals, recentMonths } from './quarantine'

describe('kiểm dịch', () => {
  it('tính tổng số lô, 3 phí, tổng tiền (ô trống = 0)', () => {
    expect(quarantineTotals([
      { lot_count: 8, fee_kd: 1_200_000, fee_ops: 800_000, fee_advance: 400_000 },
      { lot_count: 6, fee_kd: 900_000, fee_ops: 600_000, fee_advance: 300_000 },
      { lot_count: null, fee_kd: null, fee_ops: null, fee_advance: null },
    ])).toEqual({ rows: 3, lots: 14, feeKd: 2_100_000, feeOps: 1_400_000, feeAdvance: 700_000, total: 4_200_000 })
    expect(quarantineTotals([])).toEqual({ rows: 0, lots: 0, feeKd: 0, feeOps: 0, feeAdvance: 0, total: 0 })
  })
  it('tách lô đang làm / đã xong; tổng chỉ tính nhóm của mình', () => {
    const rows = [
      { id: 'a', done: false, lot_count: 8, fee_kd: 1_200_000, fee_ops: 800_000, fee_advance: 400_000 },
      { id: 'b', done: true, lot_count: 9, fee_kd: 1_350_000, fee_ops: 900_000, fee_advance: 450_000 },
      { id: 'c', done: false, lot_count: 6, fee_kd: 900_000, fee_ops: 600_000, fee_advance: 300_000 },
    ]
    const { active, done } = splitDone(rows)
    expect(active.map((r) => r.id)).toEqual(['a', 'c'])
    expect(done.map((r) => r.id)).toEqual(['b'])
    expect(quarantineTotals(active)).toMatchObject({ rows: 2, lots: 14, total: 4_200_000 })
    expect(quarantineTotals(done)).toMatchObject({ rows: 1, lots: 9, total: 2_700_000 })
  })
  it('tháng', () => {
    expect(monthRange('2026-02')).toEqual(['2026-02-01', '2026-02-28'])
    expect(monthRange('2028-02')).toEqual(['2028-02-01', '2028-02-29'])
    expect(monthRange('2026-12')).toEqual(['2026-12-01', '2026-12-31'])
    expect(monthLabel('2026-12')).toBe('Tháng 12/2026')
    expect(recentMonths(3, '2027-01-05')).toEqual(['2027-01', '2026-12', '2026-11'])
    expect(newRowDate('2026-12', '2026-12-21')).toBe('2026-12-21')
    expect(newRowDate('2026-11', '2026-12-21')).toBe('2026-11-01')
  })
  it('bảng chưa có, tên file, khách mặc định', () => {
    expect(isMissingTable({ code: 'PGRST205' })).toBe(true)
    expect(isMissingTable({ code: '42P01' })).toBe(true)
    expect(isMissingTable({ code: '42501' })).toBe(false)
    expect(quarantineFileName('A/B Beauty', '2026-12')).toBe('Kiểm dịch y tế A B Beauty 12.2026.xlsx')
    expect(pickCustomer(['ABC', '[TEST] Beauty', 'XYZ'], null)).toBe('[TEST] Beauty')
    expect(pickCustomer(['ABC', '[TEST] Beauty'], 'ABC')).toBe('ABC')
    expect(pickCustomer(['ABC', 'XYZ'], 'Gone')).toBe('ABC')
    expect(pickCustomer([], null)).toBe('')
  })
})
