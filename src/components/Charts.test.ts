import { describe, expect, it } from 'vitest'
import { niceTicks } from './Charts'
import { periodsBetween } from '../lib/reports'

describe('biểu đồ Reports', () => {
  it('vạch chia tròn số', () => {
    expect(niceTicks(0, 38)).toEqual([0, 10, 20, 30, 40])
    expect(niceTicks(0, 330)).toEqual([0, 100, 200, 300, 400])
    expect(niceTicks(0, 0)).toEqual([0, 1])
    expect(niceTicks(0, 2)).toEqual([0, 1, 2])
  })
  it('lãi âm có vạch dưới 0', () => { expect(niceTicks(-15, 60)).toEqual([-20, 0, 20, 40, 60]) })
  it('tháng / tuần không có hàng vẫn hiện', () => {
    expect(periodsBetween('month', '2026-11-20', '2027-01-02')).toEqual(['2026-11', '2026-12', '2027-01'])
    expect(periodsBetween('week', '2026-12-01', '2026-12-15')).toEqual(['2026-11-30', '2026-12-07', '2026-12-14'])
  })
})
