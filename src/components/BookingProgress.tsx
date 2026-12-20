// U2 (trang tổng duyệt bản 3, Dang chốt 20/12): tóm tắt từng cont + "Xem chi tiết tiến độ" (ẩn sẵn) với hàng vòng
// ngang cho từng cont, thanh ngày đóng / hôm nay / ngày giao, bấm vòng mở bảng nhỏ dẫn tới form đang có.
// Chỉ đọc dữ liệu sẵn có; mọi thay đổi vẫn làm ở trang chi tiết / sửa booking như trước.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from './Icon'
import { Dialog } from './ui'
import { loadBrotexForBookings } from '../lib/brotex'
import { unitTimeline, type Timeline, type TlCont, type TlTrip, type TlUnit } from '../lib/progress'
import { supabase } from '../lib/supabase'
import { fmtDate, fmtDateTime, vnToday } from '../lib/time'

export type ProgressMap = Map<string, Timeline[]>

/** Loads vehicles / containers and Brotex trips of the listed bookings and builds one timeline per live vehicle. */
export interface ProgBooking { id: string; unit_count: number; transport_at: string | null }

export async function loadProgress(orgId: string, bookings: ProgBooking[]): Promise<ProgressMap> {
  const map: ProgressMap = new Map()
  const bookingIds = bookings.map((b) => b.id)
  if (!bookingIds.length) return map
  const units: (TlUnit & { booking_id: string })[] = []
  for (let i = 0; i < bookingIds.length; i += 100) {
    const { data, error } = await supabase.from('booking_units')
      .select('id, booking_id, seq, status, truck_plate, driver_name, driver_phone, container_no, pickup_at, delivery_at, inspection')
      .eq('org_id', orgId).in('booking_id', bookingIds.slice(i, i + 100)).order('seq').limit(5000)
    if (error) throw error
    units.push(...((data ?? []) as unknown as (TlUnit & { booking_id: string })[]))
  }
  const brx = await loadBrotexForBookings(bookingIds).catch(() => ({ containers: [], trips: [] }))
  const conts = new Map<string, TlCont>(brx.containers.map((c) => [c.unit_id, c]))
  const trips = brx.trips as unknown as TlTrip[]
  const today = vnToday()
  for (const u of units) {
    if (u.status === 'Cancelled') continue
    const list = map.get(u.booking_id) ?? []
    list.push(unitTimeline(u, conts.get(u.id), trips, today))
    map.set(u.booking_id, list)
  }
  // Booking chưa có dòng xe / cont nào (vd 1 × Xe tải 2T chưa nhập xe): vẫn hiện "Xe 1/1 · Chưa điều xe"
  for (const b of bookings) {
    if (map.has(b.id) || units.some((u) => u.booking_id === b.id)) continue
    map.set(b.id, Array.from({ length: Math.max(1, b.unit_count || 1) }, (_, i) => unitTimeline({
      id: `${b.id}-v${i + 1}`, seq: i + 1, status: 'New', truck_plate: null, driver_name: null, driver_phone: null,
      container_no: null, pickup_at: b.transport_at, delivery_at: null,
    }, undefined, [], today)))
  }
  return map
}

export function useProgress(orgId: string, bookings: ProgBooking[]): ProgressMap {
  const [map, setMap] = useState<ProgressMap>(new Map())
  const key = bookings.map((b) => `${b.id}|${b.unit_count}|${b.transport_at ?? ''}`).join(',')
  useEffect(() => {
    let live = true
    const list = key ? key.split(',').map((k) => { const [id, n, t] = k.split('|'); return { id, unit_count: Number(n), transport_at: t || null } }) : []
    loadProgress(orgId, list).then((m) => { if (live) setMap(m) }).catch(() => { if (live) setMap(new Map()) })
    return () => { live = false }
  }, [orgId, key])
  return map
}

const TONE: Record<Timeline['tone'], string> = { late: 'pg-late', soon: 'pg-soon', ok: 'pg-ok', done: 'pg-done' }
const contName = (t: Timeline) => t.unit.container_no || (t.brotex ? 'chưa có số' : `Xe ${t.unit.seq}`)

/** One line per container: "Cont 1/4 · TSTU… · Neo chờ CO 1 ngày", then customs inspection */
export function ContLines({ list }: { list: Timeline[] | undefined }) {
  if (!list?.length) return null
  const insp = list.filter((t) => t.unit.inspection)
  return (
    <div className="pg-lines" data-testid="cont-lines">
      {list.map((t, i) => (
        <div key={t.unit.id} className="pg-line">
          <span>{t.brotex ? 'Cont' : 'Xe'} {i + 1}/{list.length} · <span className="muted">{contName(t)}</span></span>
          <b className={TONE[t.tone]}>{t.tone === 'late' ? t.label : t.text}</b>
        </div>
      ))}
      {insp.length > 0 && <div className="pg-insp">Kiểm hoá luồng đỏ · {insp.map((t) => `cont ${list.indexOf(t) + 1}`).join(', ')}</div>}
    </div>
  )
}

/** Hàng vòng tròn ngang. onPick(i) khi bấm một vòng. */
function Dots({ t, onPick, labels }: { t: Timeline; onPick?: (i: number) => void; labels?: boolean }) {
  return (
    <div className="pg-dots">
      {t.steps.map((s, i) => {
        const cls = i < t.step ? 'done' : i === t.step ? (t.tone === 'late' ? 'now late' : 'now') : ''
        return (
          <button key={s} type="button" className={`pg-dot ${cls}`} disabled={!onPick} onClick={() => onPick?.(i)}
            aria-label={`${s}${i < t.step ? ': xong' : i === t.step ? ': đang ở bước này' : ''}`}>
            <span className="pg-c" />{labels && <span className="pg-l">{s}</span>}
          </button>
        )
      })}
    </div>
  )
}

