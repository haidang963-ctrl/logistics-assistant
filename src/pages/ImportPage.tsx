import { useState } from 'react'
import { Link } from 'react-router-dom'
import { listBookings, upsertBookings } from '../lib/api'
import { exportBookings, parseBookingsFile, type ParsedRow } from '../lib/excel'

export default function ImportPage() {
  const [fileName, setFileName] = useState('')
  const [rows, setRows] = useState<ParsedRow[] | null>(null)
  const [existing, setExisting] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  async function pick(file: File | undefined) {
    if (!file) return
    setRows(null)
    setError('')
    setDone('')
    setFileName(file.name)
    setBusy('Reading file…')
    try {
      const [parsed, current] = await Promise.all([parseBookingsFile(file), listBookings({})])
      setRows(parsed)
      setExisting(new Set(current.map((b) => b.booking_no)))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const bad = rows?.filter((r) => r.errors.length) ?? []
  const good = rows?.filter((r) => !r.errors.length) ?? []
  const updates = good.filter((r) => existing.has(r.value.booking_no)).length
  const inserts = good.length - updates

  async function backupThenRestore() {
    setError('')
    try {
      setBusy('Downloading a backup of current data first…')
      await exportBookings(await listBookings({}), 'pre-import-backup')
      setBusy('Restoring…')
      const n = await upsertBookings(good.map((r) => r.value))
      setDone(`Imported ${n} booking${n === 1 ? '' : 's'} (${inserts} new, ${updates} updated).`)
      setRows(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  return (
    <section>
      <h1>Import from Excel</h1>
      <div className="card">
        <p>
          Choose an Excel file exported from this app (or one with the same column headings). Rows are matched by
          <strong> Booking No</strong>: existing bookings are updated, new ones are added. Nothing is deleted.
        </p>
        <input type="file" accept=".xlsx" onChange={(e) => pick(e.target.files?.[0])} />
        {fileName && <p className="muted small">{fileName}</p>}
      </div>

      {busy && <p className="muted">{busy}</p>}
      {error && <p className="error">{error}</p>}
      {done && (
        <p className="success">
          {done} <Link to="/bookings">View bookings</Link>
        </p>
      )}

      {rows && (
        <div className="card">
          <p>
            <strong>{rows.length}</strong> rows found: <strong>{inserts}</strong> new, <strong>{updates}</strong> will
            update existing bookings{bad.length > 0 && <>, <strong className="error-text">{bad.length}</strong> with errors (will be skipped)</>}.
          </p>
          {bad.length > 0 && (
            <div className="table-wrap always">
              <table>
                <thead><tr><th>Row</th><th>Booking No</th><th>Problem</th></tr></thead>
                <tbody>
                  {bad.slice(0, 200).map((r) => (
                    <tr key={r.rowNumber}>
                      <td>{r.rowNumber}</td>
                      <td>{r.value.booking_no}</td>
                      <td className="error-text">{r.errors.join('; ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small">A backup of the current data is downloaded automatically before the import runs.</p>
          <div className="btn-group">
            <button className="primary" disabled={!good.length || !!busy} onClick={backupThenRestore}>
              Import {good.length} row{good.length === 1 ? '' : 's'}
            </button>
            <button onClick={() => setRows(null)} disabled={!!busy}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  )
}
