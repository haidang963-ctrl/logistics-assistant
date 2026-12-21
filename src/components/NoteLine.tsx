// Ghi chú sửa tại chỗ (Dang 21/12): Ghi chú booking (Yêu cầu đặc biệt) và Ghi chú xe.
// Cả hai vào cột "Ghi chú" của file Excel booking (file nội bộ). Không cần mở form Sửa booking.
import { useState } from 'react'
import Icon from './Icon'
import { errorText } from '../lib/supabase'

export default function NoteLine({ label, value, canEdit, placeholder, onSave, testId }: {
  label: string; value: string | null | undefined; canEdit: boolean; placeholder: string
  onSave: (text: string) => Promise<void>; testId?: string
}) {
  const [text, setText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const v = (value ?? '').trim()
  if (!v && !canEdit) return null

  async function save() {
    if (text === null) return
    setBusy(true); setError('')
    try { await onSave(text); setText(null) } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }

  if (text !== null) return (
    <div className="note-line editing" data-testid={testId}>
      <span className="note-label">{label}</span>
      <textarea rows={3} value={text} maxLength={2000} autoFocus placeholder={placeholder} aria-label={label}
        onChange={(e) => setText(e.target.value)} disabled={busy} />
      {error && <span className="note-err">{error}</span>}
      <span className="note-btns">
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => { setText(null); setError('') }}>Huỷ</button>
        <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={save}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
      </span>
    </div>
  )
  return (
    <div className="note-line" data-testid={testId}>
      <span className="note-ic"><Icon name="note" size={15} /></span>
      <span className="note-body">
        <span className="note-label">{label}</span>
        {v ? <span className="note-text">{v}</span> : <span className="note-empty">{placeholder}</span>}
      </span>
      {canEdit && <button type="button" className="link-btn note-edit" onClick={() => setText(v)}>{v ? 'Sửa' : 'Thêm'}</button>}
    </div>
  )
}
