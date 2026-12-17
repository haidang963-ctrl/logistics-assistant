import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import StatusBadge from '../components/StatusBadge'
import { useOrg } from '../lib/auth'
import { listBookings, route, type Booking, type BookingFilter } from '../lib/bookings'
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
  const [rows, setRows] = useState<Booking[]>([])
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
      <div className="page-head">
        <h1>Booking</h1>
        {org.canEdit && <Link to="/bookings/new" className="button primary"><Icon name="plus" /> Booking mới</Link>}
      </div>

      <div className="filters panel">
        <input className="f-search" type="search" placeholder="Tìm mã booking, khách hàng, container, biển số…"
          value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={filter.status} onChange={(e) => setParam('status', e.target.value)}>
          <option value="">Tất cả trạng thái</option>
          <option value="open">Đang hoạt động</option>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <select value={filter.transportType} onChange={(e) => setParam('type', e.target.value)}>
          <option value="">Tất cả loại</option>
          {TRANSPORT_TYPES.map((t) => <option key={t} value={t}>{TRANSPORT_LABEL[t]}</option>)}
        </select>
        <label className="inline"><span>Từ</span><input type="date" value={filter.from} onChange={(e) => setParam('from', e.target.value)} /></label>
        <label className="inline"><span>Đến</span><input type="date" value={filter.to} onChange={(e) => setParam('to', e.target.value)} /></label>
        {hasFilter && <button className="link" onClick={() => { setSearch(''); setParams({}, { replace: true }) }}>Xoá lọc</button>}
      </div>

      <p className="muted small">
        {loading ? 'Đang tải…' : `${rows.length}${more ? '+' : ''} booking`}
        {(filter.from || filter.to) && ' · lọc theo ngày vận chuyển'}
      </p>
      {error && <p className="error">{error}</p>}
      {!loading && !rows.length && !error && <p className="panel muted">Không có booking nào.</p>}

      {rows.length > 0 && (
        <>
          <div className="table-wrap panel">
            <table>
              <thead>
                <tr>
                  <th>Mã booking</th><th>Ngày</th><th>Loại</th><th>Khách hàng</th><th>Tuyến</th>
                  <th>Vận chuyển</th><th>Xe/Cont</th><th>Nhà vận tải</th><th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => (
                  <tr key={b.id} onClick={() => nav(`/bookings/${b.id}`)}>
                    <td><Link to={`/bookings/${b.id}`} onClick={(e) => e.stopPropagation()}>{b.booking_code}</Link></td>
                    <td>{fmtDate(b.booking_date)}</td>
                    <td>{TRANSPORT_LABEL[b.transport_type]}</td>
                    <td>{b.customer_name}</td>
                    <td className="wrap">{route(b)}</td>
                    <td>{fmtDateTime(b.transport_at)}</td>
                    <td>{b.unit_count} × {b.vehicle_type ?? ''}</td>
                    <td>{b.supplier_name}</td>
                    <td><StatusBadge status={b.status as BookingStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="cards">
            {rows.map((b) => (
              <li key={b.id}>
                <Link to={`/bookings/${b.id}`} className="card-link panel">
                  <div className="row-between"><strong>{b.booking_code}</strong><StatusBadge status={b.status} /></div>
                  <div>{b.customer_name}</div>
                  <div className="muted small">{route(b) || 'Chưa có tuyến'}</div>
                  <div className="muted small">
                    {fmtDateTime(b.transport_at) || 'Chưa có giờ'} · {b.unit_count} × {b.vehicle_type ?? 'xe'}
                    {b.supplier_name && ` · ${b.supplier_name}`}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          {more && <button className="block" onClick={loadMore} disabled={loading}>Tải thêm</button>}
        </>
      )}
    </section>
  )
}
