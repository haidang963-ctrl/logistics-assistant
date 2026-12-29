// Ba thẻ còn lại của hồ sơ booking: Chi phí, Nhắc việc, Khác.
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { Head, SaveCtx } from '../../lib/boardSave'
import { updateUnit, type Booking, type BookingUnit } from '../../lib/bookings'
import { PURPOSE_LABEL, type UnitTrip } from '../../lib/brotex'
import type { HistoryRow } from '../../lib/history'
import { MISSING_PORT_MSG, addPortFee, deletePortFee, isDeposit, kindText, payerText, portTotals, type PortFee } from '../../lib/portFees'
import { cheapestBuy, findQuotedPrice, setUnitBuyPrice, type UnitBuyPrice } from '../../lib/pricing'
import { fmtMoney, moneyDigits } from '../../lib/rates'
import { SOURCE_LABEL, beforeLabel, isOverdue, type ReminderItem } from '../../lib/reminders'
import { activeTrip } from '../../lib/boardSave'
import { errorText } from '../../lib/supabase'
import { fmtDate, fmtDateTime } from '../../lib/time'
import { DateInput } from '../DateTimeInputs'
import Icon from '../Icon'
import PortFeeList, { Cell, Collected, Deposit, FeeNameLists, KindSelect, PayerSelect, useSaver } from '../PortFeeList'
import ReminderDetail, { ReminderBadges, useCanAct, useComplete } from '../ReminderDetail'
import ReminderForm from '../ReminderForm'
import { ConfirmDialog, Dialog } from '../ui'
import { L, T } from './inputs'

const money = (n: number) => fmtMoney(n) || '0'

