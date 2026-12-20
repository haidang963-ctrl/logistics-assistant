import { describe, expect, it } from 'vitest'
import { GATE_HEADER, NO_SUPPLIER, SUMMARY_HEADER, buildBrotexGateTables, buildSummaryRows, fmtShortDate, gateHeader, type ContLite, type TripLite, type UnitLite } from './bookingExcel'
import type { BookingListRow } from './bookings'

const b = (id: string, code: string, extra: Partial<BookingListRow> = {}) => ({
  id, booking_code: code, booking_date: '2026-12-18', transport_type: 'Export', customer_name: 'KH',
  pickup_location: 'A', delivery_location: 'B', transport_at: '2026-12-18T01:00:00Z', unit_count: 2,
  vehicle_type: "40'", supplier_name: 'NVT', status: 'Confirmed', special_instructions: 'Gọi trước',
  internal_notes: 'BÍ MẬT', booking_units: [], ...extra,
}) as unknown as BookingListRow

const u = (id: string, booking: string, seq: number, extra: Partial<UnitLite> = {}): UnitLite => ({
  id, booking_id: booking, seq, vehicle_type: null, container_no: `C${seq}`, driver_name: `TX${seq}`, driver_phone: '0900',
  truck_plate: '51C-1', pickup_at: '2026-12-18T02:00:00Z', delivery_at: '2026-12-18T05:30:00Z', status: 'Confirmed',
  notes: null, packing_area: null, inspection: false, ...extra,
})
const trip = (unit: string, no: number, purpose: 'pack' | 'deliver', state: TripLite['state'], driver: string,
  at = '2026-12-17T16:30:00Z'): TripLite => ({ unit_id: unit, trip_no: no, purpose, state, trip_at: at,
  supplier_name: `NVT-${driver}`, driver_name: driver, driver_phone: '0911', truck_plate: `P-${driver}` })
const col = (name: string) => SUMMARY_HEADER.indexOf(name)

