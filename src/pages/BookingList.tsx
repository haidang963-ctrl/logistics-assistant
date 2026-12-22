import { Fragment, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import { DateInput } from '../components/DateTimeInputs'
import { EmptyState, ErrorBox, Loading, PageHeader, Dialog } from '../components/ui'
import { useOrg } from '../lib/auth'
import { groupBookings, listBookings, route, vehicleMix, type BookingFilter, type BookingListRow } from '../lib/bookings'
import { progressText, unitProgress } from '../lib/status'
import type { TransportType } from '../lib/database.types'
import { STATUSES, STATUS_LABEL, TRANSPORT_LABEL, TRANSPORT_TYPES } from '../lib/labels'
import { errorText } from '../lib/supabase'
import { fmtDateTime } from '../lib/time'
import { loadAnchors, orgHasBrotex, type BookingAnchor } from '../lib/brotex'
import { exportBookingExcel } from '../lib/bookingExcel'
import BrotexGatePicker from '../components/BrotexGatePicker'
import Status3 from '../components/Status3'
import { ContLines, ProgressCell, ProgressDetail, useProgress } from '../components/BookingProgress'
import { loadAllMaster, type MasterLists } from '../lib/master'
import { loadFeeSums } from '../lib/portFees'
import { fmtMoney } from '../lib/rates'

const LEFT_KEY = 'la-bk-left'
const LEFT_DEFAULT = 310
const clampW = (w: number) => Math.min(640, Math.max(240, Math.round(w)))

/** split: laptop chia đôi (Dang 22/12) — danh sách gọn bên trái, chi tiết booking đang chọn bên phải */
export default function BookingList({ split }: { split?: { selectedId: string | null; detail: ReactNode } } = {}) {
  const org = useOrg()
  const nav = useNavigate()
  const location = useLocation()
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
  const [xlsBusy, setXlsBusy] = useState(false)
  const [xlsNote, setXlsNote] = useState('')
  const key = params.toString()
  const prog = useProgress(org.orgId, rows)
  const [sheet, setSheet] = useState(false)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [moreFilters, setMoreFilters] = useState(false)
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n })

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

  // Phí cảng & cược (0018): tổng phí "Mình chi" dưới booking nhập khẩu có phí
  const [feeSums, setFeeSums] = useState<Map<string, number>>(new Map())
  useEffect(() => {
    const ids = rows.filter((r) => r.transport_type === 'Import').map((r) => r.id)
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

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    listBookings(org.orgId, filter, 0)
      .then((r) => {
        if (cancelled) return
        setRows(r.rows)
        setMore(r.more)
        setPage(0)
      })
      .catch((e) => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, org.orgId])

  async function loadMore() {
    setLoading(true)
    try {
      const r = await listBookings(org.orgId, filter, page + 1)
      setRows((x) => [...x, ...r.rows])
      setMore(r.more)
      setPage(page + 1)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setLoading(false)
    }
  }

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
      setXlsNote(`Đã xuất ${r.bookings} booking, ${r.rows} dòng`)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setXlsBusy(false)
    }
  }

  const [gate, setGate] = useState<'pack' | 'deliver' | 'ask' | null>(null)
  function exportGate(purpose: 'pack' | 'deliver' | 'ask') { setXlsNote(''); setError(''); setGate(purpose) }

  // Laptop chia đôi: kéo vạch giữa để đổi độ rộng danh sách (Dang 22/12), nhớ trên máy, bấm đúp về mặc định
  const [leftW, setLeftW] = useState(() => clampW(Number(localStorage.getItem(LEFT_KEY)) || LEFT_DEFAULT))
  function saveLeftW(w: number) { const v = clampW(w); setLeftW(v); localStorage.setItem(LEFT_KEY, String(v)) }
  function startDrag(e: ReactPointerEvent<HTMLDivElement>) {
    e.preventDefault()
    const startX = e.clientX, startW = leftW
    let last = startW
    const move = (ev: PointerEvent) => { last = clampW(startW + ev.clientX - startX); setLeftW(last) }
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
      document.body.classList.remove('bk-dragging'); localStorage.setItem(LEFT_KEY, String(last))
    }
    document.body.classList.add('bk-dragging')
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  // Laptop chia đôi: danh sách gọn (đặt dưới khối tiêu đề + bộ lọc, bên trái), chi tiết bên phải
  const miniList = split && rows.length > 0 ? (
              <ul className="bk-mini only-desktop" data-testid="bk-mini">
                {groupBookings(rows).map((g) => [
                  <li key={`h-${g.key}`} className={`bk-mini-head bk-sep-${g.key}`}>{g.label} · {g.rows.length}</li>,
                  ...g.rows.map((b) => (
                    <li key={b.id} className={`bk-mini-row bk-g-${g.key}${split.selectedId === b.id ? ' sel' : ''}`}>
                      <Link to={`/bookings/${b.id}${location.search}`} aria-current={split.selectedId === b.id ? 'true' : undefined}>
                        <span className="bk-mini-l1"><b className="bk-code">{b.booking_code}</b><Status3 status={b.status} /></span>
                        <span className="bk-mini-cust">{b.customer_name}{b.packing_area ? ` - ${b.packing_area}` : ''}</span>
                        <span className="bk-mini-sub">{route(b) || '—'}</span>
                        <span className="bk-mini-sub">{b.transport_type === 'Import' ? 'Pickup' : 'Đóng'} {shortDT(b.transport_at)} · Giao {shortDT(deliverAt(b))}</span>
                        <span className="bk-mini-qty">{vehicleMix(b, b.booking_units ?? [])}<UnitProgressLine b={b} />
                          {feeSums.get(b.id) ? <span className="pf-bsum">Phí cảng {fmtMoney(feeSums.get(b.id))}</span> : null}</span>
                        <ProgressCell list={prog.get(b.id)} />
                      </Link>
                    </li>
                  )),
                ])}
              </ul>
  ) : null

  return (
    <section className={`bk-page${split ? ' bk-split-list' : ''}`}>
      {gate && <BrotexGatePicker orgId={org.orgId} filter={filter} purpose={gate === 'ask' ? undefined : gate} onClose={() => setGate(null)}
        onDone={(msg) => { setGate(null); setXlsNote(msg) }} />}
      <PageHeader title="Booking" subtitle={<span className="only-desktop">Tạo, tìm và cập nhật booking</span>}
        actions={<>{org.canEdit && <Link to="/bookings/new" className="btn btn-sm btn-primary only-mobile m-xls" data-testid="m-new"><Icon name="plus" size={14} /> Mới</Link>}
          <button type="button" className="btn btn-sm only-mobile m-xls" disabled={xlsBusy} onClick={exportExcel} data-testid="m-xls"
          title="Xuất danh sách booking đang lọc ra Excel (nội bộ, không có giá)"><Icon name="download" size={14} /> {xlsBusy ? 'Đang xuất…' : 'Excel'}</button>
          {hasBrx && <button type="button" className="btn btn-sm only-mobile m-xls" disabled={xlsBusy} onClick={() => exportGate('ask')} data-testid="m-brx"
            title="Excel Brotex đóng hàng / kéo giao: chọn booking"><Icon name="download" size={14} /> Brotex</button>}
          <span className="only-desktop page-actions-inline">
          <button className="btn" disabled={xlsBusy} onClick={exportExcel} title="Xuất danh sách booking đang lọc ra Excel (nội bộ, không có giá)">
            <Icon name="download" size={16} /> {xlsBusy ? 'Đang xuất…' : 'Xuất Excel'}
          </button>
          {hasBrx && (
            <>
              <button className="btn" disabled={xlsBusy} onClick={() => exportGate('pack')}
                title="Chọn booking Brotex: danh sách tài xế / xe / cont đóng hàng, để làm giấy vào cổng">
                <Icon name="download" size={16} /> Excel Brotex lấy hàng
              </button>
              <button className="btn" disabled={xlsBusy} onClick={() => exportGate('deliver')}
                title="Chọn booking Brotex: danh sách tài xế / xe / cont giao hàng, để làm giấy ra cổng">
                <Icon name="download" size={16} /> Excel Brotex giao hàng
              </button>
            </>
          )}
          {org.canEdit && <Link to="/bookings/new" className="btn btn-primary"><Icon name="plus" /> New Booking</Link>}
        </span></>} />

      <div className="card flush bk-card">
        <div className="m-tool only-mobile">
          <div className="search">
            <Icon name="search" size={16} />
            <input type="search" placeholder="Mã booking, khách, số cont…" aria-label="Tìm kiếm"
              value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <button type="button" className="btn" onClick={() => setSheet(true)} data-testid="m-filter">
            <Icon name="filter" size={16} /> Lọc{activeCount > 0 && ` (${activeCount})`}</button>
        </div>
        <div className="m-count only-mobile">{loading ? 'Đang tải…' : `${rows.length}${more ? '+' : ''} booking${filter.status === 'open' ? ' chưa hoàn thành' : ''}`}</div>
        <div className="toolbar only-desktop">
          <div className="search">
            <Icon name="search" size={16} />
            <input type="search" placeholder="Tìm booking, khách hàng, container…" aria-label="Tìm kiếm"
              value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select aria-label="Trạng thái" value={filter.status} onChange={(e) => setParam('status', e.target.value)}>
            <option value="">Trạng thái</option>
            <option value="open">Đang hoạt động</option>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
          <select aria-label="Khách hàng" value={filter.customer} onChange={(e) => setParam('customer', e.target.value)}>
            <option value="">Khách hàng</option>
            {opts(master?.customer, filter.customer ?? '').map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <div className="range" title="Lọc theo ngày vận chuyển">
            <DateInput aria-label="Vận chuyển từ ngày" value={filter.from ?? ''} onChange={(v) => setParam('from', v)} />
            <span className="muted">–</span>
            <DateInput aria-label="Vận chuyển đến ngày" value={filter.to ?? ''} onChange={(v) => setParam('to', v)} />
          </div>
          <button type="button" className="btn btn-ghost" aria-expanded={moreFilters || Boolean(filter.transportType || filter.vehicleType || filter.supplier || filter.anchor)} onClick={() => setMoreFilters((v) => !v)}>
            <Icon name="plus" size={14} /> Lọc thêm</button>
          {(moreFilters || Boolean(filter.transportType || filter.vehicleType || filter.supplier || filter.anchor)) && <>
            <select aria-label="Loại vận chuyển" value={filter.transportType} onChange={(e) => setParam('type', e.target.value)}>
              <option value="">Loại vận chuyển</option>
            {TRANSPORT_TYPES.map((t) => <option key={t} value={t}>{TRANSPORT_LABEL[t]}</option>)}
            </select>
            <select aria-label="Loại xe/cont" value={filter.vehicleType} onChange={(e) => setParam('vtype', e.target.value)}>
              <option value="">Loại xe/cont</option>
            {opts(master?.vehicle_type, filter.vehicleType ?? '').map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <select aria-label="Nhà vận tải" value={filter.supplier} onChange={(e) => setParam('supplier', e.target.value)}>
              <option value="">Nhà vận tải</option>
            {opts(master?.supplier, filter.supplier ?? '').map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          {(hasBrx || filter.anchor) && (
              <select aria-label="Neo" value={filter.anchor} onChange={(e) => setParam('anchor', e.target.value)}>
                <option value="">Neo</option>
                <option value="yes">Có neo (≥ 1 ngày)</option>
                <option value="no">Không neo</option>
              </select>
          )}
          </>}
          <span className="count">{loading ? 'Đang tải…' : `${rows.length}${more ? '+' : ''} booking`}{xlsNote && ` · ${xlsNote}`}</span>
          <button className="btn" disabled={!hasFilter} onClick={() => { setSearch(''); setParams({}, { replace: true }) }}>Xoá lọc</button>
        </div>

        {error && <div style={{ padding: 16 }}><ErrorBox>{error}</ErrorBox></div>}
        {prog.error && rows.length > 0 && <div className="pg-err muted small" role="status">Không tải được tiến độ xe/cont: {prog.error}</div>}
        {loading && !rows.length && <div style={{ padding: '0 16px' }}><Loading /></div>}
        {!loading && !rows.length && !error && (
          <EmptyState title={hasFilter ? 'Không có booking khớp bộ lọc' : 'Chưa có booking nào'}>
            {hasFilter ? 'Thử bỏ bớt bộ lọc.' : 'Bấm “Booking mới” để bắt đầu.'}
          </EmptyState>
        )}

        {rows.length > 0 && (
          <>
            {!split && <div className="table-scroll only-desktop">
              <table className="table">
                <thead>
                  <tr>
                    <th>Mã booking</th><th>Khách · Tuyến</th><th>Số lượng</th><th>Tóm tắt từng cont</th><th>Tiến độ</th><th />
                  </tr>
                </thead>
                <tbody>
                  {groupBookings(rows).map((g, gi) => (<Fragment key={g.key}>
                  {gi > 0 && <tr className="bk-gap" aria-hidden="true"><td colSpan={6} /></tr>}
                  <tr className={`bk-sep bk-sep-${g.key}`}><td colSpan={6}>{g.label} · {g.rows.length} booking</td></tr>
                  {g.rows.map((b) => (<Fragment key={b.id}>
                    <tr className={`clickable bk-g-${g.key}`} onClick={() => nav(`/bookings/${b.id}${location.search}`)}>
                      <td className="cell-2"><span className="id bk-code">{b.booking_code}</span>
                        <span className="sub"><Status3 status={b.status} /></span></td>
                      <td className="cell-2 bk-cust"><Link to={`/bookings/${b.id}`} className="bk-cust-name" onClick={(e) => e.stopPropagation()}>
                        {b.customer_name}{b.packing_area ? ` - ${b.packing_area}` : ''}</Link>
                        <span className="sub">{route(b) || '—'}</span>
                        <span className="sub">{b.transport_type === 'Import' ? 'Pickup' : 'Đóng'} {shortDT(b.transport_at)} · Giao {shortDT(deliverAt(b))}</span></td>
                      <td className="cell-2 tight">{vehicleMix(b, b.booking_units ?? [])}<UnitProgressLine b={b} />
                        {feeSums.get(b.id) ? <span className="sub pf-bsum">Phí cảng {fmtMoney(feeSums.get(b.id))}</span> : null}</td>
                      <td className="pg-sumcell">{prog.get(b.id)?.length ? <ContLines list={prog.get(b.id)} /> : <span className="muted">—</span>}
                        {hasBrx && anchorCell(anchors.get(b.id)) && <span className="sub" data-testid="max-anchor">Neo nhiều nhất: {anchorCell(anchors.get(b.id))}</span>}</td>
                      <td><ProgressCell list={prog.get(b.id)} /></td>
                      <td className="tight"><Link to={`/bookings/${b.id}${location.search}`} className="btn btn-sm" data-testid="pg-toggle"
                        onClick={(e) => e.stopPropagation()}>Chi tiết</Link></td>
                    </tr>
                    {open.has(b.id) && (
                      <tr className="pg-row"><td colSpan={6}>
                        <ProgressDetail bookingId={b.id} list={prog.get(b.id) ?? []} /></td></tr>
                    )}
                  </Fragment>))}
                  </Fragment>))}
                </tbody>
              </table>
            </div>}

            <ul className="list only-mobile pg-cards">
              {groupBookings(rows).map((g, gi) => [
                <li key={`h-${g.key}`} className={`bk-grp-head bk-sep-${g.key}${gi > 0 ? ' gap' : ''}`}>{g.label} · {g.rows.length} booking</li>,
                ...g.rows.map((b) => (
                <li key={b.id} className={`pg-card ${b.status === 'Cancelled' ? 'k-hc' : b.status === 'Delivered' || b.status === 'Completed' ? 'k-dg' : 'k-cg'}`}>
                  <Link to={`/bookings/${b.id}`} className="list-item">
                    <div className="li-top"><span className="li-title bk-cust-name">{b.customer_name}{b.packing_area ? ` - ${b.packing_area}` : ''}</span><Status3 status={b.status} /></div>
                    <div className="li-line bk-code">{b.booking_code}</div>
                    <div className="li-line"><Icon name="pin" size={14} /><span>{route(b) || 'Chưa có tuyến'} · <b>{vehicleMix(b, b.booking_units ?? [])}</b></span></div>
                    <div className="li-line"><Icon name="clock" size={14} />
                      <span>{b.transport_type === 'Import' ? 'Pickup' : 'Đóng'} {shortDT(b.transport_at)} · Giao {shortDT(deliverAt(b))}{b.supplier_name && ` · ${b.supplier_name}`}</span></div>
                    <ContLines list={prog.get(b.id)} />
                    {feeSums.get(b.id) ? <div className="li-line small pf-bsum">Phí cảng {fmtMoney(feeSums.get(b.id))}</div> : null}
                    {anchorCell(anchors.get(b.id)) && <div className="li-line small" data-testid="max-anchor">Neo nhiều nhất: {anchorCell(anchors.get(b.id))}</div>}
                  </Link>
                  {(
                    <button type="button" className="pg-toggle" aria-expanded={open.has(b.id)} data-testid="pg-toggle" onClick={() => toggle(b.id)}>
                      Xem chi tiết tiến độ <Icon name="chevron" size={16} /></button>
                  )}
                  {open.has(b.id) && <div className="pg-wrap"><ProgressDetail bookingId={b.id} list={prog.get(b.id) ?? []} /></div>}
                </li>
              ))])}
            </ul>
            {more && <div style={{ padding: 12 }}><button className="btn btn-block" onClick={loadMore} disabled={loading}>Tải thêm</button></div>}
          </>
        )}
      </div>
      {split && (
        <div className="bk-split only-desktop" style={{ gridTemplateColumns: `${leftW}px 10px minmax(0, 1fr)` }}>
          <div className="bk-split-left">
            <Link to={`/bookings${location.search}`} className="bk-back-full" title="Đóng chi tiết, về bảng booking đầy đủ">
              <Icon name="back" size={14} /> Về bảng đầy đủ</Link>
            {miniList}
            {more && <div style={{ padding: 10 }}><button className="btn btn-block btn-sm" onClick={loadMore} disabled={loading}>Tải thêm</button></div>}
          </div>
          <div className="bk-divider" role="separator" aria-orientation="vertical" aria-label="Kéo để đổi độ rộng danh sách"
            title="Kéo sang trái / phải để đổi độ rộng · bấm đúp để về mặc định" onPointerDown={startDrag} onDoubleClick={() => saveLeftW(LEFT_DEFAULT)} />
          <div className="bk-split-right">{split.detail}</div>
        </div>
      )}
      {sheet && (
        <Dialog title="Lọc booking" onClose={() => setSheet(false)}
          footer={<><button type="button" className="btn" disabled={!hasFilter} onClick={() => { setSearch(''); setParams({}, { replace: true }) }}>Xoá lọc</button>
            <button type="button" className="btn btn-primary" onClick={() => setSheet(false)}>Xong</button></>}>
          <div className="m-sheet">
            <label>Trạng thái
              <select value={filter.status} onChange={(e) => setParam('status', e.target.value)}>
                <option value="">Tất cả</option>
                <option value="open">Chưa hoàn thành</option>
                <option value="Delivered">Đã giao</option>
                <option value="Cancelled">Huỷ chuyến</option>
              </select></label>
            <label>Khách hàng
              <select value={filter.customer} onChange={(e) => setParam('customer', e.target.value)}>
                <option value="">Tất cả</option>
                {opts(master?.customer, filter.customer ?? '').map((n) => <option key={n} value={n}>{n}</option>)}
              </select></label>
            <span className="m-range">Ngày vận chuyển
              <span><DateInput aria-label="Từ ngày" value={filter.from ?? ''} onChange={(v) => setParam('from', v)} />
                <DateInput aria-label="Đến ngày" value={filter.to ?? ''} onChange={(v) => setParam('to', v)} /></span></span>
            <label>Loại xe / cont
              <select value={filter.vehicleType} onChange={(e) => setParam('vtype', e.target.value)}>
                <option value="">Tất cả</option>
                {opts(master?.vehicle_type, filter.vehicleType ?? '').map((n) => <option key={n} value={n}>{n}</option>)}
              </select></label>
            <label>Nhà vận tải
              <select value={filter.supplier} onChange={(e) => setParam('supplier', e.target.value)}>
                <option value="">Tất cả</option>
                {opts(master?.supplier, filter.supplier ?? '').map((n) => <option key={n} value={n}>{n}</option>)}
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

/** "23/12 10:00" (giờ VN) hoặc "—" */
function shortDT(iso: string | null | undefined): string {
  const t = fmtDateTime(iso)
  return t ? `${t.slice(0, 5)} ${t.slice(11)}` : '—'
}
/** Ngày giao chung của booking = ngày giao sớm nhất của các xe chưa huỷ */
function deliverAt(b: BookingListRow): string | null {
  return b.booking_units.filter((u) => u.status !== 'Cancelled' && u.delivery_at).map((u) => u.delivery_at as string).sort()[0] ?? null
}

/** Largest anchor days among the booking's Brotex containers (computed by the database) */
function anchorCell(a: BookingAnchor | undefined): string {
  if (!a || a.days == null) return ''
  return `${a.days} ngày${a.provisional ? ' (tạm tính)' : ''}`
}

/** "2/3 xe đã giao" */
function UnitProgressLine({ b, mobile }: { b: BookingListRow; mobile?: boolean }) {
  const text = progressText(unitProgress(b.booking_units ?? []))
  if (!text) return null
  return mobile
    ? <div className="li-line small"><Icon name="truck" size={14} /><span>{text}</span></div>
    : <span className="sub">{text}</span>
}
