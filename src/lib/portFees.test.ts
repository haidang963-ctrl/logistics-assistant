import { describe, expect, it } from 'vitest'
import { contLabel, feeNames, kindPatch, kindText, payerPatch, payerText, portTotals } from './portFees'

describe('phí cảng & cược', () => {
  it('một ô vừa chọn vừa gõ: đúng mục có sẵn thì lấy mục, còn lại là tên gõ tay', () => {
    expect(payerPatch('mình chi ')).toEqual({ payer: 'us', payer_name: null })
    expect(payerPatch(' Phấn')).toEqual({ payer: 'other', payer_name: 'Phấn' })
    expect(payerPatch('Người khác')).toEqual({ payer: 'other', payer_name: null })
    expect(kindPatch('Phí nâng hạ')).toEqual({ fee_kind: 'lift', fee_name: null })
    expect(kindPatch('Phí chi ngoài')).toEqual({ fee_kind: 'other', fee_name: 'Phí chi ngoài' })
  })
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
    expect(t).toEqual({ count: 7, paid: 9_000_000, owed: 3_650_000, owedCount: 2, holding: 2_500_000, holdingCount: 1, customerPaid: 3_400_000, otherPaid: 0 })
  })
  it('người khác trả: chỉ ghi để biết, hiện tên gõ tay', () => {
    const r = { fee_kind: 'other', fee_name: 'Phí bốc xếp', payer: 'other', payer_name: 'MKN', amount: 572_000, collected: false, deposit_state: null } as const
    expect(portTotals([r])).toMatchObject({ paid: 0, owed: 0, owedCount: 0, customerPaid: 0, otherPaid: 572_000 })
    expect([payerText(r), kindText(r)]).toEqual(['MKN', 'Phí bốc xếp'])
    expect([payerText({ payer: 'other', payer_name: null }), kindText({ fee_kind: 'other' }), payerText({ payer: 'us' })]).toEqual(['Người khác', 'Phí khác', 'Mình chi'])
  })
  it('gợi ý tên đã gõ: không lặp, bỏ trống', () => {
    expect(feeNames([{ payer_name: 'MKN' }, { payer_name: 'mkn' }, { payer_name: null, fee_name: 'Phí cân' }, { payer_name: 'Hùng' }]))
      .toEqual({ payers: ['Hùng', 'mkn'], kinds: ['Phí cân'] })
  })
  it('tên cont', () => {
    expect(contLabel({ unit_id: null, booking_units: null })).toBe('CFS / không cont')
    expect(contLabel({ unit_id: 'u', booking_units: { container_no: 'CKSU2202384', seq: 1 } })).toBe('CKSU2202384')
    expect(contLabel({ unit_id: 'u', booking_units: { container_no: null, seq: 2 } })).toBe('Xe 2')
  })
})
