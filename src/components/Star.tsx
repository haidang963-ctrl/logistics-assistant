import { useState } from 'react'
import { useOrg } from '../lib/auth'
import { setStar, type BookingListRow } from '../lib/bookings'
import { errorText } from '../lib/supabase'

/** Dấu sao cho shipment quan trọng (Dang 29/12). Database chưa có 0026 thì không hiện */
export default function Star({ b, onChange, onError }: { b: BookingListRow; onChange: (id: string, starred: boolean) => void; onError: (m: string) => void }) {
  const org = useOrg()
  const [busy, setBusy] = useState(false)
  if (b.starred === undefined || (!org.canEdit && !b.starred)) return null
  const on = b.starred
  async function toggle() {
    setBusy(true); onError(''); onChange(b.id, !on) // đổi màu ngay, lỗi thì trả lại
    try { await setStar(b.id, !on) } catch (e) { onChange(b.id, on); onError(errorText(e)) } finally { setBusy(false) }
  }
  return (
    <button type="button" className={`sao${on ? ' on' : ''}`} aria-pressed={on} disabled={!org.canEdit} aria-label={`Shipment quan trọng ${b.booking_code}`} title={on ? 'Bỏ dấu sao' : 'Đánh dấu quan trọng'}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (!busy) void toggle() }}>
      <svg width="18" height="18" viewBox="0 0 24 24" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M12 2.8l2.85 5.9 6.45.9-4.7 4.55 1.15 6.45L12 17.5l-5.75 3.1 1.15-6.45L2.7 9.6l6.45-.9z" /></svg>
    </button>
  )
}
