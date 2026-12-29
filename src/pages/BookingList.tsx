import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { DateInput } from '../components/DateTimeInputs'
import { EmptyState, ErrorBox, Loading, PageHeader, Dialog } from '../components/ui'
import { useOrg } from '../lib/auth'
import { dateGroupName, dateGroupShort, dateGroups } from '../lib/board'
import { groupBookings, listBookings, route, vehicleMix, type BookingFilter, type BookingListRow } from '../lib/bookings'
import type { TransportType } from '../lib/database.types'
import { errorText } from '../lib/supabase'
import { loadAnchors, orgHasBrotex, type BookingAnchor } from '../lib/brotex'
import { exportBookingExcel } from '../lib/bookingExcel'
import BrotexGatePicker from '../components/BrotexGatePicker'
import Star from '../components/Star'
import Status3 from '../components/Status3'
import { ContLines, useProgress } from '../components/BookingProgress'
import { loadAllMaster, type MasterLists } from '../lib/master'
import { useUsedNames, withUsed } from '../lib/usedNames'
import { loadFeeSums } from '../lib/portFees'
import { fmtMoney } from '../lib/rates'
import { useAutoRefresh } from '../lib/hooks'

/** Danh sách booking trên điện thoại (laptop dùng BookingBoard) */
export default function BookingList() {
  const org = useOrg()
  const [params, setParams] = useSearchParams()
  const latest = useRef(params)
  useEffect(() => { latest.current = params }, [params])
  const filter: BookingFilter = {
    search: params.get('q') ?? '',
    status: (params.get('status') ?? '') as BookingFilter['status'],
    transportType: (params.get('type') ?? '') as TransportType | '',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    customer: params.get('customer') ?? '',
    vehicleType: params.get('vtype') ?? '',
    supplier: params.get('supplier') ?? '',
    anchor: (params.get('anchor') ?? '') as BookingFilter['anchor'],
  }
  const [search, setSearch] = useState(filter.search ?? '')
  const [rows, setRows] = useState<BookingListRow[]>([])
  const [more, setMore] = useState(false)
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [hasBrx, setHasBrx] = useState(false)
  const [anchors, setAnchors] = useState<Map<string, BookingAnchor>>(new Map())
  const [master, setMaster] = useState<MasterLists | null>(null)
  const used = useUsedNames()
  const hints = useMemo(() => master && withUsed(master, used), [master, used])
  const [xlsBusy, setXlsBusy] = useState(false)
  const [xlsNote, setXlsNote] = useState('')
  const key = params.toString()
  const prog = useProgress(org.orgId, rows)
  const [sheet, setSheet] = useState(false)

  // "Neo nhiều nhất" column and the "Neo" filter only exist for organizations with a Brotex customer
  useEffect(() => {
    orgHasBrotex(org.orgId).then(setHasBrx).catch(() => setHasBrx(false))
    loadAllMaster(org.orgId).then(setMaster).catch(() => setMaster(null))
  }, [org.orgId])
  useEffect(() => {
    if (!hasBrx || !rows.length) return setAnchors(new Map())
    let cancelled = false
    loadAnchors(org.orgId, rows.map((r) => r.id)).then((m) => !cancelled && setAnchors(m)).catch(() => {})
    return () => { cancelled = true }
  }, [hasBrx, rows, org.orgId])

  // Phí cảng & cược (0018): tổng phí "Mình chi" dưới booking có phí
  const [feeSums, setFeeSums] = useState<Map<string, number>>(new Map())
  useEffect(() => {
    const ids = rows.map((r) => r.id)
    let cancelled = false
    loadFeeSums(org.orgId, ids).then((m) => !cancelled && setFeeSums(m)).catch(() => {})
    return () => { cancelled = true }
  }, [rows, org.orgId])

  // Debounce the search box into the URL
  useEffect(() => {
    const t = setTimeout(() => setParam('q', search.trim()), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  // Chỉ nhận kết quả của lần tải mới nhất. quiet: tự tải lại (không vòng tải, giữ số trang đã tải, lỗi thì giữ danh sách cũ)
  const seqNo = useRef(0)
  const loadPages = useCallback(async (pages: number, quiet = false) => {
    const me = ++seqNo.current
    if (!quiet) { setLoading(true); setError('') }
    try {
      const got = await Promise.all(Array.from({ length: pages + 1 }, (_, i) => listBookings(org.orgId, filter, i)))
      if (me !== seqNo.current) return
      const seen = new Set<string>()
      setRows(got.flatMap((g) => g.rows).filter((r) => !seen.has(r.id) && !!seen.add(r.id)))
      setMore(got[got.length - 1].more)
      setPage(pages)
      if (quiet) setError('')
    } catch (e) { if (me === seqNo.current && !quiet) setError(errorText(e)) } finally { if (me === seqNo.current) setLoading(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, org.orgId])
  useEffect(() => { void loadPages(0) }, [loadPages])
  // Dang 25/12: shipment mới / vừa sửa hiện ngay, không cần Ctrl+Shift+R
  const refresh = (quiet: boolean) => { void loadPages(page, quiet); window.dispatchEvent(new Event('la-progress-reload')) }
  useAutoRefresh(() => refresh(true))

  const onStar = (x: string, starred: boolean) => setRows((l) => l.map((r) => (r.id === x ? { ...r, starred } : r)))
  const loadMore = () => loadPages(page + 1)

  function setParam(k: string, v: string) {
    // Build on the latest URL we set: quick successive changes must not overwrite each other
    const n = new URLSearchParams(latest.current)
    if (v) n.set(k, v)
    else n.delete(k)
    if (n.toString() === latest.current.toString()) return
    latest.current = n
    setParams(n, { replace: true })
  }
  const activeCount = [filter.status, filter.customer, filter.from || filter.to, filter.transportType, filter.vehicleType, filter.supplier, filter.anchor].filter(Boolean).length
  const hasFilter = Boolean(filter.search || filter.status || filter.transportType || filter.from || filter.to
    || filter.customer || filter.vehicleType || filter.supplier || filter.anchor)
  /** Options of a master-data filter; keeps the chosen value even if it is no longer in the list */
  const opts = (list: { name: string; active: boolean }[] | undefined, cur: string) => {
    const names = (list ?? []).filter((i) => i.active || i.name === cur).map((i) => i.name)
    return cur && !names.includes(cur) ? [cur, ...names] : names
  }

  async function exportExcel() {
    setXlsBusy(true); setXlsNote(''); setError('')
    try {
      const r = await exportBookingExcel(org.orgId, filter)
      setXlsNote(r.note)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setXlsBusy(false)
    }
  }

  const [gate, setGate] = useState<'pack' | 'deliver' | 'ask' | null>(null)
  function exportGate(purpose: 'pack' | 'deliver' | 'ask') { setXlsNote(''); setError(''); setGate(purpose) }

  return (
    <section className="bk-page">
      {gate && <BrotexGatePicker orgId={org.orgId} filter={filter} purpose={gate === 'ask' ? undefined : gate} onClose={() => setGate(null)}
        onDone={(msg) => { setGate(null); setXlsNote(msg) }} />}
      <PageHeader title="Shipments" actions={<>{org.canEdit && <Link to="/bookings/new" className="btn btn-sm btn-primary only-mobile m-xls" data-testid="m-new"><Icon name="plus" size={14} /> Mới</Link>}
          <button type="button" className="btn btn-sm only-mobile m-xls" disabled={xlsBusy} onClick={exportExcel} data-testid="m-xls"
          title="Xuất danh sách shipment đang lọc ra Excel (nội bộ, không có giá)"><Icon name="download" size={14} /> {xlsBusy ? 'Đang xuất…' : 'Excel'}</button>
          <button type="button" className="btn btn-sm only-mobile m-xls" disabled={loading} onClick={() => { setXlsNote(''); refresh(false) }} data-testid="m-reload"
            title="Lấy dữ liệu mới nhất" aria-label="Tải lại"><Icon name="refresh" size={14} /></button>
          {hasBrx && <button type="button" className="btn btn-sm only-mobile m-xls" disabled={xlsBusy} onClick={() => exportGate('ask')} data-testid="m-brx"
            title="Excel Brotex đóng hàng / kéo giao: chọn shipment"><Icon name="download" size={14} /> Brotex</button>}
        </>} />

      <div className="card flush bk-card">
        <div className="m-tool only-mobile">
          <div className="search">
            <Icon name="search" size={16} />
            <input type="search" placeholder="Mã shipment, khách, số cont…" aria-label="Tìm kiếm"
              value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <button type="button" className="btn" onClick={() => setSheet(true)} data-testid="m-filter">
            <Icon name="filter" size={16} /> Lọc{activeCount > 0 && ` (${activeCount})`}</button>
        </div>
        <div className="m-count only-mobile">{loading ? 'Đang tải…' : `${rows.length}${more ? '+' : ''} shipment${filter.status === 'open' ? ' đang chạy' : ''}${xlsNote ? ` · ${xlsNote}` : ''}`}</div>
        {error && <div style={{ padding: 16 }}><ErrorBox>{error}</ErrorBox></div>}
        {prog.error && rows.length > 0 && <div className="pg-err muted small" role="status">Không tải được tiến độ xe/cont: {prog.error}</div>}
        {loading && !rows.length && <div style={{ padding: '0 16px' }}><Loading /></div>}
        {!loading && !rows.length && !error && (
          <EmptyState title={hasFilter ? 'Không có shipment khớp bộ lọc' : 'Chưa có shipment nào'}>
            {hasFilter ? 'Thử bỏ bớt bộ lọc.' : 'Bấm “Mới” để bắt đầu.'}
          </EmptyState>
        )}

        {rows.length > 0 && (
          <>
            <ul className="list only-mobile pg-cards">
              {groupBookings(rows).map((g, gi) => [
                <li key={`h-${g.key}`} className={`bk-grp-head bk-sep-${g.key}${gi > 0 ? ' gap' : ''}`}>{g.label} · {g.rows.length} shipment</li>,
                ...g.rows.map((b) => (
                <li key={b.id} className={`pg-card ${b.status === 'Cancelled' ? 'k-hc' : b.status === 'Delivered' || b.status === 'Completed' ? 'k-dg' : 'k-cg'}`}>
                  <Link to={`/bookings/${b.id}`} className="list-item">
                    <div className="li-top"><span className="li-title bk-cust-name">{b.customer_name}{b.packing_area ? ` - ${b.packing_area}` : ''}</span><Status3 status={b.status} /></div>
                    <div className="li-line bk-code">{b.booking_code}<Star b={b} onChange={onStar} onError={setError} /></div>
                    <div className="li-line bk-tuyen">{route(b) || 'Chưa có tuyến'}</div>
                    <div className="li-line bk-tuyen"><span><b>{vehicleMix(b, b.booking_units ?? [])}</b>{b.supplier_name && ` · ${b.supplier_name}`}</span></div>
                    <Dates b={b} />
                    {b.special_instructions?.trim() && <div className="gc"><b>Ghi chú</b> {b.special_instructions}</div>}
                    <ContLines list={prog.get(b.id)} />
                    {feeSums.get(b.id) ? <div className="li-line small pf-bsum">Phí cảng {fmtMoney(feeSums.get(b.id))}</div> : null}
                    {anchorCell(anchors.get(b.id)) && <div className="li-line small" data-testid="max-anchor">Neo nhiều nhất: {anchorCell(anchors.get(b.id))}</div>}
                  </Link>
                </li>
              ))])}
            </ul>
            {more && <div style={{ padding: 12 }}><button className="btn btn-block" onClick={loadMore} disabled={loading}>Tải thêm</button></div>}
          </>
        )}
      </div>
      {sheet && (
        <Dialog title="Lọc shipment" onClose={() => setSheet(false)}
          footer={<><button type="button" className="btn" disabled={!hasFilter} onClick={() => { setSearch(''); setParams({}, { replace: true }) }}>Xoá lọc</button>
            <button type="button" className="btn btn-primary" onClick={() => setSheet(false)}>Xong</button></>}>
          <div className="m-sheet">
            <label>Trạng thái
              <select value={filter.status} onChange={(e) => setParam('status', e.target.value)}>
                <option value="">Tất cả</option>
                <option value="open">Đang chạy</option>
                <option value="Delivered">Đã giao</option>
                <option value="Cancelled">Huỷ chuyến</option>
              </select></label>
            <label>Khách hàng
              <select value={filter.customer} onChange={(e) => setParam('customer', e.target.value)}>
                <option value="">Tất cả</option>
                {opts(hints?.customer, filter.customer ?? '').map((n) => <option key={n} value={n}>{n}</option>)}
              </select></label>
            <span className="m-range">Ngày vận chuyển
              <span><DateInput aria-label="Từ ngày" value={filter.from ?? ''} onChange={(v) => setParam('from', v)} />
                <DateInput aria-label="Đến ngày" value={filter.to ?? ''} onChange={(v) => setParam('to', v)} /></span></span>
            <label>Loại xe / cont
              <select value={filter.vehicleType} onChange={(e) => setParam('vtype', e.target.value)}>
                <option value="">Tất cả</option>
                {opts(hints?.vehicle_type, filter.vehicleType ?? '').map((n) => <option key={n} value={n}>{n}</option>)}
              </select></label>
            <label>Nhà vận tải
              <select value={filter.supplier} onChange={(e) => setParam('supplier', e.target.value)}>
                <option value="">Tất cả</option>
                {opts(hints?.supplier, filter.supplier ?? '').map((n) => <option key={n} value={n}>{n}</option>)}
              </select></label>
            {(hasBrx || filter.anchor) && <label>Neo
              <select value={filter.anchor} onChange={(e) => setParam('anchor', e.target.value)}>
                <option value="">Tất cả</option><option value="yes">Có neo (≥ 1 ngày)</option><option value="no">Không neo</option>
              </select></label>}
          </div>
        </Dialog>
      )}
    </section>
  )
}

/** Ngày của các xe, trùng ngày giờ thì gộp như đầu booking; giờ thực tế nếu đã có */
function Dates({ b }: { b: BookingListRow }) {
  const units = (b.booking_units ?? []).map((u) => ({ status: u.status, seq: u.seq, pickup_at: u.packed_at ?? u.pickup_at ?? null, delivery_at: u.delivered_at ?? u.delivery_at ?? null }))
    .sort((x, y) => (x.seq ?? 0) - (y.seq ?? 0))
  const g = dateGroups(units.length ? units : [{ status: 'New', pickup_at: b.transport_at, delivery_at: null }])
  const show = g.length > 3 ? g.slice(0, 2) : g
  return <div className="bk-ngay">
    {show.map((x, i) => <div key={i}>{g.length > 1 && <b>{dateGroupName(x)}: </b>}{dateGroupShort(x, b.transport_type === 'Import')}</div>)}
    {g.length > show.length && <div>+ {g.slice(show.length).reduce((n, x) => n + x.n, 0)} xe khác</div>}
  </div>
}

/** Largest anchor days among the booking's Brotex containers (computed by the database) */
function anchorCell(a: BookingAnchor | undefined): string {
  if (!a || a.days == null) return ''
  return `${a.days} ngày${a.provisional ? ' (tạm tính)' : ''}`
}
