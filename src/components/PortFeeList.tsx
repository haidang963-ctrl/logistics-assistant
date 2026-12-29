// Danh sách Phí cảng & cược (dùng ở tab "Phí cảng" của booking và trang tổng hợp). Mock /mnt/project-files/mock-mobile/phi-cang-cuoc.html.
// Laptop: bảng gõ thẳng như Excel, dòng SUM trên đầu, lưu khi rời ô (kiểm version).
// Điện thoại: mỗi khoản là một thẻ, tick "Đã thu khách" ngay trên thẻ, bấm thẻ để sửa.
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { DateInput } from './DateTimeInputs'
import { ConfirmDialog, Dialog } from './ui'
import {
  DEPOSIT_LABEL, KINDS, KIND_LABEL, PAYER_LABEL, PLACE_HINTS, contLabel, deletePortFee, feeNames, isDeposit, kindPatch, kindText, loadFeeNames, payerPatch, payerText, portTotals, updatePortFee,
  type PortFee, type PortFeeField, type PortFeePatch,
} from '../lib/portFees'
import { uniqNames, useUsedNames } from '../lib/usedNames'
import { useOrg } from '../lib/auth'
import { fmtMoney, moneyDigits } from '../lib/rates'
import { fmtDate, vnToday } from '../lib/time'
import { combo } from '../lib/combo'

type Val = string | number | boolean | null
export interface UnitOpt { id: string; label: string }

/** Lưu từng ô, lần lượt theo dòng, luôn dùng version mới nhất */
export function useSaver(rows: PortFee[], setRows: Dispatch<SetStateAction<PortFee[]>>, onError: (m: string) => void) {
  const ref = useRef(rows)
  useEffect(() => { ref.current = rows }, [rows])
  const queue = useRef(new Map<string, Promise<void>>())
  return (id: string, field: PortFeeField, value: Val, patch: PortFeePatch = { [field]: value }) => {
    const run = async () => {
      const row = ref.current.find((x) => x.id === id)
      if (!row || (Object.keys(patch) as PortFeeField[]).every((k) => (row[k] ?? null) === (patch[k] ?? null))) return
      onError('')
      try {
        const r = await updatePortFee(row.id, row.version, patch)
        ref.current = ref.current.map((x) => (x.id === r.id ? r : x))
        setRows((list) => list.map((x) => (x.id === r.id ? r : x)))
      } catch (e) {
        onError((e as Error).message ?? String(e))
        setRows((list) => list.map((x) => (x.id === id ? { ...x } : x)))
      }
    }
    const next = (queue.current.get(id) ?? Promise.resolve()).then(run)
    queue.current.set(id, next)
  }
}

