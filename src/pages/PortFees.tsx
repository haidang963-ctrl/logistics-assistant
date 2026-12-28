// Trang tổng hợp Phí cảng & cược (Dang duyệt 22/12/2026, mock /mnt/project-files/mock-mobile/phi-cang-cuoc.html).
// Lọc tháng (ngày chi) / khách / nơi thu; ô Mình đã chi, Khách còn nợ, Cược đang giữ, Khách / người khác trả; xuất Excel.
// Thêm khoản phí ở tab "Phí cảng" trong chi tiết booking.
import { useEffect, useMemo, useState } from 'react'
import Icon from '../components/Icon'
import PortFeeList from '../components/PortFeeList'
import { ErrorBox, Loading, PageHeader } from '../components/ui'
import { useOrg } from '../lib/auth'
import { errorText } from '../lib/supabase'
import { useOnline, useReconnect } from '../lib/hooks'
import { loadMaster, type MasterItem } from '../lib/master'
import { useUsedNames, withUsed } from '../lib/usedNames'
import { MISSING_PORT_MSG, PLACE_HINTS, exportPortExcel, loadPortFees, portTotals, type PortFee } from '../lib/portFees'
import { monthLabel, recentMonths } from '../lib/quarantine'
import { fmtMoney } from '../lib/rates'
import { vnToday } from '../lib/time'

export default function PortFees() {
  const org = useOrg()
  const online = useOnline()
  const readOnly = !org.canEdit || !online
  const months = useMemo(() => recentMonths(13), [])
  const [month, setMonth] = useState(() => vnToday().slice(0, 7))
  const [customer, setCustomer] = useState('')
  const [place, setPlace] = useState('')
  const [master, setMaster] = useState<MasterItem[]>([])
  const used = useUsedNames()
  const customers = useMemo(() => withUsed({ customer: master, supplier: [], location: [], vehicle_type: [] }, { customer: used.customer }).customer.filter((c) => c.active), [master, used])
  const [rows, setRows] = useState<PortFee[]>([])
  const [missing, setMissing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [again, setAgain] = useState(0)
  useReconnect(() => setAgain((n) => n + 1))

  useEffect(() => { loadMaster(org.orgId, 'customer').then(setMaster).catch(() => {}) }, [org.orgId])
  useEffect(() => {
    let off = false
    setLoading(true)
    loadPortFees(org.orgId, month, customer, place)
      .then((r) => { if (!off) { setRows(r.rows); setMissing(r.missing); setError('') } })
      .catch((e) => { if (!off) setError(errorText(e)) })
      .finally(() => { if (!off) setLoading(false) })
    return () => { off = true }
  }, [org.orgId, month, customer, place, again])

  const t = portTotals(rows)
  const title = `Phí cảng & cược – ${monthLabel(month)}${customer ? ` – ${customer}` : ''}`
  const file = `Phí cảng và cược ${month.slice(5, 7)}.${month.slice(0, 4)}${customer ? ` ${customer.replace(/[\\/:*?"<>|]/g, ' ')}` : ''}.xlsx`

  return (
    <div className="pf-page">
      <PageHeader title="Port fees & deposits"
        subtitle={missing ? '' : readOnly ? (online ? 'Chỉ xem' : 'Đang mất mạng · chỉ xem') : 'Gõ thẳng như Excel · tự lưu · thêm khoản ở thẻ Chi phí trong shipment'}
        actions={<div className="kd-ctl">
          <select aria-label="Tháng" value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
          <select aria-label="Khách" value={customer} onChange={(e) => setCustomer(e.target.value)}>
            <option value="">Tất cả khách</option>
            {customers.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
          </select>
          <select aria-label="Nơi thu" value={place} onChange={(e) => setPlace(e.target.value)}>
            <option value="">Tất cả cảng</option>
            {[...new Set([...PLACE_HINTS, ...[...(used.place ?? []), ...rows.map((r) => r.place)].filter((p): p is string => !!p)])].map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <button type="button" className="btn" disabled={!rows.length}
            onClick={() => exportPortExcel(title, file, rows).catch((e) => setError(errorText(e)))}>
            <Icon name="download" size={16} /> Xuất Excel
          </button>
        </div>} />
      <ErrorBox>{error}</ErrorBox>
      {missing && <div className="alert warn" role="alert">{MISSING_PORT_MSG}</div>}
      {loading ? <Loading /> : !missing && (
        <>
          <div className="pf-tiles">
            <div><span>Mình đã chi</span><strong>{fmtMoney(t.paid) || '0'}</strong></div>
            <div className="owe"><span>Khách còn nợ · {t.owedCount} khoản</span><strong>{fmtMoney(t.owed) || '0'}</strong></div>
            <div className="hold"><span>Cược đang giữ · {t.holdingCount}</span><strong>{fmtMoney(t.holding) || '0'}</strong></div>
            <div className="cust"><span>{t.otherPaid ? 'Khách / người khác trả' : 'Khách tự trả'}</span><strong>{fmtMoney(t.customerPaid + t.otherPaid) || '0'}</strong></div>
          </div>
          <PortFeeList rows={rows} setRows={setRows} mode="summary" readOnly={readOnly} onError={setError} />
        </>
      )}
    </div>
  )
}
