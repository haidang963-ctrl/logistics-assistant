// Reports (Dang duyệt 23/12, mẫu docs/mock/shipment/3-reports): 4 số + 4 biểu đồ, bảng chi tiết mở khi cần.
// Phase 5B: Báo cáo (sản lượng, doanh thu & lãi, Brotex, đúng hạn) + xuất Excel đúng bảng đang xem.
import { useCallback, useEffect, useMemo, useState } from 'react'
import Icon from '../components/Icon'
import { DateInput } from '../components/DateTimeInputs'
import { useToast } from '../components/toast'
import { BLUE, Bars, ChartCard, Columns, ORANGE, type Serie } from '../components/Charts'
import { ErrorBox, Loading, Segmented } from '../components/ui'
import { useOrg } from '../lib/auth'
import { isOffline } from '../lib/offlineData'
import { useReconnect, useWide } from '../lib/hooks'
import {
  PERIOD_LABEL, brotexBy, exportReportExcel, loadBrotexConts, loadReportReminders, loadReportUnits, moneyBy, onTimeByKind, periodKey,
  periodLabel, periodsBetween, volumeBy, type BrotexCont, type Period, type RRem, type RUnit,
} from '../lib/reports'
import { errorText } from '../lib/supabase'
import { vnToday } from '../lib/time'
import { addMonths } from '../lib/calendar'

type Tab = 'volume' | 'money' | 'brotex' | 'ontime'
interface Table { name: string; header: string[]; rows: (string | number)[][] }
const fmtN = (n: number) => n.toLocaleString('vi-VN')