export default function PortFeeList({ rows, setRows, mode, units = [], readOnly, onError, openId }: {
  rows: PortFee[]; setRows: Dispatch<SetStateAction<PortFee[]>>; mode: 'booking' | 'summary'
  units?: UnitOpt[]; readOnly: boolean; onError: (m: string) => void; /** điện thoại: khoản vừa thêm, mở ra nhập luôn */ openId?: string | null
}) {
  const save = useSaver(rows, setRows, onError)
  const used = useUsedNames()
  const [toDelete, setToDelete] = useState<PortFee | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [opened, setOpened] = useState(openId)
  if (openId !== opened) { setOpened(openId); if (openId) setEditing(openId) }
  const t = portTotals(rows)
  const sum = mode === 'summary'
  const cols = (sum ? 12 : 10) + (readOnly ? 0 : 1)
  const editRow = rows.find((r) => r.id === editing)

  async function remove() {
    const r = toDelete
    setToDelete(null)
    if (!r) return
    onError('')
    try {
      await deletePortFee(r.id)
      setRows((list) => list.filter((x) => x.id !== r.id))
      setEditing(null)
    } catch (e) { onError((e as Error).message ?? String(e)) }
  }

  return (
    <>
      <datalist id="pf-places">{uniqNames([...PLACE_HINTS, ...(used.place ?? []), ...rows.map((r) => r.place)]).map((p) => <option key={p} value={p} />)}</datalist>
      <FeeNameLists rows={rows} />
      <div className="pf-wrap only-desktop">
        <table className="pf-table">
          <thead><tr>
            <th>Ngày chi</th>{sum && <><th>Shipment</th><th>Khách</th></>}<th>Cont</th><th>Loại phí</th><th>Nơi thu</th><th>Ai trả</th>
            <th className="n">Số tiền</th><th>Số HĐ</th><th className="c">Đã thu khách</th><th>Cược</th>{!sum && <th>Ghi chú</th>}
            {!readOnly && <th aria-label="Xoá" />}
          </tr></thead>
          <tbody>
            <tr className="pf-sum">
              <td colSpan={sum ? 7 : 5}>SUM · Mình chi · {t.count} khoản</td>
              <td className="n">{fmtMoney(t.paid) || '0'}</td>
              <td colSpan={cols - (sum ? 8 : 6)} className="pf-sum-note">
                Khách còn nợ {fmtMoney(t.owed) || '0'} · Cược đang giữ {fmtMoney(t.holding) || '0'}{t.customerPaid ? ` · Khách tự trả ${fmtMoney(t.customerPaid)}` : ''}{t.otherPaid ? ` · Người khác trả ${fmtMoney(t.otherPaid)}` : ''}
              </td>
            </tr>
            {rows.map((r) => (
              <tr key={r.id} className={`${r.payer !== 'us' ? 'pf-cust' : ''}`}>
                <td className="pf-date">{readOnly ? <span className="pf-ro">{fmtDate(r.paid_on)}</span>
                  : <DateInput aria-label="Ngày chi" value={r.paid_on} onChange={(v) => { if (v) save(r.id, 'paid_on', v) }} />}</td>
                {sum && <><td className="pf-ro">{r.bookings?.booking_code ?? ''}</td><td className="pf-ro">{r.bookings?.customer_name ?? ''}</td></>}
                <td>{sum || readOnly ? <span className="pf-ro">{contLabel(r)}</span> : <UnitSelect r={r} units={units} save={save} />}</td>
                <td><KindSelect r={r} readOnly={readOnly} save={save} /></td>
                <td><Cell r={r} f="place" readOnly={readOnly} save={save} placeholder="Cát Lái…" list="pf-places" /></td>
                <td><PayerSelect r={r} readOnly={readOnly} save={save} /></td>
                <td className="n"><Cell r={r} f="amount" readOnly={readOnly} save={save} placeholder="0" /></td>
                <td><Cell r={r} f="invoice_no" readOnly={readOnly} save={save} placeholder="Số HĐ" /></td>
                <td className="c"><Collected r={r} readOnly={readOnly} save={save} /></td>
                <td><Deposit r={r} readOnly={readOnly} save={save} /></td>
                {!sum && <td><Cell r={r} f="notes" readOnly={readOnly} save={save} placeholder="Ghi chú" /></td>}
                {!readOnly && <td className="pf-x"><button type="button" className="kd-del" aria-label="Xoá khoản" title="Xoá khoản" onClick={() => setToDelete(r)}>×</button></td>}
              </tr>
            ))}
            {!rows.length && <tr><td className="kd-empty" colSpan={cols}>Chưa có khoản phí nào.</td></tr>}
          </tbody>
        </table>
      </div>

      <ul className="pf-cards only-mobile">
        {rows.map((r) => (
          <li key={r.id} className={`pf-card ${r.payer !== 'us' ? 'pf-cust' : ''}`}>
            <button type="button" className="pf-card-main" onClick={() => setEditing(r.id)} aria-label={`Sửa ${kindText(r)}`}>
              <span className="pf-card-top"><b>{kindText(r)}</b><b className="pf-amt">{fmtMoney(r.amount) || '0'}</b></span>
              <span className="pf-card-line">{[sum && r.bookings?.booking_code, sum && r.bookings?.customer_name, contLabel(r), r.place, payerText(r)].filter(Boolean).join(' · ')}</span>
              <span className="pf-card-line">{[r.invoice_no && `HĐ ${r.invoice_no}`, fmtDate(r.paid_on),
                r.deposit_state && (r.deposit_state === 'refunded' && r.refunded_on ? `Đã hoàn ${fmtDate(r.refunded_on)}` : DEPOSIT_LABEL[r.deposit_state]),
                r.notes].filter(Boolean).join(' · ')}</span>
            </button>
            {r.payer === 'us' && <label className="pf-card-ck"><Collected r={r} readOnly={readOnly} save={save} /> Đã thu khách</label>}
          </li>
        ))}
        {!rows.length && <li className="pf-card-empty">Chưa có khoản phí nào.</li>}
      </ul>

      {editRow && (
        <Dialog title={kindText(editRow)} onClose={() => setEditing(null)}
          footer={<>
            {!readOnly && <button type="button" className="btn btn-danger" onClick={() => setToDelete(editRow)}>Xoá</button>}
            <button type="button" className="btn btn-primary" onClick={() => setEditing(null)}>Xong</button>
          </>}>
          <div className="pf-form">
            <label>Ngày chi{readOnly ? <span className="pf-ro">{fmtDate(editRow.paid_on)}</span>
              : <DateInput aria-label="Ngày chi" value={editRow.paid_on} onChange={(v) => { if (v) save(editRow.id, 'paid_on', v) }} />}</label>
            {!sum && <label>Cont{readOnly ? <span className="pf-ro">{contLabel(editRow)}</span> : <UnitSelect r={editRow} units={units} save={save} />}</label>}
            <label>Loại phí<KindSelect r={editRow} readOnly={readOnly} save={save} /></label>
            <label>Nơi thu<Cell r={editRow} f="place" readOnly={readOnly} save={save} placeholder="Cát Lái…" list="pf-places" /></label>
            <label>Ai trả<PayerSelect r={editRow} readOnly={readOnly} save={save} /></label>
            <label>Số tiền<Cell r={editRow} f="amount" readOnly={readOnly} save={save} placeholder="0" /></label>
            <label>Số HĐ<Cell r={editRow} f="invoice_no" readOnly={readOnly} save={save} placeholder="Số HĐ" /></label>
            {isDeposit(editRow.fee_kind) && <label>Cược<Deposit r={editRow} readOnly={readOnly} save={save} /></label>}
            <label>Ghi chú<Cell r={editRow} f="notes" readOnly={readOnly} save={save} placeholder="Ghi chú" /></label>
          </div>
        </Dialog>
      )}

      {toDelete && (
        <ConfirmDialog title="Xoá khoản phí?" danger confirmLabel="Xoá" onCancel={() => setToDelete(null)} onConfirm={remove}>
          {kindText(toDelete)} {fmtMoney(toDelete.amount)}, ngày {fmtDate(toDelete.paid_on)}. Không hoàn tác được.
        </ConfirmDialog>
      )}
    </>
  )
}

