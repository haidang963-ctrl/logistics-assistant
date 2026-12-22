// U2 (trang tổng duyệt bản 3, Dang chốt 20/12): tóm tắt từng cont + "Xem chi tiết tiến độ" (ẩn sẵn) với hàng vòng
// ngang cho từng cont, thanh ngày đóng / hôm nay / ngày giao. Bấm vòng mở thẻ cập nhật đầy đủ của xe / cont đó
// (UnitSheet: giai đoạn, ngày, tài xế, giống trang chi tiết booking; Dang 21/12).
import { useEffect, useState } from 'react'
import UnitSheet from './UnitSheet'
import { loadBrotexForBookings } from '../lib/brotex'
import { unitTimeline, type Timeline, type TlCont, type TlTrip, type TlUnit } from '../lib/progress'
import { supabase } from '../lib/supabase'
import { fmtDate, vnToday } from '../lib/time'

export type ProgressMap = Map<string, Timeline[]> & { error?: string }
/** Sent after a dispatch saved from a step sheet: lists reload their progress */
const RELOAD = 'la-progress-reload'

/** Loads vehicles / containers and Brotex trips of the listed bookings and builds one timeline per live vehicle. */
export interface ProgBooking { id: string; unit_count: number; transport_at: string | null; transport_type?: string | null }

export async function loadProgress(orgId: string, bookings: ProgBooking[]): Promise<ProgressMap> {
  const map: ProgressMap = new Map()
  const bookingIds = bookings.map((b) => b.id)
  if (!bookingIds.length) return map
  const units: (TlUnit & { booking_id: string })[] = []
  for (let i = 0; i < bookingIds.length; i += 100) {
    const ids = bookingIds.slice(i, i + 100)
    let { data, error }: { data: unknown[] | null; error: { message: string } | null } = await supabase.from('booking_units')
      .select('id, booking_id, version, seq, status, truck_plate, driver_name, driver_phone, container_no, pickup_at, delivery_at, inspection, cont_stage, packed_at, delivered_at')
      .eq('org_id', orgId).in('booking_id', ids).order('seq').limit(5000)
    if (error) {
      // Dang 22/12: cột Tóm tắt / Tiến độ hiện "—" cho mọi booking. Ghi lỗi ra console và thử lại với các cột cơ bản,
      // để danh sách vẫn có tiến độ thay vì trống cả bảng.
      console.error('Tải tiến độ xe/cont lỗi, thử lại với cột cơ bản:', error)
      ;({ data, error } = await supabase.from('booking_units')
        .select('id, booking_id, version, seq, status, truck_plate, driver_name, driver_phone, container_no, pickup_at, delivery_at')
        .eq('org_id', orgId).in('booking_id', ids).order('seq').limit(5000))
    }
    if (error) throw error
    units.push(...((data ?? []) as unknown as (TlUnit & { booking_id: string })[]))
  }
  const brx = await loadBrotexForBookings(bookingIds).catch(() => ({ containers: [], trips: [] }))
  const conts = new Map<string, TlCont>(brx.containers.map((c) => [c.unit_id, c]))
  const trips = brx.trips as unknown as TlTrip[]
  const today = vnToday()
  const imports = new Set(bookings.filter((b) => b.transport_type === 'Import').map((b) => b.id))
  // Nhập khẩu: cả booking cùng một hàng bước (có kiểm hoá nếu một xe có)
  const insp = new Set(units.filter((u) => u.status !== 'Cancelled' && (u.inspection || u.cont_stage === 'waiting_inspection')).map((u) => u.booking_id))
  for (const u of units) {
    if (u.status === 'Cancelled') continue
    const list = map.get(u.booking_id) ?? []
    list.push(unitTimeline(u, conts.get(u.id), trips, today, { importing: imports.has(u.booking_id), insp: insp.has(u.booking_id) }))
    map.set(u.booking_id, list)
  }
  // Booking chưa có dòng xe / cont nào (vd 1 × Xe tải 2T chưa nhập xe): vẫn hiện "Xe 1/1 · Chưa điều xe"
  for (const b of bookings) {
    if (map.has(b.id) || units.some((u) => u.booking_id === b.id)) continue
    map.set(b.id, Array.from({ length: Math.max(1, b.unit_count || 1) }, (_, i) => unitTimeline({
      id: `${b.id}-v${i + 1}`, seq: i + 1, status: 'New', truck_plate: null, driver_name: null, driver_phone: null,
      container_no: null, pickup_at: b.transport_at, delivery_at: null,
    }, undefined, [], today, { importing: imports.has(b.id), insp: false })))
  }
  return map
}

