// Điện thoại: một xe / cont thu gọn trong booking (Dang duyệt 23/12). Bấm vào thì mở trang của xe đó; nút Gọi gọi thẳng tài xế.
import { boardStages, shortDT } from '../../lib/board'
import type { UnitVals } from '../../lib/boardSave'
import type { BookingUnit } from '../../lib/bookings'
import type { BrotexContainer, UnitTrip } from '../../lib/brotex'
import type { TransportType } from '../../lib/database.types'
import { unitStage, unitTimeline, type TlCont, type TlTrip, type TlUnit } from '../../lib/progress'
import { vnToday } from '../../lib/time'
import Icon from '../Icon'

export default function UnitRow({ n, v, u, type, brotex, cont, trips, anchorDays, dirty, onOpen }: {
  n: number; v: UnitVals; u?: BookingUnit; type: TransportType; brotex: boolean; cont?: BrotexContainer; trips: UnitTrip[]
  anchorDays: number | null; dirty: boolean; onOpen: () => void
}) {
  const cancelled = u?.status === 'Cancelled', imp = type === 'Import' && !brotex
  const stage = u ? unitStage(u) : 'waiting_pack'
  const list = boardStages(type, { insp: v.inspection, co: v.need_co ?? brotex }, stage), at = list.indexOf(stage)
  const text = cancelled ? 'Đã huỷ' : !u ? 'Chưa lưu'
    : stage === 'waiting_co' && anchorDays ? `Neo chờ CO ${anchorDays} ngày`
    : unitTimeline(u as unknown as TlUnit, cont as unknown as TlCont | undefined, trips as unknown as TlTrip[], vnToday(), { importing: imp, insp: v.inspection }).text
  // Đã đóng hàng xong thì người cần gọi là tài xế kéo giao (Brotex)
  const d = brotex && at > 0 && v.del.name ? v.del : v.driver
  const due = brotex || stage === 'delivered' ? '' : v.empty_return_at ? `Trả rỗng ${shortDT(v.empty_return_at)}` : v.cutoff_at ? `Cắt máng ${shortDT(v.cutoff_at)}` : ''
  return (
    <div className={`dx${cancelled ? ' huy' : ''}`} data-testid={`unit-row-${n}`}>
      <button type="button" className="mo" onClick={onOpen} aria-label={`Mở xe ${n}`}>
        <span className="dong"><span><b>Xe {n}</b> · {v.container_no || v.vehicle_type || 'Chưa có loại xe'}{dirty && u && <i className="chua">chưa lưu</i>}</span>
          <span className={`tt${stage === 'delivered' && !cancelled ? ' ok' : ''}`}>{text}</span></span>
        <span className="vach" aria-hidden="true">{list.map((s, i) => <i key={s} className={i < at || stage === 'delivered' ? 'p' : i === at ? 'c' : ''} />)}</span>
        <small>{[d.name, d.plate].filter(Boolean).join(' · ') || 'Chưa có tài xế'}</small>
        {(due || d.phone) && <small>{due || '\u00a0'}</small>}
      </button>
      {d.phone && !cancelled && <a className="b sm goi" href={`tel:${d.phone.replace(/\s/g, '')}`} aria-label={`Gọi ${d.name || 'tài xế'}`}><Icon name="phone" size={14} /> Gọi</a>}
    </div>
  )
}