export default function Reports() {
  const org = useOrg()
  const wide = useWide()
  const toast = useToast()
  const today = vnToday()
  const [from, setFrom] = useState(() => addMonths(`${today.slice(0, 7)}-01`, -5))
  const [to, setTo] = useState(today)
  const [period, setPeriod] = useState<Period>('month')
  const [detail, setDetail] = useState(false)
  const [tab, setTab] = useState<Tab>('volume')
  const [data, setData] = useState<{ units: RUnit[]; money: boolean; off: boolean; conts: BrotexCont[]; rems: RRem[] } | null>(null)
  const [error, setError] = useState('')
  const [again, setAgain] = useState(0)
  useReconnect(() => setAgain((n) => n + 1))

  useEffect(() => {
    let live = true
    setData(null)
    if (!from || !to || from > to) { setError('Khoảng ngày không hợp lệ.'); return }
    setError('')
    const off = isOffline()
    Promise.all([loadReportUnits(org.orgId, from, to), loadBrotexConts(org.orgId, from, to).catch(() => []), loadReportReminders(org.orgId, from, to)])
      .then(([u, conts, rems]) => { if (live) setData({ ...u, conts, rems, off }) })
      .catch((e) => { if (live) setError(errorText(e)) })
    return () => { live = false }
  }, [org.orgId, from, to, again])

  const tablesOf = useCallback((tab: Tab): Table[] => {
    if (!data) return []
    const pk = (u: RUnit) => periodKey(period, u.day)
    const pl = (k: string) => periodLabel(period, k)
    if (tab === 'volume') {
      const vol = (name: string, first: string, rows: ReturnType<typeof volumeBy>): Table =>
        ({ name, header: [first, 'Số shipment', 'Số xe / cont'], rows: rows.map((r) => [r.label, r.bookings, r.units]) })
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
  }, [data, period])
  const tables = useMemo(() => tablesOf(tab), [tablesOf, tab])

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
      // Mọi bảng trong một file, mỗi bảng một trang
      const all = tabs.flatMap((x) => tablesOf(x.value).map((tb) => ({ ...tb, name: x.value === 'volume' ? `Sản lượng ${tb.name.toLowerCase()}` : x.value === 'money' ? `Tiền ${tb.name.toLowerCase()}` : tb.name })))
      await exportReportExcel(`reports-${from}-${to}.xlsx`, all)
      toast('Đã tải file Excel báo cáo.')
    } catch (e) { setError(errorText(e)) }
  }
  const month1 = `${today.slice(0, 7)}-01`
  const presets = [
    { value: 'm', label: 'Tháng này', from: month1 }, { value: '6', label: '6 tháng', from: addMonths(month1, -5) }, { value: 'y', label: 'Năm nay', from: `${today.slice(0, 4)}-01-01` },
  ]
  const preset = to === today ? presets.find((p) => p.from === from)?.value ?? null : null

  // Khoảng ngắn (tới ~2 tháng) vẽ theo tuần, dài hơn vẽ theo tháng
  const chart = useMemo(() => {
    if (!data) return null
    const by: Period = Date.parse(to) - Date.parse(from) <= 62 * 86400_000 ? 'week' : 'month'
    const keys = periodsBetween(by, from, to)
    const pk = (u: RUnit) => periodKey(by, u.day)
    const vol = new Map(volumeBy(data.units, pk).map((x) => [x.key, x.bookings]))
    const mon = new Map(moneyBy(data.units, pk).map((x) => [x.key, x]))
    const many = keys.length > 0 && keys[0].slice(0, 4) !== keys[keys.length - 1].slice(0, 4)
    const money: Serie[] = [
      { name: 'Doanh thu', color: BLUE, values: keys.map((k) => (mon.get(k)?.sell ?? 0) / 1e6) },
      { name: 'Lãi', color: ORANGE, values: keys.map((k) => (mon.get(k)?.profit ?? 0) / 1e6) },
    ]
    const ontime = onTimeByKind(data.rems)
    return {
      word: by === 'week' ? 'tuần' : 'tháng',
      labels: keys.map((k) => by === 'week' ? `${k.slice(8, 10)}/${k.slice(5, 7)}` : `T${+k.slice(5, 7)}${many ? `/${k.slice(2, 4)}` : ''}`),
      tips: keys.map((k) => `${by === 'week' ? 'Tuần ' : 'Tháng '}${periodLabel(by, k)}`),
      volume: [{ name: 'Shipment', color: BLUE, values: keys.map((k) => vol.get(k) ?? 0) }] as Serie[], money,
      customers: volumeBy(data.units, (u) => u.customer).sort((a, b) => b.bookings - a.bookings).slice(0, 6)
        .map((c) => ({ label: c.label, value: c.bookings, tip: `${c.label}: ${c.bookings} shipment, ${c.units} xe / cont` })),
      all: ontime.find((x) => x.kind === 'all'),
      ontime: ontime.filter((x) => x.kind !== 'all').slice(0, 6).map((x) => ({ label: x.label, value: x.onTimePct, tip: `Trễ ${x.late} / ${x.total} việc` })),
    }
  }, [data, from, to])
  const mil = (n: number) => (n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: Math.abs(n) < 100e6 ? 1 : 0 })

  return (
    <section className="rep">
      <div className="cal-bar rep-bar">
        <h1>Reports</h1>
        <Segmented options={presets.map(({ value, label }) => ({ value, label }))} value={preset} onChange={(v) => { setFrom(presets.find((p) => p.value === v)!.from); setTo(today) }} />
        <div className="rep-range"><DateInput aria-label="Từ ngày" value={from} onChange={setFrom} /><span className="dash">–</span><DateInput aria-label="Đến ngày" value={to} onChange={setTo} /></div>
        <span className="sp" />
        <button className="btn" onClick={exportXlsx} disabled={!data}><Icon name="download" size={16} /> Xuất Excel</button>
      </div>
      <ErrorBox>{error}</ErrorBox>
      {!data && !error && <Loading />}
      {data && totals && chart && <>
        {data.off && <p className="muted small" data-testid="rep-off">Đang mất mạng: doanh thu và lãi chỉ xem được khi có mạng.</p>}
        <div className="kpis" data-testid="rep-kpis">
          <div className="card"><span>Shipment</span><b>{fmtN(totals.bookings)}</b><small>{fmtN(totals.units)} xe / cont</small></div>
          {data.money && <>
            <div className="card"><span>Doanh thu (triệu)</span><b>{mil(totals.sell)}</b><small className={totals.missing ? 'warn-text' : ''}>{totals.missing ? `chưa tính ${fmtN(totals.missing)} xe thiếu giá` : 'giá bán, đủ giá mọi xe'}</small></div>
            <div className="card"><span>Lãi (triệu)</span><b className={totals.profit < 0 ? 'danger-text' : ''}>{mil(totals.profit)}</b><small>{totals.sell ? `${(totals.profit / totals.sell * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}% doanh thu` : '—'}</small></div>
          </>}
          <div className="card"><span>Đúng hạn</span><b>{chart.all ? `${chart.all.onTimePct}%` : '—'}</b><small>{chart.all ? `${fmtN(chart.all.late)} / ${fmtN(chart.all.total)} việc trễ` : 'chưa có việc nào'}</small></div>
        </div>
        <div className="ch-2">
          <ChartCard title={`Số shipment theo ${chart.word}`}><Columns name={`Số shipment theo ${chart.word}`} labels={chart.labels} tips={chart.tips} series={chart.volume} /></ChartCard>
          {data.money && <ChartCard title={`Doanh thu và lãi theo ${chart.word} (triệu)`} legend={chart.money}><Columns name="Doanh thu và lãi" labels={chart.labels} tips={chart.tips} series={chart.money} unit=" triệu" /></ChartCard>}
          <ChartCard title="Khách hàng nhiều shipment nhất"><Bars rows={chart.customers} /></ChartCard>
          <ChartCard title="Đúng hạn theo loại việc (%)"><Bars rows={chart.ontime} max={100} unit="%" /></ChartCard>
        </div>
        <button type="button" className="card rep-more" aria-expanded={detail} onClick={() => setDetail((v) => !v)}>{detail ? 'Ẩn bảng số chi tiết ▴' : 'Xem bảng số chi tiết ▾'}</button>
      </>}
      {data && detail && <div className="card flush" data-testid="rep-detail">
        <div className="toolbar rep-filters">
          {tab !== 'ontime' && <Segmented options={(['day', 'week', 'month'] as Period[]).map((p) => ({ value: p, label: PERIOD_LABEL[p] }))} value={period} onChange={setPeriod} />}
          <span className="muted small">Theo ngày giao hàng của xe (xe chưa giao: theo ngày shipment)</span>
        </div>
        <div className="r-tabs" role="tablist">
          {tabs.map((t) => <button key={t.value} role="tab" aria-selected={tab === t.value} className={tab === t.value ? 'active' : ''} onClick={() => setTab(t.value)}>{t.label}</button>)}
        </div>
        {data && totals && (tab === 'volume' || tab === 'money') && (
          <div className="rep-totals" data-testid="rep-totals">
            <div><b>{fmtN(totals.bookings)}</b><span>shipment</span></div>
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
      </div>}
    </section>
  )
}

/** A column is a number column when every value in it is a number */
const numCol = (t: Table, i: number) => t.rows.every((r) => typeof r[i] === 'number')
