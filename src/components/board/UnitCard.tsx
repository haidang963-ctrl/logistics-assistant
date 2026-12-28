// Một thẻ xe / cont trên laptop: tick kiểm hoá / CO / kiểm dịch, thanh tiến độ bấm được, hàng hoá, tài xế, dự kiến / thực tế.
import { useState } from 'react'
import { boardStages, isContType, moveStage } from '../../lib/board'
import type { SaveCtx, UnitVals } from '../../lib/boardSave'
import { stageLabel } from '../../lib/brotex'
import type { ContStage, TransportType } from '../../lib/database.types'
import { fmtDateTime } from '../../lib/time'
import Icon from '../Icon'
import { ConfirmDialog } from '../ui'
import { DT } from './DT'
import { DriverRow, L, T } from './inputs'

const short = (iso: string | null) => { const t = fmtDateTime(iso); return t ? `${t.slice(0, 5)} ${t.slice(11)}` : '' }
const label = (s: ContStage, imp: boolean) => (s === 'waiting_co' ? 'Neo chờ CO' : stageLabel(s, imp))

export default function UnitCard({ n, v, set, stage, type, ctx, anchorDays, cancelled, saved, dirty, readOnly, busy, onAdd, onStage, onSave, onCancel, onRestore, onRemove, onDelete, fees = 0 }: {
  n: number; v: UnitVals; set: (p: Partial<UnitVals>) => void; stage: ContStage; type: TransportType; ctx: SaveCtx
  /** số ngày neo (cont Brotex: database tính) */
  anchorDays: number | null
  cancelled: boolean; saved: boolean; dirty: boolean; readOnly: boolean; busy: boolean
  /** chỉ thẻ cuối: nút + ngay cạnh tên xe */
  onAdd?: () => void
  onStage: (s: ContStage, packed: string | null, delivered: string | null) => void
  onSave?: () => void; onCancel?: () => void; onRestore?: () => void; onRemove?: () => void
  /** xoá hẳn xe đã huỷ (chủ / quản trị); fees = số khoản phí cảng đang gắn với xe */
  onDelete?: () => void; fees?: number
}) {
  const [back, setBack] = useState<ContStage | null>(null)
  const [askCancel, setAskCancel] = useState(false)
  const [askDelete, setAskDelete] = useState(false)
  const imp = type === 'Import', brx = ctx.brotex, off = readOnly || cancelled || busy
  const co = v.need_co ?? (brx || (saved && !ctx.has21 && type === 'Export'))
  const list = boardStages(type, { insp: v.inspection, co }, stage)
  const at = list.indexOf(stage)
  const cont = type !== 'Domestic' || brx || isContType(v.vehicle_type) || !!v.container_no
  const u = `xe ${n}`, need = ctx.has21 ? undefined : 'Cần chạy migration 0021 trước'

  const move = (to: ContStage) => moveStage(list, stage, to, v.packed_at, v.delivered_at, new Date().toISOString())
  const go = (to: ContStage) => { const m = move(to); onStage(to, m.packed, m.delivered) }
  const w = imp ? 'Pickup' : 'Đóng'
  const timeOf = (s: ContStage) => (s === (imp ? 'waiting_pack' : 'packed') ? short(v.packed_at) : s === 'delivered' ? short(v.delivered_at) : '')
  const cleared = back ? move(back).clears : []

  return (
    <div className={`xw${saved ? '' : ' moi'}`} data-testid={`unit-${n}`}>
      <div className="lb"><span className={`dot ${stage === 'delivered' ? 'ok' : at > 0 ? 'a' : ''}`} />Xe {n}{dirty && <span className="chua">chưa lưu</span>}</div>
      {onAdd && <button type="button" className="cong" title="Thêm xe" aria-label="Thêm xe" disabled={busy} onClick={onAdd}><Icon name="plus" size={17} /></button>}
      <div className={`xc${cancelled ? ' huy' : ''}`}>
        <div className="xt">
          <label className="ck"><input type="checkbox" checked={v.inspection} disabled={off} onChange={(e) => set({ inspection: e.target.checked })} />Kiểm hoá</label>
          {(type !== 'Domestic' || brx) && <>
            <label className="ck" title={need}><input type="checkbox" checked={co} disabled={off || !ctx.has21} onChange={(e) => set({ need_co: e.target.checked })} />Xin CO</label>
            <label className="ck" title={need}><input type="checkbox" checked={v.need_quarantine} disabled={off || !ctx.has21} onChange={(e) => set({ need_quarantine: e.target.checked })} />Kiểm dịch</label>
          </>}
          <span className="grow" />
          {cancelled ? <span className="tag gr">Đã huỷ xe</span> : anchorDays ? <span className="tag">Neo {anchorDays} ngày</span> : null}
        </div>
        <div className="stp" title={saved ? undefined : 'Lưu xong mới bấm được tiến độ'}>
          {list.map((s, j) => (
            <button key={s} type="button" className={j < at || (j === at && s === 'delivered') ? 'p' : j === at ? 'c' : ''} disabled={off || !saved || j === at} aria-current={j === at ? 'step' : undefined}
              onClick={() => (j < at ? setBack(s) : go(s))}>
              <i>{j < at || (j === at && s === 'delivered') ? '✓' : j + 1}</i>{label(s, imp)}<small>{timeOf(s)}</small>
            </button>
          ))}
        </div>
        <div className={`gr ${cont ? 'g3' : 'g2'}`}>
          <L label={cont ? 'Loại xe / cont' : 'Loại xe'}><T name={`Loại xe ${n}`} value={v.vehicle_type} disabled={off} placeholder={type === 'Domestic' ? 'VD: Tải 5T' : 'VD: 40HC'} max={100}
            list={(ctx.hints ?? ctx.master).vehicle_type.filter((x) => x.active).map((x) => x.name)} onChange={(x) => set({ vehicle_type: x })} /></L>
          {cont && <><L label="Số container"><T name={`Số container ${n}`} upper value={v.container_no} disabled={off} placeholder="Chưa có số" max={50} onChange={(x) => set({ container_no: x })} /></L>
            <L label="Số seal"><T name={`Số seal ${n}`} upper value={v.seal_no} disabled={off} max={50} onChange={(x) => set({ seal_no: x })} /></L></>}
        </div>
        {!brx && (imp || type === 'Export' || v.order_expiry_at || v.empty_return_at || v.cutoff_at) && (
          <div className="gr g2 sat">
            {(imp || v.order_expiry_at) && <L label="Hạn lệnh"><DT name={`Hạn lệnh ${u}`} defTime="17:00" value={v.order_expiry_at} disabled={off || !ctx.has21} onChange={(x) => set({ order_expiry_at: x })} /></L>}
            {(imp || v.empty_return_at) && <L label="Hạn trả rỗng"><DT name={`Hạn trả rỗng ${u}`} defTime="17:00" value={v.empty_return_at} disabled={off || !ctx.has21} onChange={(x) => set({ empty_return_at: x })} /></L>}
            {(type === 'Export' || v.cutoff_at) && <L label="Giờ cắt máng"><DT name={`Giờ cắt máng ${u}`} defTime="17:00" value={v.cutoff_at} disabled={off || !ctx.has21} onChange={(x) => set({ cutoff_at: x })} /></L>}
          </div>
        )}
        <DriverRow title={brx ? 'Tài xế đóng hàng' : 'Tài xế'} unit={u} d={v.driver} set={(d) => set({ driver: d })} drivers={ctx.drivers} hints={ctx.hintDrivers} disabled={off} />
        {brx && <DriverRow title="Tài xế kéo giao" unit={u} d={v.del} set={(d) => set({ del: d })} drivers={ctx.drivers} hints={ctx.hintDrivers} disabled={off} />}
        <div className="gr tg">
          <span /><span className="th">Dự kiến</span><span className="th">Thực tế (theo tiến độ)</span>
          <b>{w}</b>
          <DT name={`${w} dự kiến ${u}`} value={v.pickup_at} disabled={off} onChange={(x) => set({ pickup_at: x })} />
          <DT name={`${w} thực tế ${u}`} value={v.packed_at} disabled={off || !saved} onChange={(x) => set({ packed_at: x })} />
          <b>Giao</b>
          <DT name={`Giao dự kiến ${u}`} value={v.delivery_at} disabled={off} onChange={(x) => set({ delivery_at: x })} />
          <DT name={`Giao thực tế ${u}`} value={v.delivered_at} disabled={off || !saved} onChange={(x) => set({ delivered_at: x })} />
        </div>
        {v.notes && <div className="gr"><L label="Ghi chú riêng của xe (cũ)"><T name={`Ghi chú ${u}`} value={v.notes} disabled={off} max={2000} onChange={(x) => set({ notes: x })} /></L></div>}
        {!readOnly && <div className="ft">
          {cancelled ? <><button type="button" className="b txt sm" disabled={busy} onClick={onRestore}>Mở lại xe</button>
            {onDelete && <button type="button" className="b txt sm do" disabled={busy} onClick={() => setAskDelete(true)}>Xoá xe</button>}</>
            : saved ? <button type="button" className="b txt sm" disabled={busy} onClick={() => setAskCancel(true)}>Huỷ xe</button>
            : onRemove && <button type="button" className="b txt sm" disabled={busy} onClick={onRemove}>Bỏ xe này</button>}
          <span className="grow" />
          {onSave && !cancelled && <button type="button" className="b pri sm" disabled={busy || (saved && !dirty)} onClick={onSave}>Lưu xe {n}</button>}
        </div>}
      </div>
      {back && (
        <ConfirmDialog title={`Lùi xe ${n} về "${label(back, imp)}"?`} confirmLabel="Lùi lại" onCancel={() => setBack(null)} onConfirm={() => { const s = back; setBack(null); go(s) }}>
          {cleared.length ? `Giờ ${cleared.map((x) => (x === 'pack' ? w.toLowerCase() : 'giao')).join(' và ')} thực tế đã ghi sẽ bị xoá.` : 'Giờ thực tế đã ghi vẫn giữ.'}
        </ConfirmDialog>
      )}
      {askCancel && (
        <ConfirmDialog title={`Huỷ xe ${n}?`} danger confirmLabel="Huỷ xe" cancelLabel="Không" onCancel={() => setAskCancel(false)} onConfirm={() => { setAskCancel(false); onCancel?.() }}>
          Xe vẫn nằm trong shipment, chuyển thành "Đã huỷ" và không tính vào số lượng. Mở lại được.{onDelete ? ' Muốn bỏ hẳn thì huỷ xong bấm "Xoá xe".' : ''}
        </ConfirmDialog>
      )}
      {askDelete && (
        <ConfirmDialog title={`Xoá hẳn xe ${n}?`} danger confirmLabel="Xoá xe" cancelLabel="Không" onCancel={() => setAskDelete(false)} onConfirm={() => { setAskDelete(false); onDelete?.() }}>
          {[v.vehicle_type, v.container_no].filter(Boolean).join(' · ') || 'Xe này'} sẽ mất khỏi shipment cùng tài xế, ngày giờ và giá mua của xe. Không lấy lại được.
          {fees > 0 && ` ${fees} khoản phí cảng của xe vẫn giữ, chuyển thành phí chung của shipment.`} Các xe sau được đánh lại số.
        </ConfirmDialog>
      )}
    </div>
  )
}