const dm = (iso: string | null) => (iso ? fmtDate(iso).slice(0, 5) : '—')

/** "Xem chi tiết tiến độ": tiến độ chung (cont chậm nhất) + từng cont có ngày */
export function ProgressDetail({ bookingId, list, canEdit }: { bookingId: string; list: Timeline[]; canEdit: boolean }) {
  const [pick, setPick] = useState<{ t: Timeline; i: number } | null>(null)
  if (!list.length) return <p className="muted small">Booking chưa có xe / cont.</p>
  const late = list.filter((t) => t.tone === 'late').length
  const unitWord = list[0].brotex ? 'cont' : 'xe'
  return (
    <div className="pg-detail" data-testid="progress-detail">
      <div className="pg-head"><b>Tiến độ từng {unitWord}</b>
        <span className={late ? 'pg-late' : 'muted small'}>{late ? `${late} ${unitWord} trễ` : 'bấm vòng tròn để xem / cập nhật'}</span></div>
      <div className="pg-labels" aria-hidden="true">{list[0].steps.map((s) => <span key={s}>{s}</span>)}</div>
      {list.map((t, n) => (
        <div key={t.unit.id} className="pg-unit" data-testid="pg-unit">
          <div className="pg-head"><b>{n + 1} · {contName(t)}</b><span className={TONE[t.tone]}>{t.label}</span></div>
          <Dots t={t} onPick={(i) => setPick({ t, i })} />
          <div className="pg-bar" aria-label={`Đóng ${dm(t.packAt)}, hôm nay ${dm(vnToday())}, giao ${dm(t.delAt)}`}>
            <span className="pg-track"><span className={`pg-fill ${TONE[t.tone]}`} style={{ width: `${t.pos}%` }} />
              {t.tone !== 'done' && <span className="pg-today" style={{ left: `${t.pos}%` }} />}</span>
            <span className="pg-dates">
              <span>Đóng {dm(t.packAt)}{t.packDone ? ' ✓' : ''}</span>
              {t.tone !== 'done' && t.pos > 20 && t.pos < 80 && <b style={{ left: `${t.pos}%` }}>Hôm nay {dm(vnToday())}</b>}
              <span>Giao {dm(t.delAt)}{t.delDone ? ' ✓' : ''}</span>
            </span>
          </div>
        </div>
      ))}
      {pick && <StepSheet bookingId={bookingId} t={pick.t} i={pick.i} canEdit={canEdit} onClose={() => setPick(null)} />}
    </div>
  )
}

/** Bấm vòng: thông tin bước + nút dẫn tới đúng chỗ đang có trong app */
function StepSheet({ bookingId, t, i, canEdit, onClose }: { bookingId: string; t: Timeline; i: number; canEdit: boolean; onClose: () => void }) {
  const s = t.steps[i]
  const deliverStep = t.brotex ? i >= 4 : i >= 2
  const trip = deliverStep ? t.deliver : t.pack
  const driver = trip?.driver_name ?? t.unit.driver_name
  const phone = trip?.driver_phone ?? t.unit.driver_phone
  const plate = trip?.truck_plate ?? t.unit.truck_plate
  const when = deliverStep ? t.delAt : t.packAt
  return (
    <Dialog title={`${contName(t)} · ${s}`} onClose={onClose}>
      <div className="pg-sheet">
        <p style={{ margin: 0 }}>{i < t.step ? 'Đã xong.' : i === t.step ? 'Đang ở bước này.' : 'Chưa tới.'} {t.label}</p>
        <p className="muted" style={{ margin: 0 }}>
          {driver ? <><b>{driver}</b>{plate && ` · ${plate}`}{phone && ` · ${phone}`}</> : 'Chưa có tài xế.'}
          {trip?.supplier_name && <><br />Nhà vận tải: {trip.supplier_name}</>}
          {when && <><br />{deliverStep ? 'Giao' : 'Đóng hàng'}: {fmtDateTime(when)}</>}
        </p>
        <div className="pg-actions">
          {canEdit && <Link className="btn btn-primary" to={`/bookings/${bookingId}`}><Icon name="truck" size={16} /> {driver ? 'Đổi tài xế / cập nhật' : 'Điều xe'}</Link>}
          {phone && <a className="btn" href={`tel:${phone.replace(/[^\d+]/g, '')}`}><Icon name="phone" size={16} /> Gọi {phone}</a>}
          {canEdit && <Link className="btn" to={`/bookings/${bookingId}/edit`}><Icon name="edit" size={16} /> Sửa booking</Link>}
        </div>
        <p className="muted small" style={{ margin: 0 }}>Các nút mở trang chi tiết / sửa booking đang có; đổi giai đoạn, điều xe, thay xe làm ở đó như trước.</p>
      </div>
    </Dialog>
  )
}

/** Laptop table cell: one summary line + mini bar + label */
export function ProgressCell({ list }: { list: Timeline[] | undefined }) {
  if (!list?.length) return <span className="muted">—</span>
  const slowest = list.reduce((a, b) => (b.step < a.step ? b : a))
  const worst = list.find((t) => t.tone === 'late') ?? slowest
  const late = list.filter((t) => t.tone === 'late').length
  return (
    <span className="pg-cell">
      <span className="ov-mini">{slowest.steps.map((s, i) => <i key={s} className={i < slowest.step ? 'on' : ''} />)}</span>
      <span className={TONE[worst.tone]}>{late > 1 ? `${late} cont trễ` : worst.tone === 'late' ? worst.label : slowest.text}</span>
    </span>
  )
}
