import { describe, expect, it } from 'vitest'
import { bookingProgress, unitTimeline } from './progress'

const u = (id: string, status: string, plate: string | null = null, driver: string | null = null) => ({ id, status, truck_plate: plate, driver_name: driver })
const at = (d: string) => `${d}T01:00:00Z` // 08:00 VN

describe('bookingProgress', () => {
  it('Brotex: least advanced container, summary per stage', () => {
    const p = bookingProgress(at('2026-12-19'), [u('a', 'Confirmed'), u('b', 'Confirmed'), u('c', 'Delivered'), u('d', 'New')],
      [{ unit_id: 'a', stage: 'waiting_co' }, { unit_id: 'b', stage: 'waiting_pack' }, { unit_id: 'c', stage: 'delivered' }, { unit_id: 'd', stage: 'waiting_pack' }],
      new Set(['b']), '2026-12-20')
    expect(p.steps.length).toBe(7)
    expect(p.step).toBe(0)
    expect(p.summary).toBe('1 neo chờ CO · 1 chờ đóng hàng · 1 đã giao · 1 chưa điều xe')
    expect(p).toMatchObject({ tone: 'late', label: 'Trễ 1 ngày: chưa điều xe', late: 1 })
  })
  it('normal booking: same 7 steps, days left, done', () => {
    const p = bookingProgress(at('2026-12-22'), [u('a', 'Confirmed', '51C', 'A')], [], new Set(), '2026-12-20')
    expect(p).toMatchObject({ step: 1, label: 'Còn 2 ngày', tone: 'ok', summary: '1 chờ đóng hàng' })
    expect(p.steps.length).toBe(7)
    expect(bookingProgress(at('2026-12-18'), [u('a', 'Delivered'), u('b', 'Cancelled')], [], new Set(), '2026-12-20'))
      .toMatchObject({ step: 7, label: 'Đã giao', tone: 'done' })
    expect(bookingProgress(at('2026-12-20'), [u('a', 'New')], [], new Set(), '2026-12-20').label).toBe('Làm hàng hôm nay')
  })
})

describe('unitTimeline', () => {
  const unit = { id: 'a', status: 'Confirmed', truck_plate: null, driver_name: null, seq: 1, container_no: 'TSTU1', driver_phone: null,
    pickup_at: null, delivery_at: null }
  it('Brotex packed, anchored, delivery planned in 2 days', () => {
    const t = unitTimeline(unit, { unit_id: 'a', stage: 'waiting_co', packed_at: at('2026-12-19'), delivered_at: null, anchor_days: 1 },
      [{ unit_id: 'a', purpose: 'pack', trip_at: at('2026-12-19'), driver_name: 'A', driver_phone: '09', truck_plate: '51C', supplier_name: 'X' },
        { unit_id: 'a', purpose: 'deliver', trip_at: at('2026-12-22'), driver_name: 'B', driver_phone: null, truck_plate: null, supplier_name: null }], '2026-12-20')
    expect(t).toMatchObject({ step: 4, text: 'Neo chờ CO 1 ngày', packDone: true, label: 'Còn 2 ngày giao', tone: 'ok', pos: 33 })
  })
  it('late when pack date passed without truck', () => {
    const t = unitTimeline({ ...unit, pickup_at: at('2026-12-19'), delivery_at: at('2026-12-22') }, undefined, [], '2026-12-20')
    expect(t).toMatchObject({ step: 0, tone: 'late', label: 'Trễ 1 ngày: chưa điều xe', late: 1 })
  })
  it('normal vehicle with a stage (0016): inspection, anchor days counted from packing, old vehicles derived from status', () => {
    const insp = unitTimeline({ ...unit, cont_stage: 'waiting_inspection', packed_at: at('2026-12-18') } as never, undefined, [], '2026-12-20')
    expect(insp).toMatchObject({ step: 3, text: 'Chờ kiểm hoá', packDone: true })
    const co = unitTimeline({ ...unit, cont_stage: 'waiting_co', packed_at: at('2026-12-18') } as never, undefined, [], '2026-12-20')
    expect(co.text).toBe('Neo chờ CO 2 ngày')
    expect(unitTimeline({ ...unit, status: 'In Transit' }, undefined, [], '2026-12-20')).toMatchObject({ step: 5, text: 'Đang giao hàng' })
    expect(unitTimeline({ ...unit, status: 'Dispatched' }, undefined, [], '2026-12-20')).toMatchObject({ step: 1, text: 'Chờ đóng hàng' })
  })
})

describe('Nhập khẩu (Dang 21/12)', () => {
  const tl = (over: object, insp?: boolean) => unitTimeline({
    id: 'x', seq: 1, status: 'Confirmed', truck_plate: '51C', driver_name: 'A', driver_phone: null, container_no: null,
    pickup_at: at('2026-12-22'), delivery_at: at('2026-12-23'), ...over,
  }, undefined, [], '2026-12-20', { importing: true, insp })
  it('3 bước: Chờ lấy hàng → Đang giao hàng → Đã giao hàng', () => {
    const t = tl({})
    expect(t.steps).toEqual(['Chưa điều xe', 'Chờ lấy hàng', 'Đang giao hàng', 'Đã giao hàng'])
    expect(t).toMatchObject({ step: 1, text: 'Chờ lấy hàng', importing: true, label: 'Còn 3 ngày giao' })
    expect(tl({ cont_stage: 'waiting_delivery', packed_at: at('2026-12-20') })).toMatchObject({ step: 2, text: 'Đang giao hàng', packDone: true })
    expect(tl({ cont_stage: 'delivered', status: 'Delivered' }).step).toBe(4)
  })
  it('tick kiểm hoá thêm bước Chờ kiểm hoá', () => {
    expect(tl({ inspection: true }).steps).toContain('Chờ kiểm hoá')
    expect(tl({ cont_stage: 'waiting_inspection' })).toMatchObject({ step: 2, text: 'Chờ kiểm hoá' })
    expect(tl({ cont_stage: 'waiting_delivery' }, true)).toMatchObject({ step: 3, text: 'Đang giao hàng' })
  })
  it('booking: tóm tắt theo bước nhập khẩu', () => {
    const p = bookingProgress(at('2026-12-22'), [{ ...u('a', 'Confirmed', '51C', 'A') }, { ...u('b', 'In Transit', '51C', 'B'), cont_stage: 'waiting_delivery' as const }],
      [], new Set(), '2026-12-20', true)
    expect(p.steps.length).toBe(4)
    expect(p).toMatchObject({ step: 1, summary: '1 chờ lấy hàng · 1 đang giao hàng' })
  })
})
