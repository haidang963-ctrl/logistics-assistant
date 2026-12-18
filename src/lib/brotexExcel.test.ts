import { describe, expect, it } from 'vitest'
import { SUMMARY_HEADER, TRIPS_HEADER, brotexFileName, buildBrotexSheets } from './brotexExcel'
import type { BrotexContainer, UnitTrip } from './brotex'

const c = (o: Partial<BrotexContainer>): BrotexContainer => ({
  unit_id: 'u1', org_id: 'o', booking_id: 'b1', booking_code: 'BK-1', booking_date: '2026-12-17', customer_name: 'BROTEX',
  seq: 1, container_no: 'TEST001', seal_no: 'S1', vehicle_type: '40HC', stage: 'waiting_pack', packed_at: null,
  delivered_at: null, anchor_days: null, anchor_provisional: false, trip_count: 0, version: 1, ...o,
})
const t = (o: Partial<UnitTrip>): UnitTrip => ({
  id: 't', org_id: 'o', unit_id: 'u1', booking_id: 'b1', trip_no: 1, purpose: 'pack', trip_at: '2026-12-17T01:00:00Z',
  supplier_id: null, supplier_name: 'NVT A', driver_name: 'Tài xế 1', driver_phone: '090', truck_plate: '51C-1',
  notes: null, state: 'active', replaced_by: null, version: 1, created_at: '', updated_at: '', created_by: null, updated_by: null, ...o,
})

describe('Brotex Excel rows', () => {
  it('uses the anchor days from the database and Vietnam times', () => {
    const s = buildBrotexSheets([
      c({ stage: 'delivered', packed_at: '2026-12-17T16:30:00Z', delivered_at: '2026-12-19T17:30:00Z', anchor_days: 2, trip_count: 2 }),
      c({ unit_id: 'u2', seq: 2, container_no: null, stage: 'packed', packed_at: '2026-12-17T03:00:00Z', anchor_days: 0, anchor_provisional: true }),
    ], [t({ trip_no: 2, purpose: 'deliver', trip_at: '2026-12-19T17:00:00Z' }), t({ state: 'replaced' }), t({ unit_id: 'zz' })])
    expect(s.summary[0]).toEqual(SUMMARY_HEADER)
    expect(s.summary[1]).toEqual(['BK-1', '17/12/2026', 'TEST001', 'S1', '40HC', 'Đã giao hàng',
      '17/12/2026 23:30', '20/12/2026 00:30', 2, 2, 'đã chốt'])
    expect(s.summary[2].slice(2, 3)).toEqual(['#2'])
    expect(s.summary[2].slice(-2)).toEqual([0, 'tạm tính'])
    expect(s.trips[0]).toEqual(TRIPS_HEADER)
    expect(s.trips.length).toBe(3) // trips of containers outside the export are left out
    expect(s.trips[1].slice(2, 5)).toEqual([1, 'Đóng hàng', '17/12/2026 08:00'])
    expect(s.trips[1][9]).toBe('Đã thay')
    expect(s.trips[2].slice(2, 5)).toEqual([2, 'Giao hàng', '20/12/2026 00:00'])
    expect(s.summary.flat().join(' ')).not.toMatch(/giá|lợi nhuận/i)
  })
  it('names the file as internal', () => {
    expect(brotexFileName('2026-12-01', '2026-12-18')).toMatch(/^BROTEX_NOI-BO_01-12-2026_den_18-12-2026_xuat-\d\d-\d\d-\d{4}\.xlsx$/)
  })
})
