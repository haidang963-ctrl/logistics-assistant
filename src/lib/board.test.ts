import { describe, expect, it } from 'vitest'
import { boardStages, dateGroupName, dateGroupShort, dateGroups, dateGroupText, formatArea, maskDateTime, moveStage, parseArea, parseDateTime, pickDay, stageForTimes } from './board'
import { portTotals } from './portFees'
import { typeLabel } from './labels'

describe('khu vực đóng hàng', () => {
  it.each([['Khu A, C', ['A', 'C'], ''], ['khu b', ['B'], ''], ['Khu A, B, C, Kho 3', ['A', 'B', 'C'], 'Kho 3'], ['Khu B + khu C', ['B', 'C'], ''],
    ['Kho B2', [], 'Kho B2'], ['Khu Bắc', [], 'Khu Bắc'], ['', [], ''], [null, [], '']])('%s', (t, areas, other) => {
    expect(parseArea(t)).toEqual({ areas, other })
  })
  it('ghi lại gọn, đúng thứ tự', () => {
    expect(formatArea({ areas: ['C', 'A'], other: ' Kho 3 ' })).toBe('Khu A, C, Kho 3')
    expect(formatArea({ areas: [], other: '' })).toBe('')
    for (const t of ['Khu A, C', 'Kho 3', 'Khu B, Kho 3']) expect(formatArea(parseArea(t))).toBe(t)
  })
})

describe('gom ngày dự kiến theo xe', () => {
  const u = (p: string | null, d: string | null, status = 'New') => ({ status, pickup_at: p, delivery_at: d })
  const a = '2026-12-22T17:00:00Z', b = '2026-12-23T01:00:00+00:00'
  it('trùng ngày giờ gộp, xe huỷ không tính, xe chưa có ngày ở cuối', () => {
    const g = dateGroups([u(null, null), u(b, null), u(a, b), u(a, '2026-12-23T08:00:00+07:00'), u(a, a, 'Cancelled')])
    expect(g.map((x) => x.n)).toEqual([2, 1, 1])
    expect(dateGroupText(g[0], true)).toBe('Pickup dự kiến 23/12/2026 00:00 · Giao dự kiến 23/12/2026 08:00')
    expect(dateGroupText(g[1], false)).toBe('Đóng dự kiến 23/12/2026 08:00')
    expect(dateGroupText(g[2], false)).toBe('chưa có ngày dự kiến')
  })
})

describe('điện thoại: ngày gọn, tên xe; chọn ngày trên lịch', () => {
  const a = '2026-12-23T08:00:00+07:00', b = '2026-12-24T08:00:00+07:00'
  it('một xe ghi đúng số thứ tự, nhiều xe ghi số lượng', () => {
    const g = dateGroups([{ status: 'New', seq: 1, pickup_at: b, delivery_at: null }, { status: 'New', seq: 2, pickup_at: a, delivery_at: b }, { status: 'New', seq: 3, pickup_at: b, delivery_at: null }])
    expect(g.map(dateGroupName)).toEqual(['Xe 2', '2 xe'])
    expect(dateGroupShort(g[0], true)).toBe('Pickup 23/12 08:00 · Giao 24/12 08:00')
    expect(dateGroupShort(g[1], false)).toBe('Đóng 24/12 08:00')
    expect(dateGroupShort(dateGroups([{ status: 'New', pickup_at: null, delivery_at: null }])[0], false)).toBe('Chưa có ngày dự kiến')
  })
  it('giữ giờ đã có, ô hạn điền giờ mặc định, ô khác chờ gõ giờ', () => {
    expect(pickDay('23/12/2026 09:30', '2026-12-25', '17:00')).toBe('25/12/2026 09:30')
    expect(pickDay('', '2026-12-25', '17:00')).toBe('25/12/2026 17:00')
    expect(pickDay('23/12', '2026-12-25')).toBe('25/12/2026 ')
  })
})

describe('mốc tiến độ', () => {
  const no = { insp: false, co: false }, all = { insp: true, co: true }
  it('theo loại hình và ô tick', () => {
    expect(boardStages('Import', no, 'waiting_pack')).toEqual(['waiting_pack', 'waiting_delivery', 'delivered'])
    expect(boardStages('Import', all, 'waiting_pack')).toEqual(['waiting_pack', 'waiting_inspection', 'waiting_delivery', 'delivered'])
    expect(boardStages('Domestic', no, 'waiting_pack')).toEqual(['waiting_pack', 'packed', 'waiting_delivery', 'delivered'])
    expect(boardStages('Export', all, 'waiting_pack')).toHaveLength(6)
    expect(boardStages('Export', no, 'waiting_co')).toContain('waiting_co')
  })
  it('bấm mốc tự ghi giờ, lùi thì báo giờ nào bị xoá', () => {
    const l = boardStages('Domestic', no, 'waiting_pack')
    expect(moveStage(l, 'waiting_pack', 'packed', null, null, 'N')).toEqual({ back: false, packed: 'N', delivered: null, clears: [] })
    expect(moveStage(l, 'packed', 'delivered', 'P', null, 'N')).toEqual({ back: false, packed: 'P', delivered: 'N', clears: [] })
    expect(moveStage(l, 'delivered', 'waiting_pack', 'P', 'D', 'N')).toEqual({ back: true, packed: null, delivered: null, clears: ['pack', 'deliver'] })
  })
  it('sửa tay giờ thực tế', () => {
    const l = boardStages('Import', no, 'waiting_pack')
    expect(stageForTimes(l, 'waiting_pack', 'P', null)).toBe('waiting_delivery')
    expect(stageForTimes(l, 'waiting_delivery', 'P', 'D')).toBe('delivered')
    expect(stageForTimes(l, 'delivered', 'P', null)).toBe('waiting_delivery')
    expect(stageForTimes(l, 'waiting_delivery', null, null)).toBe('waiting_pack')
    expect(stageForTimes(boardStages('Export', no, 'waiting_co'), 'waiting_co', 'P', null)).toBe('waiting_co')
  })
})

describe('ô ngày giờ một dòng', () => {
  it('tự chèn dấu', () => {
    let v = ''
    for (const c of '231220260805') v = maskDateTime(v + c, v)
    expect(v).toBe('23/12/2026 08:05')
    expect(maskDateTime('8/1/2026 9:05', '8/1/2026 9:0')).toBe('8/1/2026 9:05')
  })
  it('đọc lại', () => {
    expect(parseDateTime('23/12/2026 08:05')).toBe('2026-12-23T01:05:00.000Z')
    expect(parseDateTime('23/12/2026', '17:00')).toBe('2026-12-23T10:00:00.000Z')
    expect(parseDateTime('2/1 8:00', '00:00', '2026-12-22')).toBe('2027-01-02T01:00:00.000Z')
    expect(parseDateTime(' ')).toBeNull()
    expect(parseDateTime('32/12/2026')).toBeUndefined()
    expect(parseDateTime('23/12/2026 25:00')).toBeUndefined()
  })
})

it('cược cont tính là cược, loại hình Khác hiện chữ gõ tay', () => {
  const r = { payer: 'us' as const, collected: false }
  expect(portTotals([{ ...r, fee_kind: 'cont_deposit', amount: 2e6, deposit_state: 'holding' }, { ...r, fee_kind: 'lift', amount: 5e5, deposit_state: null }]))
    .toMatchObject({ paid: 25e5, owed: 5e5, holding: 2e6 })
  expect(typeLabel({ transport_type: 'Other', transport_type_other: 'Chuyển kho' })).toBe('Chuyển kho')
  expect(typeLabel({ transport_type: 'Other' })).toBe('Khác')
})