export type Save = (id: string, f: PortFeeField, v: Val, /** ghi nhiều cột một lần */ patch?: PortFeePatch) => void

/** Danh sách của ô Ai trả / Loại phí: mục có sẵn, tên đã từng gõ, rồi dòng để gõ tay */
export function FeeNameLists({ rows }: { rows: PortFee[] }) {
  const { orgId } = useOrg()
  const [old, setOld] = useState<{ payers: string[]; kinds: string[] }>({ payers: [], kinds: [] })
  useEffect(() => { let on = true; loadFeeNames(orgId).then((n) => { if (on) setOld((o) => ({ payers: [...o.payers, ...n.payers], kinds: [...o.kinds, ...n.kinds] })) }).catch(() => {}); return () => { on = false } }, [orgId])
  const now = feeNames(rows)
  // Tên vừa gõ rồi đổi lại vẫn còn trong danh sách
  const add = { payers: now.payers.filter((x) => !old.payers.includes(x)), kinds: now.kinds.filter((x) => !old.kinds.includes(x)) }
  if (add.payers.length || add.kinds.length) setOld({ payers: [...old.payers, ...add.payers], kinds: [...old.kinds, ...add.kinds] })
  const opts = (fixed: string[], names: string[], free: string) => <>
    {[...fixed, ...uniqNames(names).filter((x) => !fixed.includes(x))].map((x) => <option key={x} value={x} />)}<option value={free} data-free="" /></>
  return <><datalist id="pf-payers">{opts([PAYER_LABEL.us, PAYER_LABEL.customer], old.payers, 'Gõ tên người khác…')}</datalist><datalist id="pf-kinds">{opts(KINDS.filter((k) => k !== 'other').map((k) => KIND_LABEL[k]), old.kinds, 'Gõ tên phí khác…')}</datalist></>
}

export function Cell({ r, f, readOnly, save, placeholder, list }: {
  r: PortFee; f: 'place' | 'amount' | 'invoice_no' | 'notes'; readOnly: boolean; save: Save; placeholder: string; list?: string
}) {
  const money = f === 'amount'
  const shown = (v: unknown) => (v === null || v === undefined ? '' : money ? fmtMoney(v as number) : String(v))
  const [text, setText] = useState(shown(r[f]))
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (document.activeElement !== ref.current) setText(shown(r[f])) }, [r]) // eslint-disable-line react-hooks/exhaustive-deps
  function commit() {
    if (money) {
      const d = moneyDigits(text)
      const v = d === '' ? null : Number(d)
      if (v !== null && v > 99_999_999_999_999) { setText(shown(r[f])); return }
      save(r.id, f, v)
    } else save(r.id, f, text.trim() === '' ? null : text.trim())
  }
  return (
    <input ref={ref} value={text} readOnly={readOnly} placeholder={readOnly ? '' : placeholder} {...combo(readOnly ? undefined : list)}
      inputMode={money ? 'decimal' : undefined} maxLength={f === 'notes' ? 1000 : f === 'place' ? 200 : money ? 24 : 100}
      aria-label={{ place: 'Nơi thu', amount: 'Số tiền', invoice_no: 'Số HĐ', notes: 'Ghi chú' }[f]}
      onChange={(e) => setText(money ? fmtMoney(moneyDigits(e.target.value)) : e.target.value)}
      onBlur={() => { if (!readOnly) commit() }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
  )
}

