import { expect, it } from 'vitest'
import { comboFilter } from './combo'

it('lọc gợi ý: bỏ dấu, đủ mọi từ, khớp đầu tên lên trước, tìm được theo SĐT', () => {
  const l = [{ value: 'CTY A - KCN TÂN ĐỨC', hint: '' }, { value: 'KCN Tân Đức', hint: '' }, { value: 'Tài Xế Một', hint: '0900000001' }]
  expect(comboFilter(l, 'kcn tan duc').map((i) => i.value)).toEqual(['KCN Tân Đức', 'CTY A - KCN TÂN ĐỨC'])
  expect(comboFilter(l, '0900').map((i) => i.value)).toEqual(['Tài Xế Một'])
  expect(comboFilter(l, ' ')).toHaveLength(3)
})