// ---------- Chi phí ----------
export function FeesTab({ ctx, b, units, trips, fees, setFees, missing, buy, canSeeBuy, readOnly, onUnit, onBuy, phone }: {
  ctx: SaveCtx; b: Booking; units: BookingUnit[]; trips: UnitTrip[]; fees: PortFee[]; setFees: Dispatch<SetStateAction<PortFee[]>>; missing: boolean
  buy: UnitBuyPrice[]; canSeeBuy: boolean; readOnly: boolean; onUnit: (u: BookingUnit) => void; onBuy: () => Promise<void>; phone?: boolean
}) {
  const [err, setErr] = useState('')
  const [hint, setHint] = useState('')
  const [busy, setBusy] = useState(false)
  const [del, setDel] = useState<PortFee | null>(null)
  // điện thoại: khoản vừa thêm mở ra để nhập luôn
  const [fresh, setFresh] = useState<string | null>(null)
  const save = useSaver(fees, setFees, setErr)
  const t = portTotals(fees)
  const live = units.filter((u) => u.status !== 'Cancelled')
  const lines = (u: BookingUnit) => {
    const act = (['pack', 'deliver'] as const).map((p) => activeTrip(trips, u.id, p)).filter((x): x is UnitTrip => !!x)
    return act.length ? act.map((x) => ({ trip: x.id as string | null, label: PURPOSE_LABEL[x.purpose] })) : [{ trip: null as string | null, label: '' }]
  }
  const buyOf = (u: BookingUnit, trip: string | null) => { const r = buy.find((x) => x.unit_id === u.id && (x.trip_id ?? null) === trip); return r?.buy_price == null ? null : Number(r.buy_price) }
  const profit = (u: BookingUnit) => {
    const bs = lines(u).map((l) => buyOf(u, l.trip))
    return u.sell_price == null || bs.every((x) => x === null) ? null : Number(u.sell_price) - bs.reduce<number>((n, x) => n + (x ?? 0), 0)
  }
  const profits = live.map(profit).filter((x): x is number => x !== null)
  const run = async (f: () => Promise<void>) => { setErr(''); setHint(''); try { await f() } catch (e) { setErr(errorText(e)) } }
  const setSell = (u: BookingUnit, v: number | null) => run(async () => { if ((u.sell_price == null ? null : Number(u.sell_price)) !== v) onUnit(await updateUnit(u, { sell_price: v })) })
  const setBuy = (u: BookingUnit, trip: string | null, v: number | null) => run(async () => { if (buyOf(u, trip) !== v) { await setUnitBuyPrice(u.id, trip, v); await onBuy() } })
  const type = (u: BookingUnit) => u.vehicle_type || b.vehicle_type || ''
  const quote = (u: BookingUnit) => run(async () => {
    const q = await findQuotedPrice(ctx.orgId, b.customer_name, b.pickup_location ?? '', b.delivery_location ?? '', type(u))
    if (!q) return setHint('Chưa có phiếu báo giá còn hiệu lực cho khách + tuyến này.')
    await setSell(u, q.price)
    setHint(`Giá bán theo ${q.quote_code}${q.accepted ? ' (khách đã đồng ý)' : ''}.`)
  })
  const cheapest = (u: BookingUnit) => run(async () => {
    const r = await cheapestBuy(ctx.orgId, b.pickup_location ?? '', b.delivery_location ?? '', type(u))
    if (!r) return setHint('Chưa có giá NVT còn hiệu lực cho tuyến này.')
    await setBuy(u, lines(u)[0].trip, Number(r.base_price))
    setHint(`Giá mua theo NVT rẻ nhất: ${r.supplier_name}.`)
  })
  async function add() {
    setBusy(true)
    await run(async () => { const r = await addPortFee(ctx.orgId, b.id, live.length === 1 ? live[0].id : null); setFees((l) => [...l, r]); setFresh(r.id) })
    setBusy(false)
  }
  const seq = (id: string | null) => { const i = units.findIndex((u) => u.id === id); return i < 0 ? 'Cả lô' : `Xe ${i + 1}` }
  return (
    <div className="in">
      <div className="sum">
        <div><span>Mình đã chi</span><b>{money(t.paid)}</b></div>
        <div><span>Khách còn nợ</span><b className="pink">{money(t.owed)}</b></div>
        <div><span>Cược đang giữ</span><b className="cam">{money(t.holding)}</b></div>
        {canSeeBuy && <div><span>Lãi cước xe (nội bộ)</span><b className={profits.reduce((a, x) => a + x, 0) < 0 ? 'do' : 'la'}>{profits.length ? money(profits.reduce((a, x) => a + x, 0)) : '—'}</b></div>}
      </div>
      {err && <p className="loi" role="alert">{err}</p>}
      <h5>Phí & cược</h5>
      {missing ? <p className="canh">{MISSING_PORT_MSG}</p> : <>
        {phone ? <PortFeeList rows={fees} setRows={(f) => setFees(f)} mode="booking" units={units.map((u, i) => ({ id: u.id, label: `Xe ${i + 1}${u.container_no ? ` · ${u.container_no}` : ''}` }))} readOnly={readOnly} onError={setErr} openId={fresh} />
        : <><FeeNameLists rows={fees} /><table className="phi">
          <thead><tr><th style={{ width: 138 }}>Ngày chi</th><th style={{ width: 172 }}>Loại phí</th><th style={{ width: 92 }}>Xe</th><th className="num" style={{ width: 124 }}>Số tiền</th><th style={{ width: 126 }}>Ai trả</th>
            <th style={{ width: 116 }}>Số hoá đơn</th><th style={{ width: 150 }}>Theo dõi</th><th>Ghi chú</th>{!readOnly && <th style={{ width: 30 }} aria-label="Xoá" />}</tr></thead>
          <tbody>
            {fees.map((r) => (
              <tr key={r.id} data-testid="fee-row">
                <td>{readOnly ? fmtDate(r.paid_on) : <DateInput aria-label="Ngày chi" value={r.paid_on} onChange={(v) => { if (v) save(r.id, 'paid_on', v) }} />}</td>
                <td><KindSelect r={r} readOnly={readOnly} save={save} /></td>
                <td>{readOnly ? seq(r.unit_id) : <select aria-label="Xe" value={r.unit_id ?? ''} onChange={(e) => save(r.id, 'unit_id', e.target.value || null)}>
                  <option value="">Cả lô</option>{units.map((u, i) => <option key={u.id} value={u.id}>Xe {i + 1}</option>)}</select>}</td>
                <td className="num"><Cell r={r} f="amount" readOnly={readOnly} save={save} placeholder="0" /></td>
                <td><PayerSelect r={r} readOnly={readOnly} save={save} /></td>
                <td><Cell r={r} f="invoice_no" readOnly={readOnly} save={save} placeholder="Số HĐ" /></td>
                <td>{isDeposit(r.fee_kind) ? <Deposit r={r} readOnly={readOnly} save={save} />
                  : r.payer !== 'us' ? <span className="mut">{r.payer === 'customer' ? 'Khách tự trả' : `${payerText(r)} trả`}</span>
                  : <label className="ck"><Collected r={r} readOnly={readOnly} save={save} />{r.collected ? 'Đã thu' : 'Chưa thu'}</label>}</td>
                <td><Cell r={r} f="notes" readOnly={readOnly} save={save} placeholder="Ghi chú" />{r.place && <small className="mut">Nơi thu: {r.place}</small>}</td>
                {!readOnly && <td><button type="button" className="x" aria-label="Xoá khoản" title="Xoá khoản" onClick={() => setDel(r)}>✕</button></td>}
              </tr>
            ))}
            {!fees.length && <tr><td colSpan={9} className="mut trong">Chưa có khoản phí nào.</td></tr>}
          </tbody>
        </table></>}
        {!readOnly && <button type="button" className="b sm" style={{ marginTop: 10 }} disabled={busy} onClick={add}><Icon name="plus" size={15} /> Thêm khoản phí</button>}
      </>}
      <h5>Cước xe (nội bộ, chưa VAT)</h5>
      <table className="cuoc">
        <thead><tr><th>Xe</th><th className="num" style={{ width: 170 }}>Giá bán cho khách</th>{canSeeBuy && <><th className="num" style={{ width: 250 }}>Giá mua NVT</th><th className="num" style={{ width: 110 }}>Lãi</th></>}{!readOnly && <th />}</tr></thead>
        <tbody>
          {live.map((u) => {
            const p = profit(u), n = units.indexOf(u) + 1
            return (
              <tr key={u.id}>
                <td>Xe {n}</td>
                <td className="num"><Money name={`Giá bán xe ${n}`} value={u.sell_price == null ? null : Number(u.sell_price)} disabled={readOnly} onSave={(v) => setSell(u, v)} /></td>
                {canSeeBuy && <><td className="num">{lines(u).map((l) => (
                  <span key={l.trip ?? 'u'} className="mua">{l.label && <small>{l.label}</small>}<Money name={`Giá mua ${l.label ? `${l.label.toLowerCase()} ` : ''}xe ${n}`} value={buyOf(u, l.trip)} disabled={readOnly} onSave={(v) => setBuy(u, l.trip, v)} /></span>))}</td>
                  <td className={`num ${p !== null && p < 0 ? 'do' : ''}`}>{p === null ? '—' : money(p)}</td></>}
                {!readOnly && <td><button type="button" className="b txt sm lkb" onClick={() => quote(u)}>Lấy theo báo giá</button>
                  {canSeeBuy && lines(u).length === 1 && <button type="button" className="b txt sm lkb" onClick={() => cheapest(u)}>Giá NVT rẻ nhất</button>}</td>}
              </tr>
            )
          })}
          {!live.length && <tr><td colSpan={5} className="mut trong">Chưa có xe.</td></tr>}
        </tbody>
      </table>
      {hint && <p className="mut" role="status">{hint}</p>}
      {del && <ConfirmDialog title="Xoá khoản phí?" danger confirmLabel="Xoá" onCancel={() => setDel(null)}
        onConfirm={() => { const r = del; setDel(null); void run(async () => { await deletePortFee(r.id); setFees((l) => l.filter((x) => x.id !== r.id)) }) }}>
        {kindText(del)} {fmtMoney(del.amount)}, ngày {fmtDate(del.paid_on)}. Không hoàn tác được.</ConfirmDialog>}
    </div>
  )
}

