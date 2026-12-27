import { expect, it } from 'vitest'
import type { MasterItem, MasterLists } from './master'
import type { Driver } from './drivers'
import { uniqNames, withUsed, withUsedDrivers } from './usedNames'

it('gợi ý: danh mục + tên đã dùng, không lặp, tên đã tắt không hiện lại', () => {
  const item = (name: string, active = true) => ({ id: name, name, active, version: 1 }) as MasterItem
  const master: MasterLists = { customer: [], supplier: [], location: [item('KCN PHƯỚC ĐÔNG'), item('KHO CŨ', false)], vehicle_type: [item('Tải 10T')] }
  const r = withUsed(master, { location: ['Kcn Phước Đông', 'CẢNG CÁT LÁI', 'kho cũ', ' ', null, 'Cảng Cát Lái'], vehicle_type: ['Tải 2T'] })
  expect(r.location.filter((i) => i.active).map((i) => i.name)).toEqual(['CẢNG CÁT LÁI', 'KCN PHƯỚC ĐÔNG'])
  expect(r.vehicle_type.map((i) => i.name)).toEqual(['Tải 2T', 'Tải 10T'])
})

it('tài xế đã ghi trong shipment: lấy SĐT/biển số mới nhất, không đè danh sách, tài xế đã tắt không hiện lại', () => {
  const list = [{ id: '1', name: 'Tài Xế Một', phone: '1', active: true }, { id: '2', name: 'Tài Xế Nghỉ', active: false }] as Driver[]
  const r = withUsedDrivers(list, { driver: [{ name: 'TÀI XẾ MỘT', phone: '9', plate: null }, { name: 'Tài Xế Ba', phone: '3', plate: '50H-3' }, { name: 'Tài Xế Ba', phone: '0', plate: null }, { name: 'tài xế nghỉ', phone: null, plate: null }, { name: null, phone: null, plate: null }] })
  expect(r.map((d) => [d.name, d.phone])).toEqual([['Tài Xế Ba', '3'], ['Tài Xế Một', '1'], ['Tài Xế Nghỉ', undefined]])
  expect(uniqNames(['Cát Lái', 'CAT LAI', '', null, 'Cái Mép'])).toEqual(['Cái Mép', 'Cát Lái'])
})