export function useProgress(orgId: string, bookings: ProgBooking[]): ProgressMap {
  const [map, setMap] = useState<ProgressMap>(new Map())
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const on = () => setTick((n) => n + 1)
    window.addEventListener(RELOAD, on)
    return () => window.removeEventListener(RELOAD, on)
  }, [])
  const key = bookings.map((b) => `${b.id}|${b.unit_count}|${b.transport_at ?? ''}|${b.transport_type ?? ''}`).join(',')
  useEffect(() => {
    let live = true
    const list = key ? key.split(',').map((k) => { const [id, n, t, ty] = k.split('|'); return { id, unit_count: Number(n), transport_at: t || null, transport_type: ty || null } }) : []
    loadProgress(orgId, list).then((m) => { if (live) setMap(m) }).catch((e) => {
      console.error('Tải tiến độ lỗi:', e)
      if (!live) return
      // Vẫn hiện "Xe n/n" theo số xe của booking, kèm lý do lỗi để biết đường sửa
      const m: ProgressMap = new Map()
      m.error = (e as { message?: string })?.message ?? String(e)
      setMap(m)
    })
    return () => { live = false }
  }, [orgId, key, tick])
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
export function ProgressDetail({ bookingId, list }: { bookingId: string; list: Timeline[] }) {
  const [pick, setPick] = useState<{ t: Timeline; i: number } | null>(null)
  if (!list.length) return <p className="muted small">Booking chưa có xe / cont.</p>
  const late = list.filter((t) => t.tone === 'late').length
  const unitWord = list[0].brotex ? 'cont' : 'xe'
  return (
    <div className="pg-detail" data-testid="progress-detail">
      <div className="pg-head"><b>Tiến độ từng {unitWord}</b>
        <span className={late ? 'pg-late' : 'muted small'}>{late ? `${late} ${unitWord} trễ` : 'bấm vòng tròn để xem / cập nhật giai đoạn'}</span></div>
      <div className="pg-labels" aria-hidden="true">{list[0].steps.map((s) => <span key={s}>{s}</span>)}</div>
      {list.map((t, n) => (
        <div key={t.unit.id} className="pg-unit" data-testid="pg-unit">
          <div className="pg-head"><b>{n + 1} · {contName(t)}</b><span className={TONE[t.tone]}>{t.label}</span></div>
          <Dots t={t} onPick={(i) => setPick({ t, i })} />
          <div className="pg-bar" aria-label={`${t.importing ? 'Pickup' : 'Đóng'} ${dm(t.packAt)}, hôm nay ${dm(vnToday())}, giao ${dm(t.delAt)}`}>
            <span className="pg-track"><span className={`pg-fill ${TONE[t.tone]}`} style={{ width: `${t.pos}%` }} />
              {t.tone !== 'done' && <span className="pg-today" style={{ left: `${t.pos}%` }} />}</span>
            <span className="pg-dates">
              <span>{t.importing ? 'Pickup' : 'Đóng'} {dm(t.packAt)}{t.packDone ? ' ✓' : ''}</span>
              {t.tone !== 'done' && t.pos > 20 && t.pos < 80 && <b style={{ left: `${t.pos}%` }}>Hôm nay {dm(vnToday())}</b>}
              <span>Giao {dm(t.delAt)}{t.delDone ? ' ✓' : ''}</span>
            </span>
          </div>
        </div>
      ))}
      {pick && <UnitSheet bookingId={bookingId} unitId={pick.t.unit.id} title={`${pick.t.brotex ? 'Cont' : 'Xe'} ${list.indexOf(pick.t) + 1}/${list.length} · ${contName(pick.t)}`}
        onClose={() => setPick(null)} onChanged={() => window.dispatchEvent(new Event(RELOAD))} />}
    </div>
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