function Money({ name, value, disabled, onSave }: { name: string; value: number | null; disabled: boolean; onSave: (v: number | null) => void }) {
  const [t, setT] = useState<string | null>(null)
  return <input className="i num" aria-label={name} inputMode="numeric" placeholder="—" maxLength={20} disabled={disabled} value={t ?? fmtMoney(value)}
    onFocus={() => setT(fmtMoney(value))} onChange={(e) => setT(fmtMoney(moneyDigits(e.target.value)))}
    onBlur={() => { const d = moneyDigits(t ?? ''); if (t !== null) onSave(d === '' ? null : Number(d)); setT(null) }}
    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
}

// ---------- Nhắc việc ----------
export function RemindersTab({ bookingId, items, units, readOnly, reload }: { bookingId: string; items: ReminderItem[]; units: BookingUnit[]; readOnly: boolean; reload: () => void }) {
  const [form, setForm] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [closed, setClosed] = useState(false)
  const complete = useComplete(reload)
  const canAct = useCanAct()
  const live = items.filter((r) => r.status === 'open').sort((a, z) => (a.due_at ?? '9').localeCompare(z.due_at ?? '9'))
  const done = items.filter((r) => r.status !== 'open')
  const unitNo = (r: ReminderItem) => { const i = units.findIndex((u) => u.id === r.unit_id); return i < 0 ? 'Cả lô' : `Xe ${i + 1}` }
  return (
    <div className="in">
      <table className="nv">
        <thead><tr><th style={{ width: 40 }} aria-label="Xong" /><th>Việc cần làm</th><th style={{ width: 90 }}>Xe</th><th style={{ width: 170 }}>Hạn</th><th style={{ width: 130 }}>Nhắc trước</th><th style={{ width: 220 }}>Trạng thái</th></tr></thead>
        <tbody>
          {[...live, ...(closed ? done : [])].map((r) => (
            <tr key={r.id} className={r.status !== 'open' ? 'mo' : ''}>
              <td><input type="checkbox" aria-label={`Xong: ${r.title}`} checked={r.status === 'done'} disabled={r.status !== 'open' || !canAct(r)} onChange={() => void complete(r)} /></td>
              <td><button type="button" className="viec" onClick={() => setOpen(r.id)}>{r.title}</button><small className="mut">{r.source === 'manual' ? 'Tự nhập' : SOURCE_LABEL[r.source]}</small></td>
              <td>{unitNo(r)}</td>
              <td className={isOverdue(r) ? 'do' : ''}>{fmtDateTime(r.due_at) || '—'}</td>
              <td>{beforeLabel(r.remind_before_min) || '—'}</td>
              <td>{r.status === 'open' && !isOverdue(r) && <span className="tag">Chưa xong</span>} <ReminderBadges r={r} /></td>
            </tr>
          ))}
          {!live.length && !closed && <tr><td colSpan={6} className="mut trong">Không có việc nào đang chờ.</td></tr>}
        </tbody>
      </table>
      <div className="ft">
        {!readOnly && <button type="button" className="b sm" onClick={() => setForm(true)}><Icon name="plus" size={15} /> Thêm nhắc việc</button>}
        {done.length > 0 && <button type="button" className="b txt sm" onClick={() => setClosed((x) => !x)}>{closed ? 'Ẩn' : 'Xem'} {done.length} việc đã xong / huỷ</button>}
      </div>
      {form && <ReminderForm preset={{ booking_id: bookingId }} onClose={() => setForm(false)} onSaved={() => { setForm(false); reload() }} />}
      {open && <ReminderDetail id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </div>
  )
}

// ---------- Khác ----------
const FIRST = 20
export function OtherTab({ h, creator, rows, cancelled, readOnly, busy, isNew, set, onSave, onCancel, onReopen, code, onDelete }: {
  h: Head; creator: string; rows: HistoryRow[]; cancelled: boolean; readOnly: boolean; busy: boolean; isNew: boolean
  /** booking mới: ghi thẳng vào bản nháp */
  set?: (p: Partial<Head>) => void
  onSave?: (p: { booking_date: string; internal_notes: string }) => void; onCancel?: () => void; onReopen?: () => void
  /** Dang 25/12: chỉ chủ / quản trị, chỉ shipment đã huỷ */
  code?: string; onDelete?: () => void
}) {
  const [del, setDel] = useState(false)
  const [typed, setTyped] = useState('')
  const codeOk = !!code && typed.trim().toUpperCase() === code.toUpperCase()
  const [d, setD] = useState({ booking_date: h.booking_date, internal_notes: h.internal_notes })
  const [all, setAll] = useState(false)
  const [ask, setAsk] = useState(false)
  const v = set ? h : d
  const upd = (p: Partial<typeof d>) => (set ? set(p) : setD((x) => ({ ...x, ...p })))
  // dữ liệu mới từ máy chủ (vừa lưu / tải lại) thay bản đang hiện
  const src = `${h.booking_date}|${h.internal_notes}`
  const last = useRef(src)
  useEffect(() => { if (last.current !== src) { last.current = src; setD({ booking_date: h.booking_date, internal_notes: h.internal_notes }) } }, [src, h.booking_date, h.internal_notes])
  const changed = !set && (d.booking_date !== h.booking_date || d.internal_notes.trim() !== h.internal_notes.trim())
  return (
    <div className="in khac">
      <div className="sec">
        <h4>Thông tin khác</h4>
        <div className="f">
          <L label="Ngày shipment">{readOnly ? <span>{fmtDate(v.booking_date)}</span> : <DateInput aria-label="Ngày shipment" value={v.booking_date} onChange={(x) => { if (x) upd({ booking_date: x }) }} />}</L>
          <L label="Người tạo"><T name="Người tạo" value={isNew ? 'Tài khoản đang dùng' : creator} disabled onChange={() => {}} /></L>
          <L label="Ghi chú nội bộ (không xuất cho khách)" className="sp2"><textarea className="i" rows={3} aria-label="Ghi chú nội bộ" maxLength={2000} disabled={readOnly} placeholder="Chỉ nội bộ xem" value={v.internal_notes}
            onChange={(e) => upd({ internal_notes: e.target.value })} /></L>
        </div>
        {!isNew && !readOnly && <div className="ft">
          {cancelled ? <button type="button" className="b" disabled={busy} onClick={onReopen}>Mở lại shipment</button>
            : <button type="button" className="b red" disabled={busy} onClick={() => setAsk(true)}>Huỷ shipment</button>}
          {cancelled && onDelete && <button type="button" className="b red" disabled={busy} data-testid="bk-delete" onClick={() => { setTyped(''); setDel(true) }}>Xoá shipment</button>}
          <span className="grow" /><button type="button" className="b pri" disabled={busy || !changed} onClick={() => onSave?.(d)}>Lưu</button>
        </div>}
      </div>
      <div className="sec">
        <h4>Lịch sử sửa</h4>
        {isNew ? <p className="mut">Có sau khi lưu shipment.</p> : <table>
          <thead><tr><th style={{ width: 130 }}>Thời gian</th><th style={{ width: 130 }}>Người sửa</th><th>Nội dung</th><th style={{ width: '20%' }}>Cũ</th><th style={{ width: '28%' }}>Mới</th></tr></thead>
          <tbody>{(all ? rows : rows.slice(0, FIRST)).map((r) => <tr key={r.id}><td>{fmtDateTime(r.at)}</td><td>{r.who}</td><td>{r.what}</td><td>{r.oldV}</td><td>{r.newV}</td></tr>)}
            {!rows.length && <tr><td colSpan={5} className="mut trong">Chưa có.</td></tr>}</tbody>
        </table>}
        {!all && rows.length > FIRST && <button type="button" className="lk" onClick={() => setAll(true)}>Xem hết {rows.length} dòng</button>}
      </div>
      {ask && <ConfirmDialog title="Huỷ shipment?" danger confirmLabel="Huỷ shipment" cancelLabel="Không" onCancel={() => setAsk(false)} onConfirm={() => { setAsk(false); onCancel?.() }}>
        Shipment chuyển xuống nhóm "Hủy chuyến", không mất dữ liệu. Mở lại được ở thẻ Khác.</ConfirmDialog>}
      {del && <Dialog title="Xoá hẳn shipment?" onClose={() => setDel(false)} footer={<>
          <button type="button" className="btn" onClick={() => setDel(false)}>Không</button>
          <button type="button" className="btn btn-danger" disabled={!codeOk || busy} data-testid="bk-delete-ok" onClick={() => { setDel(false); onDelete?.() }}>Xoá hẳn</button></>}>
        <p>Shipment <b>{code}</b> cùng xe / cont, phí cảng, giá sẽ bị xoá, không lấy lại được. Nhắc việc của shipment chuyển sang Đã huỷ.</p>
        <label className="field" style={{ marginTop: 12 }}>Gõ mã <b>{code}</b> để xác nhận
          <input style={{ width: '100%' }} aria-label="Gõ mã shipment để xác nhận" autoComplete="off" value={typed}
            onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && codeOk) { setDel(false); onDelete?.() } }} /></label>
      </Dialog>}
    </div>
  )
}
