// Excel Brotex theo booking (Dang 21/12): nút ở Tổng quan / trang Booking mở danh sách booking Brotex có cont đã điều xe
// ("BK-2612-0001 · 1x40 · Khu B · 22/12"); bấm 1 booking → tải file của booking đó. Chỉ có 1 booking thì tải luôn.
import { useEffect, useState } from 'react'
import Icon from './Icon'
import { Dialog, ErrorBox } from './ui'
import { downloadBookingGate, loadBrotexBookingGates, type BookingGate } from '../lib/bookingExcel'
import type { BookingFilter } from '../lib/bookings'
import type { TripPurpose } from '../lib/database.types'
import { errorText } from '../lib/supabase'

export default function BrotexGatePicker({ orgId, filter, purpose: initial, onClose, onDone }: {
  orgId: string; filter: BookingFilter; purpose?: TripPurpose; onClose: () => void; onDone: (msg: string) => void
}) {
  const [purpose, setPurpose] = useState<TripPurpose | undefined>(initial)
  if (!purpose) return (
    <Dialog title="Excel Brotex" onClose={onClose}>
      <div className="gate-pick" data-testid="gate-purpose">
        <button type="button" className="btn gate-pick-item" onClick={() => setPurpose('pack')}><Icon name="download" size={16} /> Đóng hàng</button>
        <button type="button" className="btn gate-pick-item" onClick={() => setPurpose('deliver')}><Icon name="download" size={16} /> Kéo giao</button>
      </div>
    </Dialog>
  )
  return <GateList orgId={orgId} filter={filter} purpose={purpose} onClose={onClose} onDone={onDone} />
}

function GateList({ orgId, filter, purpose, onClose, onDone }: {
  orgId: string; filter: BookingFilter; purpose: TripPurpose; onClose: () => void; onDone: (msg: string) => void
}) {
  const what = purpose === 'pack' ? 'đóng hàng' : 'kéo giao'
  const [list, setList] = useState<BookingGate[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    loadBrotexBookingGates(orgId, filter, purpose).then(async (l) => {
      if (!live) return
      if (l.length === 0) return onDone(`Chưa có shipment Brotex nào có cont đã điều xe ${what}.`)
      if (l.length === 1) { await downloadBookingGate(l[0]); return onDone(`Đã tải ${l[0].fileName}`) }
      setList(l)
    }).catch((e) => live && setError(errorText(e)))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, purpose])
  async function pick(g: BookingGate) {
    setBusy(true)
    try { await downloadBookingGate(g); onDone(`Đã tải ${g.fileName}`) } catch (e) { setError(errorText(e)); setBusy(false) }
  }
  return (
    <Dialog title={`Excel Brotex ${what}: chọn shipment`} onClose={onClose}>
      {error && <ErrorBox>{error}</ErrorBox>}
      {!list && !error && <p className="muted">Đang tìm shipment có cont đã điều xe…</p>}
      {list && (
        <div className="gate-pick" data-testid="gate-pick">
          {list.map((g) => (
            <button key={g.booking.id} type="button" className="btn gate-pick-item" disabled={busy} onClick={() => pick(g)}>
              <Icon name="download" size={16} /> <span>{g.label}</span><span className="muted small">{g.rows.length} cont</span>
            </button>
          ))}
        </div>
      )}
    </Dialog>
  )
}
