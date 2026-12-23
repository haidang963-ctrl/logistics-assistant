// Trang Kiểm Dịch Y Tế (Dang duyệt 22/12/2026, mock docs/mock/kiem-dich.html): theo dõi các lần nộp hồ sơ kiểm dịch của một khách.
// Laptop: dòng SUM đậm nền xanh trên đầu bảng. Điện thoại: ô lớn Tổng số lô + Tổng tiền, 3 ô phí nhỏ, bảng vuốt ngang, cột ngày đứng yên.
// Ô gõ thẳng như Excel, lưu khi rời ô (kiểm version). "Chỉ xem" hoặc mất mạng: chỉ xem.
// Dang 22/12: cột tick Xong; lô xong xuống nhóm "Đã hoàn thành" (chữ mờ, tổng riêng, không cộng vào tổng Đang làm). Mock https://claude.ai/artifact/CYP15FfycULkyohjMGA4xU
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DateInput } from '../components/DateTimeInputs'
import Icon from '../components/Icon'
import { ConfirmDialog, EmptyState, ErrorBox, Loading, PageHeader } from '../components/ui'
import { useOrg } from '../lib/auth'
import { useOnline } from '../lib/hooks'
import { loadMaster, type MasterItem } from '../lib/master'
import {
  MISSING_TABLE_MSG, addQuarantine, pickCustomer, deleteQuarantine, exportQuarantineExcel, loadQuarantine, monthLabel, newRowDate,
  quarantineTotals, recentMonths, splitDone, updateQuarantine, type QuarantineField, type QuarantineLot,
} from '../lib/quarantine'
import { fmtMoney, moneyDigits } from '../lib/rates'
import { fmtDate, vnToday } from '../lib/time'

const CUSTOMER_KEY = 'la-kd-customer'
const MONEY: QuarantineField[] = ['fee_kd', 'fee_ops', 'fee_advance']

