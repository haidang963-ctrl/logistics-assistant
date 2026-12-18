import { useState, type FormEvent } from 'react'
import { DateInput } from './DateTimeInputs'
import { Dialog, ErrorBox, Field } from './ui'
import { useToast } from './toast'
import { useOrg } from '../lib/auth'
import { useOnline } from '../lib/hooks'
import { errorText } from '../lib/supabase'
import { vnToday } from '../lib/time'

/** "Xuất Excel Brotex": internal file, chosen by booking date. */
export default function BrotexExportDialog({ onClose }: { onClose: () => void }) {
  const org = useOrg()
  const toast = useToast()
  const online = useOnline()
  const today = vnToday()
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`)
  const [to, setTo] = useState(today)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (from && to && from > to) return setError('“Từ ngày” phải trước hoặc bằng “Đến ngày”.')
    setBusy(true)
    setError('')
    try {
      const { exportBrotexExcel } = await import('../lib/brotexExcel')
      const n = await exportBrotexExcel(org.orgId, from, to)
      toast(`Đã xuất ${n.containers} container, ${n.trips} lần điều xe.`)
      onClose()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <Dialog title="Xuất Excel Brotex (nội bộ)" onClose={() => !busy && onClose()}
      footer={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>Huỷ</button>
        <button type="submit" form="brx-export" className="btn btn-primary" disabled={busy || !online}>{busy ? 'Đang xuất…' : 'Xuất Excel'}</button>
      </>}>
      <form id="brx-export" onSubmit={run}>
        <p className="small muted" style={{ marginTop: 0 }}>
          File nội bộ, 2 sheet: Tổng hợp container và Lịch sử điều xe. Không có giá. Giờ Việt Nam.
        </p>
        <div className="form-grid">
          <Field label="Ngày booking từ"><DateInput aria-label="Ngày booking từ" value={from} onChange={setFrom} /></Field>
          <Field label="Đến ngày"><DateInput aria-label="Ngày booking đến" value={to} onChange={setTo} /></Field>
        </div>
        {error && <div style={{ marginTop: 12 }}><ErrorBox>{error}</ErrorBox></div>}
      </form>
    </Dialog>
  )
}
