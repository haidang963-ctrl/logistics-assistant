import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { listBookings, type ListFilter } from '../lib/api'
import { exportBookings } from '../lib/excel'
import { FIELDS, STATUSES, formatDate, type Booking } from '../lib/fields'

const LIST_FIELDS = FIELDS.filter((f) => f.inList)

export default function BookingList() {
  const nav = useNavigate()
  const [filter, setFilter] = useState<ListFilter>({})
  const [rows, setRows] = useState<Booking[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async (f: ListFilter) => {
    setLoading(true)
    setError('')
    try {
      setRows(await listBookings(f))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  // Debounced reload when filters change
  useEffect(() => {
    const t = setTimeout(() => load(filter), 250)
    return () => clearTimeout(t)
  }, [filter, load])

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id))
  const selectedRows = useMemo(() => rows.filter((r) => selected.has(r.id)), [rows, selected])
  const hasFilter = Boolean(filter.search || filter.status || filter.from || filter.to)

  function toggle(id: string) {
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }
  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))
  }

  async function doExport(kind: 'all' | 'filtered' | 'selected') {
    setBusy('Preparing Excel…')
    setError('')
    try {
      if (kind === 'all') await exportBookings(await listBookings({}), 'all')
      else if (kind === 'filtered') await exportBookings(rows, 'filtered')
      else await exportBookings(selectedRows, 'selected')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const set = (k: keyof ListFilter) => (e: { target: { value: string } }) =>
    setFilter((f) => ({ ...f, [k]: e.target.value || undefined }))

  return (
    <section>
      <div className="toolbar">
        <h1>Bookings</h1>
        <Link to="/bookings/new" className="button primary">+ New booking</Link>
      </div>

      <div className="filters card">
        <input placeholder="Search booking no, customer, container…" value={filter.search ?? ''} onChange={set('search')} />
        <select value={filter.status ?? ''} onChange={set('status')}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <label className="inline">From <input type="date" value={filter.from ?? ''} onChange={set('from')} /></label>
        <label className="inline">To <input type="date" value={filter.to ?? ''} onChange={set('to')} /></label>
        {hasFilter && <button className="link" onClick={() => setFilter({})}>Clear</button>}
      </div>

      <div className="toolbar export-bar">
        <span className="muted">
          {loading ? 'Loading…' : `${rows.length} booking${rows.length === 1 ? '' : 's'}`}
          {selected.size > 0 && ` · ${selectedRows.length} selected`}
        </span>
        <div className="btn-group">
          <button onClick={() => doExport('all')} disabled={!!busy}>Export all</button>
          {hasFilter && <button onClick={() => doExport('filtered')} disabled={!!busy || !rows.length}>Export filtered</button>}
          <button onClick={() => doExport('selected')} disabled={!!busy || !selectedRows.length}>Export selected</button>
        </div>
      </div>
      {busy && <p className="muted">{busy}</p>}
      {error && <p className="error">{error}</p>}

      {!loading && rows.length === 0 && <p className="card muted">No bookings found.</p>}

      {rows.length > 0 && (
        <>
          {/* Desktop / tablet: table */}
          <div className="table-wrap card">
            <table>
              <thead>
                <tr>
                  <th><input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all" /></th>
                  {LIST_FIELDS.map((f) => <th key={f.key}>{f.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} onClick={() => nav(`/bookings/${r.id}`)}>
                    <td onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                    </td>
                    {LIST_FIELDS.map((f) => (
                      <td key={f.key}>
                        {f.key === 'status' ? (
                          <span className={`badge s-${r.status.replace(/\s/g, '').toLowerCase()}`}>{r.status}</span>
                        ) : f.type === 'date' ? formatDate(r[f.key] as string | null) : String(r[f.key] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone: cards */}
          <ul className="cards">
            <li className="select-all">
              <label><input type="checkbox" checked={allSelected} onChange={toggleAll} /> Select all</label>
            </li>
            {rows.map((r) => (
              <li key={r.id} className="card booking-card">
                <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label="Select" />
                <Link to={`/bookings/${r.id}`}>
                  <div className="row-between">
                    <strong>{r.booking_no}</strong>
                    <span className={`badge s-${r.status.replace(/\s/g, '').toLowerCase()}`}>{r.status}</span>
                  </div>
                  <div>{r.customer}</div>
                  <div className="muted small">
                    {[r.pol, r.pod].filter(Boolean).join(' → ')} {r.etd && `· ETD ${formatDate(r.etd)}`}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