describe('buildSummaryRows', () => {
  it('normal booking: one row per vehicle, in list order, VN time, no internal notes', () => {
    const rows = buildSummaryRows([b('2', 'BK-2'), b('1', 'BK-1', { transport_type: 'Import' })], [
      u('u2', '1', 2, { status: 'Delivered', inspection: true, notes: 'Cont móp' }), u('u1', '1', 1, { status: 'Cancelled' }),
      u('ux', 'other', 1),
    ], [], [])
    expect(rows[0]).toEqual(SUMMARY_HEADER)
    expect(rows[0]).toHaveLength(19)
    expect(rows[0][11]).toBe('Khu vực đóng hàng')
    expect(rows[0][12]).toBe('Mục đích')
    expect(rows.slice(1).map((r) => r[0])).toEqual(['BK-2', 'BK-1', 'BK-1'])
    // BK-2 has no vehicles: still one row with the booking information
    expect(rows[1][col('SL x Loại')]).toBe("2 × 40'")
    expect(rows[1][col('Mục đích')]).toBe('Giao hàng xuất')
    expect(rows[1][col('Trạng thái')]).toBe('Chưa giao')
    // BK-1: vehicles by number, purpose by transport type, status per vehicle
    const [r1, r2] = [rows[2], rows[3]]
    expect(r1[col('Tài xế')]).toBe('TX1')
    expect(r1[col('Trạng thái')]).toBe('Huỷ chuyến')
    expect(r1[col('Khách hàng')]).toBe('KH') // repeated on cancelled rows too
    expect(r2[col('Trạng thái')]).toBe('Đã giao')
    expect(r2[col('Mục đích')]).toBe('Giao hàng nhập')
    expect(r2[col('SL x Loại')]).toBe("1 × 40'")
    expect(r2[col('Bắt đầu')]).toBe('18/12/2026 09:00')
    expect(r2[col('Hoàn thành')]).toBe('18/12/2026 12:30')
    expect(r2[col('Kiểm hoá')]).toBe('✓')
    expect(r1[col('Kiểm hoá')]).toBe('')
    expect(r2[col('Remark')]).toBe('Gọi trước | Cont móp')
    expect(r2[col('Nhà vận tải')]).toBe('NVT')
    expect(r2[col('Số ngày neo')]).toBe('')
    expect(JSON.stringify(rows)).not.toContain('BÍ MẬT')
  })

  it('Brotex container: exactly 2 rows (Đóng hàng, Giao hàng) with the last driver, anchor on the delivery row', () => {
    const conts: ContLite[] = [
      { unit_id: 'c1', anchor_days: 2, anchor_provisional: false, packed_at: '2026-12-17T16:30:00Z', delivered_at: '2026-12-19T17:30:00Z' },
      { unit_id: 'c2', anchor_days: 1, anchor_provisional: true, packed_at: '2026-12-18T01:00:00Z', delivered_at: null },
      { unit_id: 'c3', anchor_days: null, anchor_provisional: false, packed_at: null, delivered_at: null },
    ]
    const trips: TripLite[] = [
      trip('c1', 1, 'pack', 'replaced', 'Cũ'), trip('c1', 2, 'pack', 'active', 'Mới'),
      trip('c1', 3, 'deliver', 'active', 'Giao', '2026-12-19T15:00:00Z'), trip('c1', 4, 'deliver', 'cancelled', 'Huỷ'),
      trip('c2', 1, 'pack', 'active', 'Hai'),
    ]
    const rows = buildSummaryRows([b('B', 'BK-B', { transport_type: 'Domestic', vehicle_type: '40HC' })], [
      u('c1', 'B', 1, { packing_area: 'Kho 3', inspection: true }), u('c2', 'B', 2), u('c3', 'B', 3, { status: 'Cancelled' }),
    ], conts, trips).slice(1)
    expect(rows).toHaveLength(6)
    expect(rows.map((r) => r[col('Mục đích')])).toEqual(['Đóng hàng', 'Giao hàng', 'Đóng hàng', 'Giao hàng', 'Đóng hàng', 'Giao hàng'])
    const [p1, d1, p2, d2, p3, d3] = rows
    expect(p1[col('Tài xế')]).toBe('Mới') // replaced trip not written
    expect(p1[col('Nhà vận tải')]).toBe('NVT-Mới')
    expect(p1[col('Biển số xe')]).toBe('P-Mới')
    expect(p1[col('Bắt đầu')]).toBe('17/12/2026 23:30')
    expect(p1[col('Hoàn thành')]).toBe('17/12/2026 23:30')
    expect(p1[col('Số ngày neo')]).toBe('')
    expect(p1[col('Khu vực đóng hàng')]).toBe('Kho 3')
    expect(p1[col('Kiểm hoá')]).toBe('✓')
    expect(d1[col('Tài xế')]).toBe('Giao') // cancelled trip not written
    expect(d1[col('Hoàn thành')]).toBe('20/12/2026 00:30')
    expect(d1[col('Số ngày neo')]).toBe(2)
    expect(d1[col('Trạng thái')]).toBe('Đã giao')
    expect(p2[col('Trạng thái')]).toBe('Đã giao') // packing done
    expect(d2[col('Trạng thái')]).toBe('Chưa giao')
    expect(d2[col('Số ngày neo')]).toBe('1 (tạm tính)')
    expect(d2[col('Tài xế')]).toBe('') // no delivery trip yet
    expect(d2[col('Nhà vận tải')]).toBe('NVT') // falls back to the booking supplier
    expect([p3[col('Trạng thái')], d3[col('Trạng thái')]]).toEqual(['Huỷ chuyến', 'Huỷ chuyến'])
    expect(d3[col('Mã booking')]).toBe('BK-B')
    expect(p1[col('SL x Loại')]).toBe('1 × 40HC')
  })

  it('cancelled booking: every row is "Huỷ chuyến"', () => {
    const rows = buildSummaryRows([b('X', 'BK-X', { status: 'Cancelled' })], [u('a', 'X', 1, { status: 'Delivered' })], [], [])
    expect(rows[1][col('Trạng thái')]).toBe('Huỷ chuyến')
  })
  it('Khu vực đóng hàng: value of the xe/cont first, else the booking (also for a booking without vehicles)', () => {
    const rows = buildSummaryRows(
      [b('P', 'BK-P', { packing_area: 'Kho booking' } as Partial<BookingListRow>), b('Q', 'BK-Q', { packing_area: 'Kho Q' } as Partial<BookingListRow>)],
      [u('p1', 'P', 1), u('p2', 'P', 2, { packing_area: 'Kho riêng' })], [], [])
    const k = col('Khu vực đóng hàng')
    expect(rows.slice(1).map((r) => r[k])).toEqual(['Kho booking', 'Kho riêng', 'Kho Q'])
  })
})

