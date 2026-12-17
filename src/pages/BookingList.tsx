import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import StatusBadge from '../components/StatusBadge'
import { DateInput } from '../components/DateTimeInputs'
import { EmptyState, ErrorBox, Loading, PageHeader } from '../components/ui'
import { useOrg } from '../lib/auth'
import { listBookings, route, type BookingFilter, type BookingListRow } from '../lib/bookings'
import { progressText, statusMismatch, unitProgress } from '../lib/status'
import type { BookingStatus, TransportType } from '../lib/database.types'
import { STATUSES, STATUS_LABEL, TRANSPORT_LABEL, TRANSPORT_TYPES } from '../lib/labels'
import { errorText } from '../lib/supabase'
import { fmtDate, fmtDateTime } from '../lib/time'

export default function BookingList() {
  const org = useOrg()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const filter: BookingFilter = {
    search: params.get('q') ?? '',
    status: (params.get('status') ?? '') as BookingFilter['status'],
    transportType: (params.get('type') ?? '') as TransportType | '',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
  }
  const [search, setSearch] = useState(filter.search ?? '')
  const [rows, setRows] = useState<BookingListRow[]>([])
  const [more, setMore] = useState(false)
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const key = params.toString()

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
    setParams((p) => {
      const n = new URLSearchParams(p)
      if (v) n.set(k, v)
      else n.delete(k)
      return n
    }, { replace: true })
  }
  const hasFilter = Boolean(filter.search || filter.status || filter.transportType || filter.from || filter.to)

  return (
    <section>
      <PageHeader title="Booking" subtitle="Tạo, tìm và cập nhật booking"
        actions={org.canEdit && <Link to="/bookings/new" className="btn btn-primary"><Icon name="plus" /> Booking mới</Link>} />

      <div className="card flush">
        <div className="toolbar">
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
          <select aria-label="Loại vận chuyển" value={filter.transportType} onChange={(e) => setParam('type', e.target.value)}>
            <option value="">Loại vận chuyển</option>
            {TRANSPORT_TYPES.map((t) => <option key={t} value={t}>{TRANSPORT_LABEL[t]}</option>)}
          </select>
          <div className="range" title="Lọc theo ngày vận chuyển">
            <DateInput aria-label="Vận chuyển từ ngày" value={filter.from ?? ''} onChange={(v) => setParam('from', v)} />
            <span className="muted">–</span>
            <DateInput aria-label="Vận chuyển đến ngày" value={filter.to ?? ''} onChange={(v) => setParam('to', v)} />
          </div>
          {hasFilter && <button className="btn btn-ghost" onClick={() => { setSearch(''); setParams({}, { replace: true }) }}>Xoá lọc</button>}
          <span className="count">{loading ? 'Đang tải…' : `${rows.length}${more ? '+' : ''} booking`}</span>
        </div>

        {error && <div style={{ padding: 16 }}><ErrorBox>{error}</ErrorBox></div>}
        {loading && !rows.length && <div style={{ padding: '0 16px' }}><Loading /></div>}
        {!loading && !rows.length && !error && (
          <EmptyState title={hasFilter ? 'Không có booking khớp bộ lọc' : 'Chưa có booking nào'}>
            {hasFilter ? 'Thử bỏ bớt bộ lọc.' : 'Bấm “Booking mới” để bắt đầu.'}
          </EmptyState>
        )}

        {rows.length > 0 && (
          <>
            <div className="table-scroll only-desktop">
              <table className="table">
                <thead>
                  <tr>
                    <th>Mã booking</th><th>Khách hàng</th><th>Tuyến</th><th>Vận chuyển</th>
                    <th>Xe / Cont</th><th>Nhà vận tải</th><th>Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((b) => (
                    <tr key={b.id} className="clickable" onClick={() => nav(`/bookings/${b.id}`)}>
                      <td className="cell-2"><Link to={`/bookings/${b.id}`} className="id" onClick={(e) => e.stopPropagation()}>{b.booking_code}</Link>
                        <span className="sub">{fmtDate(b.booking_date)} · {TRANSPORT_LABEL[b.transport_type]}</span></td>
                      <td>{b.customer_name}</td>
                      <td>{route(b) || <span className="muted">—</span>}</td>
                      <td className="tight mono">{fmtDateTime(b.transport_at) || <span className="muted">—</span>}</td>
                      <td className="cell-2 tight">{b.unit_count} × {b.vehicle_type || 'xe'}<UnitProgressLine b={b} /></td>
                      <td>{b.supplier_name || <span className="muted">—</span>}</td>
                      <td><StatusBadge status={b.status as BookingStatus} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="list only-mobile">
              {rows.map((b) => (
                <li key={b.id}>
                  <Link to={`/bookings/${b.id}`} className="list-item">
                    <div className="li-top"><span className="li-title">{b.booking_code}</span><StatusBadge status={b.status} /></div>
                    <div className="li-line"><Icon name="user" size={14} /><span>{b.customer_name}</span></div>
                    <div className="li-line"><Icon name="pin" size={14} /><span>{route(b) || 'Chưa có tuyến'}</span></div>
                    <div className="li-line"><Icon name="clock" size={14} />
                      <span>{fmtDateTime(b.transport_at) || 'Chưa có giờ'} · {b.unit_count} × {b.vehicle_type || 'xe'}{b.supplier_name && ` · ${b.supplier_name}`}</span></div>
                    <UnitProgressLine b={b} mobile />
                  </Link>
                </li>
              ))}
            </ul>
            {more && <div style={{ padding: 12 }}><button className="btn btn-block" onClick={loadMore} disabled={loading}>Tải thêm</button></div>}
          </>
        )}
      </div>
    </section>
  )
}

/** "2/3 xe đã giao", highlighted when the booking status does not match its units */
function UnitProgressLine({ b, mobile }: { b: BookingListRow; mobile?: boolean }) {
  const units = b.booking_units ?? []
  const text = progressText(unitProgress(units))
  if (!text) return null
  const note = statusMismatch(b.status, units)
  const cls = note?.level === 'warn' ? 'warn-text' : ''
  return mobile
    ? <div className={`li-line small ${cls}`}><Icon name="truck" size={14} /><span title={note?.text}>{text}{note?.level === 'warn' && ' · cần kiểm tra'}</span></div>
    : <span className={`sub ${cls}`} title={note?.text}>{text}{note?.level === 'warn' && ' · cần kiểm tra'}</span>
}
