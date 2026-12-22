import { describe, expect, it } from 'vitest'
import { contLabel, portTotals } from './portFees'

describe('phí cảng & cược', () => {
  it('Mình đã chi / Khách còn nợ (không tính cược) / Cược đang giữ / Khách tự trả', () => {
    const t = portTotals([
      { fee_kind: 'import_delivery', payer: 'us', amount: 3_650_000, collected: false, deposit_state: null },
      { fee_kind: 'repair_deposit', payer: 'us', amount: 2_500_000, collected: false, deposit_state: 'holding' },
      { fee_kind: 'repair_deposit', payer: 'us', amount: 2_500_000, collected: false, deposit_state: 'refunded' },
      { fee_kind: 'repair_deposit', payer: 'customer', amount: 2_500_000, collected: false, deposit_state: 'holding' },
      { fee_kind: 'other', payer: 'us', amount: 350_000, collected: true, deposit_state: null },
      { fee_kind: 'repair_fee', payer: 'customer', amount: 900_000, collected: false, deposit_state: null },
      { fee_kind: 'other', payer: 'us', amount: null, collected: false, deposit_state: null },
    ])
    expect(t).toEqual({ count: 7, paid: 9_000_000, owed: 3_650_000, owedCount: 2, holding: 2_500_000, holdingCount: 1, customerPaid: 3_400_000 })
  })
  it('tên cont', () => {
    expect(contLabel({ unit_id: null, booking_units: null })).toBe('CFS / không cont')
    expect(contLabel({ unit_id: 'u', booking_units: { container_no: 'CKSU2202384', seq: 1 } })).toBe('CKSU2202384')
    expect(contLabel({ unit_id: 'u', booking_units: { container_no: null, seq: 2 } })).toBe('Xe 2')
  })
})