describe('buildBrotexGateTables (Xuất Excel Brotex)', () => {
  it('one table per carrier, current Đóng hàng trip only, by date, cancelled left out', () => {
    const conts: ContLite[] = ['c1', 'c2', 'c3', 'c4', 'c5'].map((id) => ({ unit_id: id, anchor_days: null,
      anchor_provisional: false, packed_at: null, delivered_at: null }))
    const t = (unit: string, no: number, purpose: 'pack' | 'deliver', state: TripLite['state'], driver: string, sup: string | null,
      at: string): TripLite => ({ unit_id: unit, trip_no: no, purpose, state, trip_at: at, supplier_name: sup,
      driver_name: driver, driver_phone: '0911222333', truck_plate: `P-${driver}` })
    const trips: TripLite[] = [
      t('c1', 1, 'pack', 'replaced', 'Cũ', 'HỒNG GIA', '2026-12-20T01:00:00Z'),
      t('c1', 2, 'pack', 'active', 'Mới', 'HỒNG GIA', '2026-12-21T01:00:00Z'),
      t('c1', 3, 'deliver', 'active', 'Giao', 'HỒNG GIA', '2026-12-22T01:00:00Z'),
      t('c2', 1, 'pack', 'active', 'Sớm', 'HỒNG GIA', '2026-12-20T18:00:00Z'), // 21/12 in Vietnam
      t('c3', 1, 'pack', 'active', 'Khác', 'An Phát', '2026-12-21T02:00:00Z'),
      t('c4', 1, 'pack', 'active', 'Huỷ', 'An Phát', '2026-12-21T02:00:00Z'),
      t('c5', 1, 'pack', 'active', 'Không NVT', null, '2026-12-21T02:00:00Z'),
      t('n1', 1, 'pack', 'active', 'Không phải Brotex', 'X', '2026-12-21T02:00:00Z'),
    ]
    const tables = buildBrotexGateTables([b('B', 'BK-B', { supplier_name: null }), b('N', 'BK-N')], [
      u('c1', 'B', 1, { container_no: 'TGHU1' }), u('c2', 'B', 2, { container_no: 'TGHU2' }), u('c3', 'B', 3),
      u('c4', 'B', 4, { status: 'Cancelled' }), u('c5', 'B', 5), u('n1', 'N', 1),
    ], conts, trips)
    expect(GATE_HEADER).toEqual(['STT', 'NGÀY LẤY HÀNG', 'TÊN TÀI XẾ', 'SĐT', 'SỐ XE', 'SỐ CONT'])
    expect(tables.map((x) => x.supplier)).toEqual(['An Phát', NO_SUPPLIER, 'HỒNG GIA'])
    expect(tables[0].rows).toEqual([[1, '21/12/26', 'Khác', '0911222333', 'P-Khác', 'C3']])
    expect(tables[2].rows).toEqual([
      [1, '21/12/26', 'Sớm', '0911222333', 'P-Sớm', 'TGHU2'],
      [2, '21/12/26', 'Mới', '0911222333', 'P-Mới', 'TGHU1'],
    ])
    expect(JSON.stringify(tables)).not.toMatch(/Cũ|Giao|Huỷ|Không phải Brotex/)
    // Giao hàng list: the delivery trip, header "NGÀY GIAO HÀNG"
    const del = buildBrotexGateTables([b('B', 'BK-B', { supplier_name: null })], [u('c1', 'B', 1, { container_no: 'TGHU1' })], conts, trips, 'deliver')
    expect(del).toEqual([{ supplier: 'HỒNG GIA', rows: [[1, '22/12/26', 'Giao', '0911222333', 'P-Giao', 'TGHU1']] }])
    expect(gateHeader('deliver')[1]).toBe('NGÀY GIAO HÀNG')
    expect(gateHeader('pack')[1]).toBe('NGÀY LẤY HÀNG')
  })

  it('cancelled booking gives no rows; short date format', () => {
    expect(fmtShortDate('2026-12-20T18:00:00Z')).toBe('21/12/26')
    expect(fmtShortDate(null)).toBe('')
    const tables = buildBrotexGateTables([b('B', 'BK', { status: 'Cancelled' })], [u('c1', 'B', 1)],
      [{ unit_id: 'c1', anchor_days: null, anchor_provisional: false, packed_at: null, delivered_at: null }],
      [{ unit_id: 'c1', trip_no: 1, purpose: 'pack', state: 'active', trip_at: '2026-12-21T01:00:00Z', supplier_name: 'A',
        driver_name: 'X', driver_phone: null, truck_plate: null }])
    expect(tables).toEqual([])
  })
})