export default function Quarantine() {
  const org = useOrg()
  const online = useOnline()
  const readOnly = !org.canEdit || !online
  const months = useMemo(() => recentMonths(13), [])
  const [customers, setCustomers] = useState<MasterItem[]>([])
  const [customer, setCustomer] = useState('')
  const [month, setMonth] = useState(() => vnToday().slice(0, 7))
  const [rows, setRows] = useState<QuarantineLot[]>([])
  const [missing, setMissing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const [toDelete, setToDelete] = useState<QuarantineLot | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    loadMaster(org.orgId, 'customer').then((list) => {
      const active = list.filter((c) => c.active)
      setCustomers(active)
      setCustomer(pickCustomer(active.map((c) => c.name), localStorage.getItem(CUSTOMER_KEY)))
      if (!active.length) setLoading(false)
    }).catch((e) => { setError(e.message ?? String(e)); setLoading(false) })
  }, [org.orgId])

  const reload = useCallback(async () => {
    if (!customer) return
    setLoading(true)
    setError('')
    try {
      const r = await loadQuarantine(org.orgId, customer, month)
      setRows(r.rows)
      setMissing(r.missing)
    } catch (e) {
      setError((e as Error).message ?? String(e))
    } finally { setLoading(false) }
  }, [org.orgId, customer, month])
  useEffect(() => { void reload() }, [reload])

  function chooseCustomer(name: string) {
    setCustomer(name)
    localStorage.setItem(CUSTOMER_KEY, name)
    setFresh(new Set())
  }

  async function addRow() {
    setBusy(true)
    setError('')
    try {
      const r = await addQuarantine(org.orgId, customer, newRowDate(month))
      setRows((list) => [r, ...list])
      setFresh((s) => new Set(s).add(r.id))
    } catch (e) { setError((e as Error).message ?? String(e)) } finally { setBusy(false) }
  }

  // Lưu lần lượt từng dòng, luôn dùng version mới nhất (rời 2 ô liền nhau không bị báo "người khác sửa")
  const rowsRef = useRef(rows)
  useEffect(() => { rowsRef.current = rows }, [rows])
  const queue = useRef(new Map<string, Promise<void>>())
  function save(id: string, field: QuarantineField, value: string | number | boolean | null) {
    const run = async () => {
      const row = rowsRef.current.find((x) => x.id === id)
      if (!row || (row[field] ?? null) === value) return
      setError('')
      try {
        const r = await updateQuarantine(row.id, row.version, { [field]: value })
        rowsRef.current = rowsRef.current.map((x) => (x.id === r.id ? r : x))
        // Ngày nộp chuyển sang tháng khác: dòng rời khỏi bảng đang xem
        if (field === 'filed_on' && !String(value).startsWith(month)) setRows((list) => list.filter((x) => x.id !== r.id))
        else setRows((list) => list.map((x) => (x.id === r.id ? r : x)))
      } catch (e) {
        setError((e as Error).message ?? String(e))
        setRows((list) => list.map((x) => (x.id === id ? { ...x } : x))) // ô quay về giá trị đã lưu
      }
    }
    const next = (queue.current.get(id) ?? Promise.resolve()).then(run)
    queue.current.set(id, next)
  }

  async function confirmDelete() {
    const r = toDelete
    setToDelete(null)
    if (!r) return
    setError('')
    try {
      await deleteQuarantine(r.id)
      setRows((list) => list.filter((x) => x.id !== r.id))
    } catch (e) { setError((e as Error).message ?? String(e)) }
  }

  const { active, done } = splitDone(rows)
  const t = quarantineTotals(active)
  const d = quarantineTotals(done)
  const cols = readOnly ? 9 : 10
  const title = customer ? `Medical quarantine – ${customer}` : 'Medical quarantine'
  const sub = missing ? '' : readOnly ? (online ? 'Chỉ xem' : 'Đang mất mạng · chỉ xem') : 'Gõ thẳng vào ô như Excel · tự lưu khi rời ô · tick Xong khi lô xong'
  const row = (r: QuarantineLot) => (
    <QRow key={r.id} row={r} readOnly={readOnly} isNew={fresh.has(r.id)}
      onSave={(f, v) => save(r.id, f, v)} onDelete={() => setToDelete(r)} />
  )

  return (
    <div className="kd-page">
      <PageHeader title={title} subtitle={sub} actions={
        <div className="kd-ctl">
          {customers.length > 1 && (
            <select aria-label="Khách hàng" value={customer} onChange={(e) => chooseCustomer(e.target.value)}>
              {customers.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          )}
          <select aria-label="Tháng" value={month} onChange={(e) => { setMonth(e.target.value); setFresh(new Set()) }}>
            {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
          <button type="button" className="btn" disabled={!rows.length || missing}
            onClick={() => exportQuarantineExcel(customer, month, rows).catch((e) => setError(e.message ?? String(e)))}>
            <Icon name="download" size={16} /> <span className="kd-hide-phone">Xuất </span>Excel
          </button>
          {!readOnly && !missing && (
            <button type="button" className="btn btn-primary" disabled={busy || !customer} onClick={addRow}>
              <Icon name="plus" size={16} /> Thêm dòng
            </button>
          )}
        </div>
      } />

      <ErrorBox>{error}</ErrorBox>
      {missing && <div className="alert warn" role="alert">{MISSING_TABLE_MSG}</div>}

      {!customers.length && !loading ? (
        <EmptyState title="Chưa có khách hàng">Thêm khách hàng ở trang Dữ liệu &amp; Sao lưu.</EmptyState>
      ) : loading ? <Loading /> : !missing && (
        <>
          <div className="kd-sum" aria-label="Tổng tháng">
            <div className="lo"><span>Tổng số lô</span><strong>{t.lots.toLocaleString('de-DE')}</strong></div>
            <div className="tot"><span>Tổng tiền · {t.rows} lần nộp</span><strong>{fmtMoney(t.total) || '0'}</strong></div>
            <div><span>Phí KD (HĐ)</span><strong>{fmtMoney(t.feeKd) || '0'}</strong></div>
            <div><span>Phí DV OPS</span><strong>{fmtMoney(t.feeOps) || '0'}</strong></div>
            <div><span>Phí chi hộ</span><strong>{fmtMoney(t.feeAdvance) || '0'}</strong></div>
          </div>
          <div className="kd-wrap">
            <table className="kd-table">
              <thead><tr>
                <th className="kd-ck">Xong</th><th className="kd-date">Ngày nộp KD</th><th className="kd-code">Mã số lô KD</th><th className="n">Số lô</th><th className="n">Phí KD (HĐ)</th>
                <th className="n">Phí DV OPS</th><th className="n">Phí chi hộ</th><th className="n">Tổng</th><th className="kd-notes">Ghi chú</th>
                {!readOnly && <th aria-label="Xoá" />}
              </tr></thead>
              <tbody>
                <tr className="kd-sumrow">
                  <td /><td colSpan={2}>ĐANG LÀM · {t.rows} lần nộp</td>
                  <td className="n big">{t.lots.toLocaleString('de-DE')}</td>
                  <td className="n">{fmtMoney(t.feeKd) || '0'}</td><td className="n">{fmtMoney(t.feeOps) || '0'}</td>
                  <td className="n">{fmtMoney(t.feeAdvance) || '0'}</td><td className="n big tot">{fmtMoney(t.total) || '0'}</td>
                  <td />{!readOnly && <td />}
                </tr>
                {active.map(row)}
                {!active.length && (
                  <tr><td className="kd-empty" colSpan={cols}>
                    {done.length ? 'Không còn lô nào đang làm.' : `Chưa có lần nộp nào trong ${monthLabel(month).toLowerCase()}.`}
                    {!readOnly && !done.length && ' Bấm "Thêm dòng" để nhập.'}
                  </td></tr>
                )}
                {done.length > 0 && <>
                  <tr className="kd-sep"><td colSpan={cols}>Đã hoàn thành</td></tr>
                  <tr className="kd-sum2">
                    <td /><td colSpan={2}>ĐÃ XONG · {d.rows} lần nộp</td>
                    <td className="n">{d.lots.toLocaleString('de-DE')}</td>
                    <td className="n">{fmtMoney(d.feeKd) || '0'}</td><td className="n">{fmtMoney(d.feeOps) || '0'}</td>
                    <td className="n">{fmtMoney(d.feeAdvance) || '0'}</td><td className="n">{fmtMoney(d.total) || '0'}</td>
                    <td />{!readOnly && <td />}
                  </tr>
                  {done.map(row)}
                </>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {toDelete && (
        <ConfirmDialog title="Xoá dòng Kiểm Dịch Y Tế?" danger confirmLabel="Xoá" onCancel={() => setToDelete(null)} onConfirm={confirmDelete}>
          Ngày nộp {fmtDate(toDelete.filed_on)}{toDelete.lot_code ? `, mã ${toDelete.lot_code}` : ''}. Không hoàn tác được.
        </ConfirmDialog>
      )}
    </div>
  )
}

function QRow({ row, readOnly, isNew, onSave, onDelete }: {
  row: QuarantineLot; readOnly: boolean; isNew: boolean
  onSave: (f: QuarantineField, v: string | number | boolean | null) => void; onDelete: () => void
}) {
  return (
    <tr className={row.done ? 'kd-done' : isNew ? 'kd-new' : undefined}>
      <td className="kd-ck">
        <input type="checkbox" aria-label="Xong" title={row.done ? 'Bỏ tick: lô quay lên nhóm Đang làm' : 'Tick khi lô kiểm dịch xong'}
          checked={row.done} disabled={readOnly} onChange={(e) => onSave('done', e.target.checked)} />
      </td>
      <td className="kd-date">
        {readOnly ? <span className="kd-ro">{fmtDate(row.filed_on)}</span>
          : <DateInput aria-label="Ngày nộp KD" value={row.filed_on} onChange={(v) => { if (v) onSave('filed_on', v) }} />}
      </td>
      <td><Cell row={row} field="lot_code" readOnly={readOnly} placeholder="Mã số lô" onSave={onSave} /></td>
      <td className="n"><Cell row={row} field="lot_count" readOnly={readOnly} placeholder="0" onSave={onSave} /></td>
      {MONEY.map((f) => <td key={f} className="n"><Cell row={row} field={f} readOnly={readOnly} placeholder="0" onSave={onSave} /></td>)}
      <td className="n kd-total">{row.fee_kd === null && row.fee_ops === null && row.fee_advance === null ? '—' : fmtMoney(row.total)}</td>
      <td><Cell row={row} field="notes" readOnly={readOnly} placeholder="Ghi chú" onSave={onSave} /></td>
      {!readOnly && (
        <td className="kd-x"><button type="button" className="kd-del" title="Xoá dòng" aria-label="Xoá dòng" onClick={onDelete}>×</button></td>
      )}
    </tr>
  )
}

const LABELS: Partial<Record<QuarantineField, string>> = {
  lot_code: 'Mã số lô KD', lot_count: 'Số lô', fee_kd: 'Phí KD (HĐ)', fee_ops: 'Phí DV OPS', fee_advance: 'Phí chi hộ', notes: 'Ghi chú',
}

/** Một ô gõ thẳng; lưu khi rời ô. Tiền hiện 4.500.000. */
function Cell({ row, field, readOnly, placeholder, onSave }: {
  row: QuarantineLot; field: QuarantineField; readOnly: boolean; placeholder: string
  onSave: (f: QuarantineField, v: string | number | boolean | null) => void
}) {
  const isMoney = MONEY.includes(field)
  const isNum = isMoney || field === 'lot_count'
  const shown = (v: unknown) => (v === null || v === undefined ? '' : isMoney ? fmtMoney(v as number) : String(v))
  const [text, setText] = useState(shown(row[field]))
  const ref = useRef<HTMLInputElement>(null)
  // Theo giá trị đã lưu, trừ khi đang gõ trong ô này
  useEffect(() => { if (document.activeElement !== ref.current) setText(shown(row[field])) }, [row]) // eslint-disable-line react-hooks/exhaustive-deps

  function commit() {
    if (isNum) {
      const d = moneyDigits(text)
      const v = d === '' ? null : Number(d)
      if (v !== null && field === 'lot_count' && v > 100000) { setText(shown(row[field])); return }
      if (v !== null && v > 99_999_999_999_999) { setText(shown(row[field])); return }
      onSave(field, v)
    } else {
      const v = text.trim()
      onSave(field, v === '' ? null : v)
    }
  }

  return (
    <input ref={ref} aria-label={LABELS[field]} value={text} placeholder={readOnly ? '' : placeholder} readOnly={readOnly}
      inputMode={isNum ? 'numeric' : undefined} maxLength={field === 'notes' ? 1000 : field === 'lot_code' ? 100 : 20}
      onChange={(e) => setText(isMoney ? fmtMoney(moneyDigits(e.target.value)) : field === 'lot_count' ? moneyDigits(e.target.value) : e.target.value)}
      onBlur={() => { if (!readOnly) commit() }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
  )
}
