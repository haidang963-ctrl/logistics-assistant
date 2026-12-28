// Đầu booking: tên khách, khu vực đóng hàng, tuyến, loại hình, ngày dự kiến gom từ các xe, nhà vận tải, ghi chú.
import { useState } from 'react'
import { dateGroupName, dateGroupShort, dateGroupText, dateGroups } from '../../lib/board'
import type { Head, SaveCtx } from '../../lib/boardSave'
import type { TransportType } from '../../lib/database.types'
import { TRANSPORT_LABEL } from '../../lib/labels'
import type { MasterItem } from '../../lib/master'
import Icon from '../Icon'
import Status3 from '../Status3'
import { AreaChips, AreaPicker, Arrow, L, T } from './inputs'

const names = (l: MasterItem[]) => l.filter((x) => x.active).map((x) => x.name)
const TYPES: TransportType[] = ['Import', 'Export', 'Domestic', 'Other']
const MAX_LINES = 3

export default function HeadCard({ h, set, code, status, typeText, mix, units, editing, isNew, readOnly, busy, brxWarn, ctx, onEdit, onUndo, onSave, onClose, onNote, onCopy, phone }: {
  h: Head; set: (p: Partial<Head>) => void; code?: string; status?: string; typeText: string; mix: string
  units: { status: string; pickup_at: string | null; delivery_at: string | null }[]
  editing: boolean; isNew: boolean; readOnly: boolean; busy: boolean; brxWarn: boolean; ctx: SaveCtx
  onEdit: () => void; onUndo: () => void; onSave: () => void; onClose: () => void; onNote: (v: string) => void
  /** Dang 28/12: mở New shipment điền sẵn từ shipment này */
  onCopy?: () => void
  /** điện thoại: mỗi ô một nhãn, nút Lưu nằm ở thanh dưới (OpenBooking) */
  phone?: boolean
}) {
  const [all, setAll] = useState(false)
  const imp = h.transport_type === 'Import'
  const groups = dateGroups(units)
  const shown = all || groups.length <= MAX_LINES ? groups : groups.slice(0, MAX_LINES)
  const rest = groups.slice(shown.length).reduce((n, g) => n + g.n, 0)
  const warn = brxWarn && <p className="canh" role="alert">Khách Brotex: chọn loại hình Nội địa thì mới có tài xế đóng hàng / kéo giao riêng và ngày neo cho từng cont.</p>
  const typePick = (
    <select className="i" aria-label="Loại hình" style={phone ? undefined : { width: 150 }} value={h.transport_type} onChange={(e) => set({ transport_type: e.target.value as TransportType })}>
      {TYPES.map((t) => <option key={t} value={t} disabled={t === 'Other' && !ctx.has21}>{t === 'Other' ? 'Khác (nhập tay)' : TRANSPORT_LABEL[t]}</option>)}
    </select>
  )
  const otherType = h.transport_type === 'Other' && <T name="Loại hình khác" placeholder="Gõ loại hình" width={phone ? undefined : 170} max={60} value={h.transport_type_other} onChange={(v) => set({ transport_type_other: v })} />
  const note = (
    <label className="note"><b>Ghi chú</b>
      <NoteBox key={editing ? 'edit' : h.note} value={h.note} live={editing} disabled={readOnly || busy} onChange={(v) => (editing ? set({ note: v }) : onNote(v))} /></label>
  )
  const more = groups.length > MAX_LINES && <button type="button" className="lk" onClick={() => setAll((x) => !x)}>{all ? 'Thu gọn' : `+ ${rest} xe khác`}</button>
  if (phone && editing) return (
    <div className="bh sua">
      <L label="Tên khách *"><T name="Tên khách hàng" className="big" placeholder="Chọn hoặc gõ tên khách" value={h.customer_name} list={names((ctx.hints ?? ctx.master).customer)} onChange={(v) => set({ customer_name: v })} /></L>
      <div className="hai">
        <L label="Từ"><T name="Từ: điểm lấy hàng" placeholder="Điểm lấy hàng" value={h.pickup_location} list={names((ctx.hints ?? ctx.master).location)} onChange={(v) => set({ pickup_location: v })} /></L>
        <L label="Đến"><T name="Đến: điểm giao hàng" placeholder="Điểm giao hàng" value={h.delivery_location} list={names((ctx.hints ?? ctx.master).location)} onChange={(v) => set({ delivery_location: v })} /></L>
      </div>
      <div className="nhan">Khu vực đóng hàng <small>(chọn nhiều, để trống được)</small></div>
      <AreaChips value={h.packing_area} onChange={(v) => set({ packing_area: v })} />
      <L label="Loại hình">{typePick}</L>
      {otherType}{warn}
      <L label="Nhà vận tải"><T name="Nhà vận tải" placeholder="Chọn hoặc gõ tên" value={h.supplier_name} list={names((ctx.hints ?? ctx.master).supplier)} onChange={(v) => set({ supplier_name: v })} /></L>
      {note}
    </div>
  )
  if (phone) return (
    <>
      <div className={`bh ${status === 'Cancelled' ? 'k-hc' : status === 'Delivered' || status === 'Completed' ? 'k-dg' : ''}`}>
        <div className="dong"><h1 className="nm">{h.customer_name}{h.packing_area ? ` - ${h.packing_area}` : ''}</h1>
          {!readOnly && <span className="nut"><button type="button" className="b sm" disabled={busy} onClick={onEdit}><Icon name="edit" size={14} /> Sửa</button>
            {onCopy && <button type="button" className="b sm" disabled={busy} onClick={onCopy} data-testid="copy-booking"><Icon name="copy" size={14} /> Nhân bản</button>}</span>}</div>
        <div className="l"><span className="code">{code}</span><Status3 status={status ?? ''} /></div>
        <div className="l">{[[h.pickup_location, h.delivery_location].filter(Boolean).join(' → ') || 'Chưa có tuyến', mix, typeText].join(' · ')}</div>
        {h.supplier_name && <div className="l m">Nhà vận tải: {h.supplier_name}</div>}
        <div className="dts" data-testid="head-dates">
          {shown.map((g, i) => <div key={i}>{groups.length > 1 && <b>{dateGroupName(g)}: </b>}{dateGroupShort(g, imp)}</div>)}
          {more}
        </div>
      </div>
      {note}
    </>
  )
  return (
    <div className="bh">
      <div className="act">
        {editing ? <>
          <button type="button" className="b sm" disabled={busy} onClick={isNew ? onClose : onUndo}>{isNew ? 'Huỷ' : 'Bỏ thay đổi'}</button>
          <button type="button" className="b pri sm" disabled={busy} onClick={onSave}>{busy ? 'Đang lưu…' : 'Lưu shipment'}</button>
        </> : <>
          {!readOnly && <button type="button" className="b sm" disabled={busy} onClick={onEdit}><Icon name="edit" size={14} /> Sửa shipment</button>}
          {!readOnly && onCopy && <button type="button" className="b sm" disabled={busy} onClick={onCopy} title="Mở New shipment điền sẵn khách, tuyến, loại xe; ngày và giá để trống" data-testid="copy-booking"><Icon name="copy" size={14} /> Nhân bản</button>}
          <button type="button" className="b txt sm" onClick={onClose}>Thu lại <Arrow dir="up" /></button>
        </>}
      </div>
      {editing ? (
        <div className="l one"><T name="Tên khách hàng" className="big" width={300} placeholder="Tên khách hàng *" value={h.customer_name} list={names((ctx.hints ?? ctx.master).customer)} onChange={(v) => set({ customer_name: v })} />
          <AreaPicker value={h.packing_area} onChange={(v) => set({ packing_area: v })} /></div>
      ) : <button type="button" className="nm" aria-expanded="true" title="Bấm để thu lại" onClick={onClose}>{h.customer_name}{h.packing_area ? ` - ${h.packing_area}` : ''}</button>}
      <div className="l">{code ? <><span className="code">{code}</span><Status3 status={status ?? ''} /></> : <span className="auto">Số shipment: máy tự đặt khi lưu</span>}</div>
      {editing ? (
        <div className="l">
          <T name="Từ: điểm lấy hàng" placeholder="Từ: điểm lấy hàng" width={250} value={h.pickup_location} list={names((ctx.hints ?? ctx.master).location)} onChange={(v) => set({ pickup_location: v })} /> →
          <T name="Đến: điểm giao hàng" placeholder="Đến: điểm giao hàng" width={250} value={h.delivery_location} list={names((ctx.hints ?? ctx.master).location)} onChange={(v) => set({ delivery_location: v })} /> ·
          <span className="auto">{mix} (theo thẻ xe)</span> ·
          {typePick}
          {otherType}
        </div>
      ) : <div className="l">{[[h.pickup_location, h.delivery_location].filter(Boolean).join(' → ') || 'Chưa có tuyến', mix, typeText].join(' · ')}</div>}
      {warn}
      {isNew && !units.some((u) => u.pickup_at || u.delivery_at)
        ? <div className="l"><span className="auto">{imp ? 'Pickup' : 'Đóng'} dự kiến · Giao dự kiến: tự gom từ thẻ xe</span></div>
        : <div className="dts" data-testid="head-dates">
            {shown.map((g, i) => <div key={i}>{groups.length > 1 && <b>{g.n} xe: </b>}{dateGroupText(g, imp).replace(/^c/, (c) => (groups.length > 1 ? c : 'C'))}</div>)}
            {more}
          </div>}
      <div className="l m">Nhà vận tải: {editing ? <T name="Nhà vận tải" placeholder="Chọn nhà vận tải" width={220} value={h.supplier_name} list={names((ctx.hints ?? ctx.master).supplier)} onChange={(v) => set({ supplier_name: v })} /> : h.supplier_name || '—'}</div>
      {note}
    </div>
  )
}

/** Đang sửa booking: theo từng chữ. Ngoài ra: rời ô (hoặc Ctrl+Enter) là lưu. */
function NoteBox({ value, live, disabled, onChange }: { value: string; live: boolean; disabled: boolean; onChange: (v: string) => void }) {
  const [t, setT] = useState(value)
  return <textarea rows={1} aria-label="Ghi chú" value={live ? value : t} disabled={disabled} maxLength={2000} placeholder="Ghi chung cho cả lô; riêng xe nào thì ghi rõ"
    onChange={(e) => (live ? onChange(e.target.value) : setT(e.target.value))}
    onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.blur(); else if (e.key === 'Escape') { setT(value) } }}
    onBlur={() => { if (!live && t.trim() !== value.trim()) onChange(t) }} />
}
