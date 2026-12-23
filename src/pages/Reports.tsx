// Phase 5B: Báo cáo (sản lượng, doanh thu & lãi, Brotex, đúng hạn) + xuất Excel đúng bảng đang xem.
import { useEffect, useMemo, useState } from 'react'
import Icon from '../components/Icon'
import { DateInput } from '../components/DateTimeInputs'
import { useToast } from '../components/toast'
import { ErrorBox, Loading, PageHeader, Segmented } from '../components/ui'
import { useOrg } from '../lib/auth'
import { useWide } from '../lib/hooks'
import {
  PERIOD_LABEL, brotexBy, exportReportExcel, loadBrotexConts, loadReportReminders, loadReportUnits, moneyBy, onTimeByKind, periodKey,
  periodLabel, volumeBy, type BrotexCont, type Period, type RRem, type RUnit,
} from '../lib/reports'
import { errorText } from '../lib/supabase'
import { fmtDate, vnToday } from '../lib/time'
import { addMonths } from '../lib/calendar'

type Tab = 'volume' | 'money' | 'brotex' | 'ontime'
interface Table { name: string; header: string[]; rows: (string | number)[][] }
const fmtN = (n: number) => n.toLocaleString('vi-VN')

export default function Reports() {
  const org = useOrg()
  const wide = useWide()
  const toast = useToast()
  const today = vnToday()
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`)
  const [to, setTo] = useState(today)
  const [period, setPeriod] = useState<Period>('month')
  const [tab, setTab] = useState<Tab>('volume')
  const [data, setData] = useState<{ units: RUnit[]; money: boolean; conts: BrotexCont[]; rems: RRem[] } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    setData(null)
    if (!from || !to || from > to) { setError('Khoảng ngày không hợp lệ.'); return }
    setError('')
    Promise.all([loadReportUnits(org.orgId, from, to), loadBrotexConts(org.orgId, from, to).catch(() => []), loadReportReminders(org.orgId, from, to)])
      .then(([u, conts, rems]) => { if (live) setData({ ...u, conts, rems }) })
      .catch((e) => { if (live) setError(errorText(e)) })
    return () => { live = false }
  }, [org.orgId, from, to])

  const tables = useMemo<Table[]>(() => {
    if (!data) return []
    const pk = (u: RUnit) => periodKey(period, u.day)
    const pl = (k: string) => periodLabel(period, k)
    if (tab === 'volume') {
      const vol = (name: string, first: string, rows: ReturnType<typeof volumeBy>): Table =>
        ({ name, header: [first, 'Số booking', 'Số xe / cont'], rows: rows.map((r) => [r.label, r.bookings, r.units]) })
      return [
        vol(`Theo ${PERIOD_LABEL[period].toLowerCase()}`, PERIOD_LABEL[period], volumeBy(data.units, pk, pl, true)),
        vol('Theo khách hàng', 'Khách hàng', volumeBy(data.units, (u) => u.customer)),
        vol('Theo nhà vận tải', 'Nhà vận tải', volumeBy(data.units, (u) => u.supplier)),
        vol('Theo tuyến', 'Tuyến', volumeBy(data.units, (u) => u.route)),
      ]
    }
    if (tab === 'money') {
      if (!data.money) return []
      const mon = (name: string, first: string, rows: ReturnType<typeof moneyBy>): Table =>
        ({ name, header: [first, 'Số xe', 'Giá bán', 'Giá mua', 'Lãi', 'Xe thiếu giá'], rows: rows.map((r) => [r.label, r.units, r.sell, r.buy, r.profit, r.missing]) })
      return [
        mon(`Theo ${PERIOD_LABEL[period].toLowerCase()}`, PERIOD_LABEL[period], moneyBy(data.units, pk, pl, true)),
        mon('Theo khách hàng', 'Khách hàng', moneyBy(data.units, (u) => u.customer)),
        mon('Theo nhà vận tải', 'Nhà vận tải', moneyBy(data.units, (u) => u.supplier)),
      ]
    }
    if (tab === 'brotex') {
      return [{ name: 'Brotex', header: [PERIOD_LABEL[period], 'Số cont', 'Neo TB (ngày)', 'Neo lâu nhất (ngày)', 'Cont neo lâu nhất'],
        rows: brotexBy(data.conts, period).map((r) => [r.label, r.conts, r.avgDays, r.maxDays, r.longest]) }]
    }
    return [{ name: 'Đúng hạn theo loại nhắc việc', header: ['Loại nhắc việc', 'Tổng', 'Trễ', 'Đúng hạn (%)'],
      rows: onTimeByKind(data.rems).map((r) => [r.label, r.total, r.late, r.onTimePct]) }]
  }, [data, tab, period])

  const tabs: { value: Tab; label: string }[] = [
    { value: 'volume', label: 'Sản lượng' }, ...(data?.money ? [{ value: 'money' as Tab, label: 'Doanh thu & lãi' }] : []),
    { value: 'brotex', label: 'Brotex' }, { value: 'ontime', label: 'Đúng hạn' },
  ]
  const totals = data && {
    bookings: new Set(data.units.map((u) => u.bookingId)).size, units: data.units.length,
    sell: data.units.reduce((s, u) => s + (u.sell !== null && u.buy !== null ? u.sell : 0), 0),
    profit: data.units.reduce((s, u) => s + (u.sell !== null && u.buy !== null ? u.sell - u.buy : 0), 0),
    missing: data.units.filter((u) => u.sell === null || u.buy === null).length,
  }
  async function exportXlsx() {
    try {
      await exportReportExcel(`bao-cao-${tabs.find((t) => t.value === tab)?.label.replace(/\W+/g, '-').toLowerCase() ?? tab}-${from}-${to}.xlsx`, tables)
      toast('Đã tải file Excel báo cáo.')
    } catch (e) { setError(errorText(e)) }
  }
  const quick = (f: string, t: string) => { setFrom(f); setTo(t) }

  return (
    <section>
      <PageHeader title="Báo cáo" subtitle={`Theo ngày giao hàng của xe (xe chưa giao: theo ngày booking) · ${fmtDate(from)} – ${fmtDate(to)}`}
        actions={<button className="btn" onClick={exportXlsx} disabled={!tables.length}><Icon name="download" /> Xuất Excel</button>} />
      <div className="card flush">
        <div className="toolbar rep-filters">
          <label className="rep-date">Từ <DateInput aria-label="Từ ngày" value={from} onChange={setFrom} /></label>
          <label className="rep-date">Đến <DateInput aria-label="Đến ngày" value={to} onChange={setTo} /></label>
          <div className="chips">
            <button className="chip" onClick={() => quick(`${today.slice(0, 7)}-01`, today)}>Tháng này</button>
            <button className="chip" onClick={() => { const p = addMonths(`${today.slice(0, 7)}-01`, -1); quick(p, lastDay(p)) }}>Tháng trước</button>
            <button className="chip" onClick={() => quick(`${today.slice(0, 4)}-01-01`, today)}>Năm nay</button>
          </div>
          {tab !== 'ontime' && <Segmented options={(['day', 'week', 'month'] as Period[]).map((p) => ({ value: p, label: PERIOD_LABEL[p] }))} value={period} onChange={setPeriod} />}
        </div>
        <div className="r-tabs" role="tablist">
          {tabs.map((t) => <button key={t.value} role="tab" aria-selected={tab === t.value} className={tab === t.value ? 'active' : ''} onClick={() => setTab(t.value)}>{t.label}</button>)}
        </div>
        {error && <div style={{ padding: 16 }}><ErrorBox>{error}</ErrorBox></div>}
        {!data && !error && <div style={{ padding: 16 }}><Loading /></div>}
        {data && totals && (tab === 'volume' || tab === 'money') && (
          <div className="rep-totals" data-testid="rep-totals">
            <div><b>{fmtN(totals.bookings)}</b><span>booking</span></div>
            <div><b>{fmtN(totals.units)}</b><span>xe / cont</span></div>
            {tab === 'money' && <>
              <div><b>{fmtN(totals.sell)}</b><span>giá bán (VND)</span></div>
              <div><b className={totals.profit < 0 ? 'danger-text' : ''}>{fmtN(totals.profit)}</b><span>lãi (VND)</span></div>
              <div><b className={totals.missing ? 'warn-text' : ''}>{fmtN(totals.missing)}</b><span>xe thiếu giá</span></div>
            </>}
          </div>
        )}
        {data && tables.map((t) => (
          <div key={t.name} className="rep-table">
            <h3>{t.name}</h3>
            {t.rows.length === 0 ? <p className="muted">Không có dữ liệu trong khoảng này.</p> : (
              <div className="table-scroll">
                <table className="table compact rep-grid" style={{ minWidth: wide ? 220 + (t.header.length - 1) * 120 : 130 + (t.header.length - 1) * 90 }}>
                  {/* Same column widths in every table of a tab: label column takes the rest, number columns fixed */}
                  <colgroup>{t.header.map((h, i) => <col key={h} className={i === 0 ? 'rep-col-label' : numCol(t, i) ? 'rep-col-num' : 'rep-col-text'} />)}</colgroup>
                  <thead><tr>{t.header.map((h, i) => <th key={h} className={i && numCol(t, i) ? 'num' : ''}>{h}</th>)}</tr></thead>
                  <tbody>{t.rows.map((r, j) => <tr key={j} className={r[0] === 'Tổng cộng' ? 'rep-total' : ''}>{r.map((c, i) => <td key={i} className={i && numCol(t, i) ? 'num' : ''}>{typeof c === 'number' ? fmtN(c) : c}</td>)}</tr>)}</tbody>
                </table>
              </div>
            )}
          </div>
        ))}
        {data && tab === 'ontime' && <p className="muted small rep-note">Trễ = hoàn thành sau Deadline, hoặc chưa hoàn thành mà đã quá Deadline. Không tính việc đã huỷ. Theo Deadline trong khoảng ngày đã chọn.</p>}
        {data && tab === 'money' && <p className="muted small rep-note">Chỉ tính xe có đủ giá bán và giá mua. Brotex: giá mua là tổng các lần điều xe.</p>}
      </div>
    </section>
  )
}

/** A column is a number column when every value in it is a number */
const numCol = (t: Table, i: number) => t.rows.every((r) => typeof r[i] === 'number')

function lastDay(first: string): string {
  return new Date(Date.UTC(+first.slice(0, 4), +first.slice(5, 7), 0)).toISOString().slice(0, 10)
}