/** Một ô vừa chọn vừa gõ tay (Dang 28/12): bấm vào hiện danh sách, dòng cuối "Gõ tên khác…"; chọn hay gõ xong thì lưu luôn */
function PickOrType({ label, list, shown, hint, onSave }: { label: string; list: string; shown: string; hint: string; onSave: (text: string) => void }) {
  const [text, setText] = useState(shown)
  const [prev, setPrev] = useState(shown)
  if (prev !== shown) { setPrev(shown); setText(shown) }
  const fresh = useRef(false) // vừa bấm vào ô: bôi đen để gõ là thay luôn
  return (
    <input className="pick" aria-label={label} value={text} placeholder={hint} title={text} maxLength={100} {...combo(list)} data-combo-done=""
      onFocus={() => { fresh.current = true }} onClick={(e) => { if (fresh.current) e.currentTarget.select(); fresh.current = false }}
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => { const v = e.target.value.trim(); setText(v || shown); if (v && v !== shown) onSave(v) }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
  )
}
export function KindSelect({ r, readOnly, save }: { r: PortFee; readOnly: boolean; save: Save }) {
  if (readOnly) return <span className="pf-ro">{kindText(r)}</span>
  return <PickOrType label="Loại phí" list="pf-kinds" shown={kindText(r)} hint="Gõ tên phí" onSave={(v) => { const p = kindPatch(v); save(r.id, 'fee_kind', p.fee_kind, p) }} />
}
export function PayerSelect({ r, readOnly, save }: { r: PortFee; readOnly: boolean; save: Save }) {
  if (readOnly) return <span className="pf-ro">{payerText(r)}</span>
  return <PickOrType label="Ai trả" list="pf-payers" shown={payerText(r)} hint="Gõ tên người trả" onSave={(v) => { const p = payerPatch(v); save(r.id, 'payer', p.payer, p) }} />
}
function UnitSelect({ r, units, save }: { r: PortFee; units: UnitOpt[]; save: Save }) {
  return (
    <select aria-label="Cont" value={r.unit_id ?? ''} onChange={(e) => save(r.id, 'unit_id', e.target.value || null)}>
      <option value="">CFS / không cont</option>
      {units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
    </select>
  )
}
export function Collected({ r, readOnly, save }: { r: PortFee; readOnly: boolean; save: Save }) {
  if (r.payer !== 'us') return <span className="muted">—</span>
  return <input type="checkbox" className="pf-ck" aria-label="Đã thu khách" checked={r.collected} disabled={readOnly}
    onChange={(e) => save(r.id, 'collected', e.target.checked)} />
}
export function Deposit({ r, readOnly, save }: { r: PortFee; readOnly: boolean; save: Save }) {
  if (!isDeposit(r.fee_kind)) return <span className="muted">—</span>
  if (readOnly) return <span className="pf-ro">{r.deposit_state === 'refunded' ? `Đã hoàn${r.refunded_on ? ` ${fmtDate(r.refunded_on)}` : ''}` : 'Đang giữ'}</span>
  return (
    <span className="pf-dep">
      <select aria-label="Cược" className={r.deposit_state === 'refunded' ? 'pf-done' : 'pf-hold'} value={r.deposit_state ?? 'holding'}
        onChange={(e) => {
          save(r.id, 'deposit_state', e.target.value)
          if (e.target.value === 'refunded' && !r.refunded_on) save(r.id, 'refunded_on', vnToday()) // ngày hoàn mặc định hôm nay
        }}>
        <option value="holding">{DEPOSIT_LABEL.holding}</option><option value="refunded">{DEPOSIT_LABEL.refunded}</option>
      </select>
      {r.deposit_state === 'refunded' && <DateInput aria-label="Ngày hoàn" value={r.refunded_on ?? ''} onChange={(v) => save(r.id, 'refunded_on', v || null)} />}
    </span>
  )
}
