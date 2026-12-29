import { describe, expect, it } from 'vitest'
import { cbmText, dimDraft, dimsText, dimValues, hasDimColumns, NO_DIMS, rateDims, sameDims, typeDims } from './cbm'
import type { MasterItem } from './master'

const t = (o: object) => ({ id: 'x', active: true, version: 1, ...o }) as MasterItem
const types = [t({ name: 'Tải 5T', len_m: 6.2, width_m: 2.1, height_m: 2.2 }), t({ name: 'Tải 2T', len_m: null, width_m: null, height_m: null })]
describe('CBM', () => {
  it('tính và hiện: chấm cho số lẻ', () => {
    expect(cbmText(types[0])).toBe('28.6 CBM')
    expect(dimsText(types[0])).toBe('6.2 x 2.1 x 2.2 m')
    expect(cbmText({ len_m: 12.03, width_m: 2.35, height_m: 2.69 })).toBe('76.0 CBM')
    expect([cbmText(types[1]), dimsText(null)]).toEqual(['', ''])
  })
  it('giá: số riêng trước, không có thì theo loại xe', () => {
    expect(rateDims({ vehicle_type: 'tai 5t' }, types)).toBe(types[0])
    expect(cbmText(rateDims({ vehicle_type: 'Tải 5T', len_m: 6.1, width_m: 2, height_m: 2.1 }, types))).toBe('25.6 CBM')
    expect(rateDims({ vehicle_type: 'Tải 2T' }, types)).toBeNull()
    expect(typeDims(types, '')).toBeNull()
  })
  it('đọc số gõ tay: dấu phẩy hoặc chấm; thiếu ô, gõ nhầm cm thì báo', () => {
    expect(dimValues({ len_m: '6,2', width_m: '2.1', height_m: '2,2' })).toEqual({ len_m: 6.2, width_m: 2.1, height_m: 2.2 })
    expect(sameDims(dimValues(dimDraft(types[0])), types[0])).toBe(true)
    expect(dimValues(NO_DIMS).len_m).toBeNull()
    for (const bad of [{ len_m: '6,2', width_m: '', height_m: '2' }, { len_m: '620', width_m: '2', height_m: '2' }, { len_m: '6,2,1', width_m: '2', height_m: '2' }, { len_m: '0', width_m: '2', height_m: '2' }])
      expect(() => dimValues(bad)).toThrow(/Kích thước/)
  })
  it('database chưa chạy 0025: không hiện ô kích thước', () => {
    expect([hasDimColumns(types), hasDimColumns([t({ name: 'a' })])]).toEqual([true, false])
  })
})
