// Tổng quan trên laptop (Dang duyệt 22/12/2026, mẫu docs/mock/laptop-moi): bảng booking, bấm một dòng thì hồ sơ booking sổ ra
// ngay tại chỗ, giữa hai booking. Địa chỉ /bookings/:id giữ booking đang mở. Điện thoại dùng các trang cũ.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ContLines, ProgressCell, useProgress } from '../components/BookingProgress'
import BrotexGatePicker from '../components/BrotexGatePicker'
import { DateInput } from '../components/DateTimeInputs'
import Icon from '../components/Icon'
import Star from '../components/Star'
import Status3 from '../components/Status3'
import OpenBooking from '../components/board/OpenBooking'
import '../components/board/board.css'
import { Arrow } from '../components/board/inputs'
import { ConfirmDialog, EmptyState, ErrorBox, Loading } from '../components/ui'
import { useOrg } from '../lib/auth'
import { exportBookingExcel } from '../lib/bookingExcel'
import { bookingDeliverAt, bookingPackAt, groupBookings, listBookings, loadRoutes, route, vehicleMix, type BookingFilter, type BookingGroupKey, type BookingListRow } from '../lib/bookings'
import { probe0021 } from '../lib/boardSave'
import type { CopyDraft } from '../lib/copyBooking'
import { orgHasBrotex } from '../lib/brotex'
import type { TransportType } from '../lib/database.types'
import { loadDrivers, type Driver } from '../lib/drivers'
import { useAutoRefresh, useUnsavedWarning } from '../lib/hooks'
import { loadAllMaster, type MasterLists } from '../lib/master'
import { useUsedNames, withUsed } from '../lib/usedNames'
import { loadFeeSums } from '../lib/portFees'
import SortHead from '../components/SortHead'
import { parseSort, sortParam, sortShipments, type ListKey } from '../lib/listSort'
import { fmtMoney } from '../lib/rates'
import { progressText, unitProgress } from '../lib/status'
import { errorText } from '../lib/supabase'
import { fmtDateTime } from '../lib/time'

const shortDT = (iso: string | null) => { const t = fmtDateTime(iso); return t ? `${t.slice(0, 5)} ${t.slice(11)}` : '—' }
type Kind = 'all' | 'customer' | 'status' | 'date'
const EMPTY: MasterLists = { customer: [], supplier: [], location: [], vehicle_type: [] }

