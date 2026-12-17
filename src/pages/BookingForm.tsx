import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { createBooking, deleteBooking, getBooking, updateBooking } from '../lib/api'
import { FIELDS, emptyBooking, normalise, type BookingInput } from '../lib/fields'

export default function BookingForm() {
  const { id } = useParams()
  const isNew = !id
  const nav = useNavigate()
  const [values, setValues] = useState<Record<string, unknown>>(emptyBooking() as unknown as Record<string, unknown>)
  const [updatedAt, setUpdatedAt] = useState<string>('')
  const [loading, setLoading] = useState(!isNew)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (isNew) {
      setValues(emptyBooking() as unknown as Record<string, unknown>)
      setLoading(false)
      return
    }
    setLoading(true)
    getBooking(id)
      .then((b) => {
        setValues(b as unknown as Record<string, unknown>)
        setUpdatedAt(b.updated_at)
      })
      .catch((e) => setErrors([(e as Error).message]))
      .finally(() => setLoading(false))
  }, [id, isNew])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSaved(false)
    const { value, errors } = normalise(values)
    setErrors(errors)
    if (errors.length) return
    setSaving(true)
    try {
      if (isNew) {
        const b = await createBooking(value)
        nav(`/bookings/${b.id}`, { replace: true })
      } else {
        const b = await updateBooking(id, value as BookingInput)
        setValues(b as unknown as Record<string, unknown>)
        setUpdatedAt(b.updated_at)
      }
      setSaved(true)
    } catch (err) {
      setErrors([(err as Error).message])
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!id || !confirm(`Delete booking ${String(values.booking_no)}? This cannot be undone.`)) return
    try {
      await deleteBooking(id)
      nav('/bookings')
    } catch (err) {
      setErrors([(err as Error).message])
    }
  }

  if (loading) return <p className="muted">Loading…</p>

  return (
    <form className="booking-form" onSubmit={submit}>
      <div className="toolbar">
        <h1>{isNew ? 'New booking' : `Booking ${String(values.booking_no ?? '')}`}</h1>
        <Link to="/bookings">← Back to list</Link>
      </div>
      {updatedAt && <p className="muted small">Last updated {new Date(updatedAt).toLocaleString()}</p>}

      <div className="grid card">
        {FIELDS.map((f) => {
          const v = values[f.key]
          const str = v === null || v === undefined ? '' : String(v)
          const onChange = (e: { target: { value: string } }) => {
            setSaved(false)
            setValues((s) => ({ ...s, [f.key]: e.target.value }))
          }
          return (
            <label key={f.key} className={f.type === 'textarea' ? 'span-all' : ''}>
              {f.label}
              {f.required && <span className="req"> *</span>}
              {f.type === 'textarea' ? (
                <textarea rows={3} value={str} onChange={onChange} />
              ) : f.type === 'select' ? (
                <select value={str} onChange={onChange}>
                  {f.options?.map((o) => <option key={o}>{o}</option>)}
                </select>
              ) : (
                <input
                  type={f.type === 'date' ? 'date' : f.type === 'int' || f.type === 'decimal' ? 'number' : 'text'}
                  step={f.type === 'decimal' ? 'any' : f.type === 'int' ? 1 : undefined}
                  min={f.type === 'int' || f.type === 'decimal' ? 0 : undefined}
                  inputMode={f.type === 'decimal' ? 'decimal' : f.type === 'int' ? 'numeric' : undefined}
                  value={f.type === 'date' ? str.slice(0, 10) : str}
                  onChange={onChange}
                  required={f.required}
                />
              )}
            </label>
          )
        })}
      </div>

      {errors.length > 0 && (
        <ul className="error">{errors.map((er) => <li key={er}>{er}</li>)}</ul>
      )}
      {saved && <p className="success">Saved.</p>}

      <div className="toolbar sticky-actions">
        {!isNew ? <button type="button" className="danger" onClick={remove}>Delete</button> : <span />}
        <button className="primary" disabled={saving}>{saving ? 'Saving…' : isNew ? 'Create booking' : 'Save changes'}</button>
      </div>
    </form>
  )
}