export default function BookingBoard() {
  const org = useOrg()
  const nav = useNavigate()
  const loc = useLocation()
  const { id } = useParams()
  const isNew = loc.pathname === '/bookings/new' && org.canEdit
  const [params, setParams] = useSearchParams()
  const latest = useRef(params)
  useEffect(() => { latest.current = params }, [params])
  const p = (k: string) => params.get(k) ?? ''
  const filter: BookingFilter = { search: p('q'), status: p('status') as BookingFilter['status'], transportType: p('type') as TransportType | '', from: p('from'), to: p('to'),
    customer: p('customer'), vehicleType: p('vtype'), supplier: p('supplier'), anchor: p('anchor') as BookingFilter['anchor'], route: p('tuyen') }
  const sort = parseSort(params.get('xep'))
  const setSort = (k: ListKey) => (desc: boolean | null) => setMany({ xep: sortParam(k, desc) })
  const sorted = (k: ListKey) => (sort?.key === k ? sort.desc : null)
  const key = [...params].filter(([k]) => k !== 'xep').map((x) => x.join('=')).join('&') // đổi cách xếp thì không phải tải lại
  const [kind, setKind] = useState<Kind>(() => (p('customer') ? 'customer' : p('status') ? 'status' : p('from') || p('to') ? 'date' : 'all'))
  const [search, setSearch] = useState(filter.search ?? '')

  const [rows, setRows] = useState<BookingListRow[]>([])
  const [more, setMore] = useState(false)
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [hasBrx, setHasBrx] = useState(false)
  const [has21, setHas21] = useState(true)
  const [master, setMaster] = useState<MasterLists | null>(null)
  const used = useUsedNames()
  const hints = useMemo(() => master && withUsed(master, used), [master, used])
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [fees, setFees] = useState<Map<string, number>>(new Map())
  const [gate, setGate] = useState<'pack' | 'deliver' | null>(null)
  const [xls, setXls] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [routes, setRoutes] = useState<{ key: string; label: string }[]>([])
  useEffect(() => { loadRoutes(org.orgId).then(setRoutes).catch(() => {}) }, [org.orgId, rows])
  const prog = useProgress(org.orgId, rows)

  const loadLists = useCallback(() => {
    loadAllMaster(org.orgId).then(setMaster).catch(() => setMaster((m) => m ?? EMPTY))
    loadDrivers(org.orgId).then(setDrivers).catch(() => {})
  }, [org.orgId])
  useEffect(() => {
    loadLists()
    orgHasBrotex(org.orgId).then(setHasBrx).catch(() => {})
    probe0021().then(setHas21).catch(() => {})
  }, [org.orgId, loadLists])

  const onStar = (x: string, starred: boolean) => setRows((l) => l.map((r) => (r.id === x ? { ...r, starred } : r)))
  // Chỉ nhận kết quả của lần tải mới nhất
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
  }, [org.orgId, key])
  useEffect(() => { void loadPages(0) }, [loadPages])
  // Đang xếp thì phải có đủ danh sách, không chỉ những dòng đã tải
  const fetchAll = !!sort && more && !loading && !error && page < 40
  useEffect(() => { if (fetchAll) void loadPages(Math.min(page * 2 + 1, 40)) }, [fetchAll, page, loadPages])
  // Dang 25/12: lấy dữ liệu mới không cần Ctrl+Shift+R (giữ số trang đã tải, không hiện vòng tải)
  const refresh = (quiet: boolean) => { void loadPages(page, quiet); window.dispatchEvent(new Event('la-progress-reload')) }
  useAutoRefresh(() => refresh(true))
  useEffect(() => {
    let live = true
    loadFeeSums(org.orgId, rows.map((r) => r.id)).then((m) => live && setFees(m)).catch(() => {})
    return () => { live = false }
  }, [rows, org.orgId])

  const setMany = useCallback((o: Record<string, string>) => {
    const n = new URLSearchParams(latest.current)
    for (const [k, v] of Object.entries(o)) if (v) n.set(k, v); else n.delete(k)
    if (n.toString() === latest.current.toString()) return
    latest.current = n
    setParams(n, { replace: true })
  }, [setParams])
  useEffect(() => { const t = setTimeout(() => setMany({ q: search.trim() }), 300); return () => clearTimeout(t) }, [search, setMany])
  function pickKind(k: Kind) { setKind(k); setSearch(''); setMany({ q: '', customer: '', status: '', from: '', to: '' }) }
  const extra = [filter.transportType, filter.vehicleType, filter.supplier, filter.anchor, filter.route].some(Boolean)
  const filtered = extra || [filter.search, filter.status, filter.from, filter.to, filter.customer].some(Boolean)

  async function exportExcel() {
    setXls(true); setNote(''); setError('')
    try { const r = await exportBookingExcel(org.orgId, filter); setNote(r.note) } catch (e) { setError(errorText(e)) } finally { setXls(false) }
  }

  // Còn chỗ chưa lưu: hỏi trước khi đóng / mở booking khác / sang trang khác
  useUnsavedWarning(dirty)
  const clean = useRef(false)
  const onDirty = useCallback((d: boolean) => { clean.current = !d; setDirty(d) }, [])
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !clean.current && currentLocation.pathname !== nextLocation.pathname)
  const openId = isNew ? 'new' : id ?? null
  const close = () => nav(`/${loc.search}`)

  // Booking đang mở giữ nguyên chỗ dù vừa đổi nhóm (vd vừa bấm Đã giao); đóng lại mới chuyển xuống
  const [pin, setPin] = useState<{ id: string | null; group: BookingGroupKey | null }>({ id: null, group: null })
  const groupOf = (s: string) => groupBookings([{ status: s }])[0].key
  if (pin.id !== openId) setPin({ id: openId, group: null })
  else if (openId && !pin.group) { const r = rows.find((x) => x.id === openId); if (r) setPin({ id: openId, group: groupOf(r.status) }) }

  // Mở booking ở ngoài màn hình (link từ Lịch, nhắc việc; booking phía trên vừa thu lại): cuộn tới
  const box = useRef<HTMLDivElement>(null)
  const stk = useRef<HTMLDivElement>(null)
  const listed = !!openId && (isNew || rows.some((r) => r.id === openId))
  useEffect(() => {
    if (!openId) return
    const el = box.current?.querySelector('.op')
    if (!(el instanceof HTMLElement)) return
    const top = el.getBoundingClientRect().top, bar = (stk.current?.offsetHeight ?? 0) + (document.querySelector<HTMLElement>('.topbar')?.offsetHeight ?? 0)
    el.style.scrollMarginTop = `${bar}px`
    if (top < bar || top > window.innerHeight * 0.6) el.scrollIntoView({ block: 'start' })
  }, [openId, listed])

  const open = openId && master && <OpenBooking key={openId} id={isNew ? null : openId} master={master} drivers={drivers} has21={has21} startEdit={loc.pathname.endsWith('/edit')} copy={isNew ? (loc.state as { copy?: CopyDraft } | null)?.copy : undefined}
    onClose={close} onCreated={(x) => { nav(`/bookings/${x}${loc.search}`); refresh(false); loadLists() }} onChanged={() => { refresh(false); loadLists() }} onDirty={onDirty} />

  // Một mảng phẳng, mỗi phần có key riêng: đổi thứ tự không làm mất chỗ đang gõ
  const view: ReactNode[] = []
  if (openId && !listed) view.push(open || <div className="op" key={openId}><Loading /></div>)
  else if (isNew) view.push(open || <div className="op" key="new"><Loading /></div>)
  for (const g of groupBookings(sortShipments(rows, sort).map((r) => (r.id === openId && pin.group ? { ...r, status: { run: 'New', done: 'Delivered', cancel: 'Cancelled' }[pin.group] } : r) as BookingListRow))) {
    view.push(<div key={`g-${g.key}`} className="grp">{g.label} · {g.rows.length} shipment</div>)
    for (const r of g.rows) {
      if (r.id === openId) { view.push(open || <div className="op" key={r.id}><Loading /></div>); continue }
      const us = r.booking_units ?? [], to = `/bookings/${r.id}${loc.search}`
      view.push(
        <div key={r.id} className={`g row${g.key === 'run' ? '' : ' done'}`} data-testid="bk-row" onClick={(e) => { if (!(e.target as HTMLElement).closest('a') && !window.getSelection()?.toString()) nav(to) }}>
          <div><div className="code">{r.booking_code}<Star b={r} onChange={onStar} onError={setError} /></div><Status3 status={r.status} /></div>
          <div className="min"><Link to={to} className="cus">{r.customer_name}{r.packing_area ? ` - ${r.packing_area}` : ''}</Link>
            <small>{route(r) || '—'}</small><small className="ngay">{r.transport_type === 'Import' ? 'Pickup' : 'Đóng'} {shortDT(bookingPackAt(r, us))} · Giao {shortDT(bookingDeliverAt(us))}{r.supplier_name?.trim() && <> · <span className="nvt">Nhà vận tải: <b>{r.supplier_name}</b></span></>}</small>
            {/* Ghi chú và nhà vận tải thấy ngay khi chưa mở (Dang 28/12) */}
            {r.special_instructions?.trim() && <div className="gc" title={r.special_instructions}><b>Ghi chú</b> {r.special_instructions}</div>}</div>
          <div>{vehicleMix(r, us)}<small>{progressText(unitProgress(us))}</small>{fees.get(r.id) ? <small className="fee">Phí cảng {fmtMoney(fees.get(r.id))}</small> : null}</div>
          <div className="min c-sum"><ContLines list={prog.get(r.id)} /></div>
          <div><ProgressCell list={prog.get(r.id)} /></div>
          <div className="chev"><Arrow dir="down" size={17} /></div>
        </div>)
    }
  }

  return (
    <div className="bb" ref={box}>
      <h1 className="an">All shipment</h1>
      {!has21 && <p className="canh" role="status">Database chưa chạy migration 0021: Xin CO, Kiểm dịch, mốc ngày riêng từng xe, loại hình Khác và 3 loại phí mới đang khoá. Phần còn lại dùng bình thường.</p>}
      {/* Thanh tìm kiếm + hàng tiêu đề cột luôn đứng yên khi cuộn (Dang 23/12) */}
      <div className="stk" ref={stk}>
      <div className="top">
        <div className="sr" role="search">
          <select aria-label="Tìm theo" value={kind} onChange={(e) => pickKind(e.target.value as Kind)}>
            <option value="all">Tất cả</option><option value="customer">Khách hàng</option><option value="status">Trạng thái</option><option value="date">Ngày</option>
          </select>
          <div className="v">
            {kind === 'all' && <><Icon name="search" size={16} /><input type="search" aria-label="Tìm kiếm" placeholder="Mã shipment, khách, số cont, biển số, tài xế…" value={search} onChange={(e) => setSearch(e.target.value)} /></>}
            {kind === 'customer' && <select aria-label="Khách hàng" value={filter.customer} onChange={(e) => setMany({ customer: e.target.value })}><option value="">Chọn khách hàng…</option>
              {[...new Set([...(filter.customer ? [filter.customer] : []), ...(hints?.customer ?? []).filter((x) => x.active).map((x) => x.name)])].map((n) => <option key={n} value={n}>{n}</option>)}</select>}
            {kind === 'status' && <select aria-label="Trạng thái" value={filter.status} onChange={(e) => setMany({ status: e.target.value })}><option value="">Chọn trạng thái…</option>
              <option value="open">Đang chạy</option><option value="Delivered">Đã giao</option><option value="Cancelled">Huỷ chuyến</option></select>}
            {kind === 'date' && <><DateInput aria-label="Ngày đóng / pickup từ" value={filter.from ?? ''} onChange={(v) => setMany({ from: v })} /><span>đến</span>
              <DateInput aria-label="Ngày đóng / pickup đến" value={filter.to ?? ''} onChange={(v) => setMany({ to: v })} /></>}
          </div>
        </div>
        {filtered && <button type="button" className="b txt sm" onClick={() => { setKind('all'); setSearch(''); const n = new URLSearchParams(sort ? { xep: sortParam(sort.key, sort.desc) } : {}); latest.current = n; setParams(n, { replace: true }) }}>Xoá lọc{extra ? ' (đang lọc thêm)' : ''}</button>}
        <span className="grow st" role="status">{note}</span>
        <button type="button" className="b" disabled={loading} onClick={() => { setNote(''); refresh(false) }} title="Lấy dữ liệu mới nhất" data-testid="bk-reload"><Icon name="refresh" size={16} /> Tải lại</button>
        <button type="button" className="b" disabled={xls} onClick={exportExcel} title="Chỉ các shipment đang lọc (nội bộ, không có giá)"><Icon name="download" size={16} /> {xls ? 'Đang xuất…' : 'Excel'}</button>
        {hasBrx && <><button type="button" className="b" onClick={() => { setNote(''); setGate('pack') }} title="Tài xế / xe / cont đóng hàng, làm giấy vào cổng"><Icon name="download" size={16} /> Brotex pickup</button>
          <button type="button" className="b" onClick={() => { setNote(''); setGate('deliver') }} title="Tài xế / xe / cont giao hàng, làm giấy ra cổng"><Icon name="download" size={16} /> Brotex delivery</button></>}
        {org.canEdit && <Link to={`/bookings/new${loc.search}`} className="b pri"><Icon name="plus" size={16} /> New shipment</Link>}
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="g hd"><div>Mã shipment</div>
        <div className="hd-sorts"><SortHead label="Khách · Tuyến" value={sorted('khach')} onPick={setSort('khach')}
          filter={{ title: 'Chọn tuyến', all: 'Mọi tuyến', value: filter.route ?? '', list: routes, onChange: (v) => setMany({ tuyen: v }) }} /><SortHead label="Ngày đóng hàng" kind="date" value={sorted('dong')} onPick={setSort('dong')} /></div><div>Số lượng</div><div className="c-sum">Tóm tắt từng xe</div><div>Tiến độ</div><div /></div>
      </div>
      <div className="box">
        {view}
        {loading && !rows.length && <Loading />}
        {!loading && !rows.length && !error && <EmptyState title={filtered ? 'Không có shipment khớp bộ lọc' : 'Chưa có shipment nào'}>{filtered ? 'Thử bỏ bớt bộ lọc.' : 'Bấm “New shipment” để bắt đầu.'}</EmptyState>}
        {more && <button type="button" className="b txt them" disabled={loading} onClick={() => loadPages(page + 1)}>Tải thêm</button>}
      </div>
      {gate && <BrotexGatePicker orgId={org.orgId} filter={filter} purpose={gate} onClose={() => setGate(null)} onDone={(m) => { setGate(null); setNote(m) }} />}
      {blocker.state === 'blocked' && <ConfirmDialog title="Chưa lưu thay đổi" danger confirmLabel="Bỏ thay đổi" cancelLabel="Ở lại" onCancel={() => blocker.reset()} onConfirm={() => { onDirty(false); blocker.proceed() }}>
        Shipment đang mở có chỗ sửa chưa lưu. Rời đi thì phần đó mất.</ConfirmDialog>}
    </div>
  )
}
