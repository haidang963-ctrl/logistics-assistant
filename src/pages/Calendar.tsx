// Phase 2B-1: Lịch — reminders placed by Deadline (Vietnam days) + vehicle pickup / delivery times (view only, on/off).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import ReminderDetail from '../components/ReminderDetail'
import ReminderForm from '../components/ReminderForm'
import { useToast } from '../components/toast'
import { Dialog, ErrorBox, Loading, PageHeader, Segmented } from '../components/ui'
import { useAuth, useOrg } from '../lib/auth'
import { useWide } from '../lib/hooks'
import {
  VIEW_PARAM, WEEKDAY_SHORT, dayLabel, groupByDay, loadCalendarReminders, loadVehicleTimes, matchReminder, reminderEvents, shiftDate,
  vehicleEvents, viewDays, viewFromParam, viewTitle, type CalEvent, type CalView, type VehicleTime,
} from '../lib/calendar'
import { loadMaster, type MasterItem } from '../lib/master'
import { useNotifications } from '../lib/notifications'
import { KINDS, KIND_LABEL, KIND_SHORT, customerText, linkText, loadMembers, type Member, type ReminderItem } from '../lib/reminders'
import { errorText } from '../lib/supabase'
import { combineVn, fmtTime, vnToday } from '../lib/time'

const MAX_IN_CELL = 3
const VIEWS: { value: CalView; label: string }[] = [{ value: 'day', label: 'Ngày' }, { value: 'week', label: 'Tuần' }, { value: 'month', label: 'Tháng' }]

export default function Calendar() {
  const org = useOrg()
  const wide = useWide()
  const [sheet, setSheet] = useState(false)
  const me = useAuth().session?.user.id ?? ''
  const toast = useToast()
  const nav = useNavigate()
  const { tick, refresh } = useNotifications()
  const [params, setParams] = useSearchParams()
  const latest = useRef(params)
  useEffect(() => { latest.current = params }, [params])
  const setMany = (kv: Record<string, string>) => {
    const p = new URLSearchParams(latest.current)
    for (const [k, v] of Object.entries(kv)) { if (v) p.set(k, v); else p.delete(k) }
    latest.current = p
    setParams(p, { replace: true })
  }
  const set = (k: string, v: string) => setMany({ [k]: v })

  const today = vnToday()
  const view = viewFromParam(params.get('xem'))
  const dParam = params.get('ngay') ?? ''
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dParam) ? dParam : today
  const who = params.get('nguoi') ?? 'me'
  const kind = params.get('loai') ?? ''
  const customer = params.get('kh') ?? ''
  const showVeh = params.get('xe') !== '0'
  const showClosed = params.get('xong') === '1'
  const openId = params.get('r')

  const days = useMemo(() => viewDays(view, date), [view, date])
  const from = days[0], to = days[days.length - 1]

  const [rems, setRems] = useState<ReminderItem[] | null>(null)
  const [veh, setVeh] = useState<VehicleTime[]>([])
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [members, setMembers] = useState<Member[]>([])
  const [customers, setCustomers] = useState<MasterItem[]>([])
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    let live = true
    setError('')
    Promise.all([
      loadCalendarReminders(org.orgId, from, to, showClosed),
      showVeh ? loadVehicleTimes(org.orgId, from, to) : Promise.resolve([]),
    ]).then(([r, v]) => { if (live) { setRems(r); setVeh(v) } }).catch((e) => { if (live) setError(errorText(e)) })
    return () => { live = false }
  }, [org.orgId, from, to, showClosed, showVeh, tick, reload])
  useEffect(() => {
    loadMembers(org.orgId).then(setMembers).catch(() => {})
    loadMaster(org.orgId, 'customer').then(setCustomers).catch(() => {})
  }, [org.orgId])
  const reloadAll = useCallback(() => setReload((n) => n + 1), [])

  const shownRems = useMemo(() => (rems ?? []).filter((r) => matchReminder(r, { who, me, kind, customer })), [rems, who, me, kind, customer])
  const shownVeh = useMemo(() => showVeh ? veh.filter((v) => !customer || v.customerId === customer) : [], [veh, showVeh, customer])
  const byDay = useMemo(() => groupByDay([...reminderEvents(shownRems), ...vehicleEvents(shownVeh)]), [shownRems, shownVeh])
  const inRange = (e: CalEvent) => view === 'month' ? e.day.startsWith(date.slice(0, 7)) : e.day >= from && e.day <= to
  const remCount = [...byDay.values()].flat().filter((e) => e.type === 'reminder' && inRange(e)).length
  const vehCount = [...byDay.values()].flat().filter((e) => e.type === 'vehicle' && inRange(e)).length

  const openEvent = (e: CalEvent) => e.type === 'reminder' ? set('r', e.reminder.id) : nav(`/bookings/${e.bookingId}`)
  const goDay = (d: string) => setMany({ xem: VIEW_PARAM.day, ngay: d })
  const filtersOn = who !== 'me' || kind || customer

  const filters = (
    <>
          <select aria-label="Người phụ trách" value={who} onChange={(e) => set('nguoi', e.target.value === 'me' ? '' : e.target.value)}>
            <option value="me">Của tôi</option>
            <option value="all">Tất cả mọi người</option>
            {members.filter((m) => m.id !== me).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <select aria-label="Loại nhắc việc" value={kind} onChange={(e) => set('loai', e.target.value)}>
            <option value="">Mọi loại</option>
            {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
          <select aria-label="Khách hàng" value={customer} onChange={(e) => set('kh', e.target.value)}>
            <option value="">Mọi khách hàng</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <label className="cal-toggle"><input type="checkbox" checked={showVeh} onChange={(e) => set('xe', e.target.checked ? '' : '0')} /> Giờ xe</label>
          <label className="cal-toggle"><input type="checkbox" checked={showClosed} onChange={(e) => set('xong', e.target.checked ? '1' : '')} /> Việc đã xong / huỷ</label>
          {filtersOn && <button className="btn btn-ghost" onClick={() => setMany({ nguoi: '', loai: '', kh: '' })}>Xoá lọc</button>}
    </>
  )
  const filterCount = [who !== 'me', kind, customer, !showVeh, showClosed].filter(Boolean).length
  return (
    <section className="cal">
      <PageHeader title="Lịch" subtitle="Nhắc việc theo Deadline và giờ xe"
        actions={org.canEdit && <button className="btn btn-primary only-desktop" onClick={() => setCreating(true)}><Icon name="plus" /> Nhắc việc mới</button>} />

      <div className="card flush">
        <div className="toolbar cal-nav">
          <Segmented options={VIEWS} value={view} onChange={(v) => set('xem', v === 'month' ? '' : VIEW_PARAM[v])} />
          <div className="cal-move">
            <button className="btn btn-icon-only" aria-label="Trước" onClick={() => set('ngay', shiftDate(view, date, -1))}><Icon name="back" /></button>
            <button className="btn" onClick={() => set('ngay', '')} disabled={date === today}>Hôm nay</button>
            <button className="btn btn-icon-only" aria-label="Sau" onClick={() => set('ngay', shiftDate(view, date, 1))}><Icon name="chevron" /></button>
          </div>
          <h2 className="cal-title" data-testid="cal-title">{viewTitle(view, date)}</h2>
          <span className="muted cal-count" data-testid="cal-count">{remCount} nhắc việc{showVeh ? ` · ${vehCount} giờ xe` : ''}</span>
        </div>
        {wide ? <div className="toolbar r-filters">{filters}</div>
          : <div className="r-loc"><button type="button" className="btn" onClick={() => setSheet(true)} data-testid="m-filter"><Icon name="filter" size={16} /> Lọc{filterCount > 0 && ` (${filterCount})`}</button></div>}
        {!wide && sheet && <Dialog title="Lọc" onClose={() => setSheet(false)} footer={<button type="button" className="btn btn-primary" onClick={() => setSheet(false)}>Xong</button>}>
          <div className="m-sheet">{filters}</div></Dialog>}

        {error && <div style={{ padding: 16 }}><ErrorBox>{error}</ErrorBox></div>}
        {!rems && !error && <div style={{ padding: 16 }}><Loading /></div>}
        {rems && view === 'month' && (
          <MonthView days={days} date={date} today={today} byDay={byDay} onPick={(d) => set('ngay', d)} onDay={goDay} onOpen={openEvent} />
        )}
        {rems && view === 'week' && <WeekView days={days} today={today} byDay={byDay} onDay={goDay} onOpen={openEvent} />}
        {rems && view === 'day' && <DayList day={date} events={byDay.get(date) ?? []} onOpen={openEvent} />}
      </div>

      {org.canEdit && <button className="fab only-mobile" onClick={() => setCreating(true)} aria-label="Nhắc việc mới"><Icon name="plus" size={26} /></button>}
      {creating && <ReminderForm preset={{ due_at: combineVn(date, '09:00') }} onClose={() => setCreating(false)}
        onSaved={() => { setCreating(false); toast('Đã tạo nhắc việc.'); reloadAll(); void refresh() }} />}
      {openId && <ReminderDetail id={openId} onClose={() => set('r', '')} onChanged={reloadAll} />}
    </section>
  )
}

type Open = (e: CalEvent) => void

function evClass(e: CalEvent) {
  if (e.type === 'vehicle') return `cal-ev veh v-${e.kind}`
  const r = e.reminder
  return `cal-ev ck-${r.kind} ${e.overdue ? 'overdue' : ''} ${r.status !== 'open' ? 'closed' : ''}`
}
const evTitle = (e: CalEvent) => e.type === 'vehicle' ? e.title : e.reminder.title
const evTime = (e: CalEvent) => e.at ? fmtTime(e.at) : ''

/** One-line chip for grid cells (laptop month / week) */
function Chip({ e, onOpen }: { e: CalEvent; onOpen: Open }) {
  return (
    <button type="button" className={`${evClass(e)} chip-1`} onClick={(x) => { x.stopPropagation(); onOpen(e) }}
      title={`${evTime(e)} ${evTitle(e)}`} data-testid={e.type === 'reminder' ? 'cal-rem' : 'cal-veh'}>
      {e.type === 'vehicle' && <Icon name="truck" size={12} />}
      <span className="ev-time">{evTime(e)}</span> <span className="ev-title">{evTitle(e)}</span>
    </button>
  )
}

/** Full row for lists (day view, phone week / month) */
function Row({ e, onOpen }: { e: CalEvent; onOpen: Open }) {
  const sub = e.type === 'vehicle' ? e.sub : [linkText(e.reminder), customerText(e.reminder)].filter(Boolean).join(' · ')
  return (
    <li>
      <button type="button" className={`${evClass(e)} ev-row`} onClick={() => onOpen(e)} data-testid={e.type === 'reminder' ? 'cal-rem' : 'cal-veh'}>
        <span className="ev-time mono">{evTime(e)}</span>
        <span className="ev-main">
          <span className="ev-top">
            {e.type === 'reminder'
              ? <span className="kind-tag">{KIND_SHORT[e.reminder.kind]}</span>
              : <span className="kind-tag veh-tag"><Icon name="truck" size={11} /> Giờ xe</span>}
            {e.type === 'reminder' && e.overdue && <span className="rb rb-overdue">Quá hạn</span>}
            {e.type === 'reminder' && e.reminder.status !== 'open' && <span className="rb">{e.reminder.status === 'done' ? 'Đã xong' : 'Đã huỷ'}</span>}
          </span>
          <span className="ev-title">{evTitle(e)}</span>
          {sub && <span className="ev-sub">{sub}</span>}
        </span>
        <Icon name="chevron" size={16} />
      </button>
    </li>
  )
}

function DayList({ day, events, onOpen, heading }: { day: string; events: CalEvent[]; onOpen: Open; heading?: boolean }) {
  return (
    <div className="cal-day" data-testid="cal-day">
      {heading !== false && <div className="cal-day-head">{dayLabel(day)}</div>}
      {events.length === 0 ? <p className="muted cal-empty">Không có việc trong ngày này.</p>
        : <ul className="cal-list">{events.map((e) => <Row key={e.key} e={e} onOpen={onOpen} />)}</ul>}
    </div>
  )
}

function MonthView({ days, date, today, byDay, onPick, onDay, onOpen }: {
  days: string[]; date: string; today: string; byDay: Map<string, CalEvent[]>; onPick: (d: string) => void; onDay: (d: string) => void; onOpen: Open
}) {
  const month = date.slice(0, 7)
  return (
    <>
      <div className="cal-month" data-testid="cal-month">
        {WEEKDAY_SHORT.map((w) => <div key={w} className="cal-wd">{w}</div>)}
        {days.map((d) => {
          const ev = byDay.get(d) ?? []
          const cls = `cal-cell ${d.slice(0, 7) !== month ? 'out' : ''} ${d === today ? 'today' : ''} ${d === date ? 'sel' : ''}`
          const hasOver = ev.some((e) => e.type === 'reminder' && e.overdue)
          return (
            <div key={d} className={cls} data-day={d} onClick={() => onPick(d)}>
              <button type="button" className="cal-dnum" onClick={(x) => { x.stopPropagation(); if (window.innerWidth <= 760) onPick(d); else onDay(d) }}
                aria-label={`${dayLabel(d)}: ${ev.length} việc`}>{+d.slice(8, 10)}</button>
              <div className="only-desktop cal-chips">
                {ev.slice(0, MAX_IN_CELL).map((e) => <Chip key={e.key} e={e} onOpen={onOpen} />)}
                {ev.length > MAX_IN_CELL && (
                  <button type="button" className="cal-more" onClick={(x) => { x.stopPropagation(); onDay(d) }}>+{ev.length - MAX_IN_CELL}</button>
                )}
              </div>
              {ev.length > 0 && (
                <span className="only-mobile cal-dots" aria-hidden="true">
                  {ev.slice(0, 3).map((e) => <i key={e.key} className={evClass(e)} />)}
                  {hasOver && <b className="dot-over" />}
                </span>
              )}
            </div>
          )
        })}
      </div>
      <div className="only-mobile">
        <DayList day={date} events={byDay.get(date) ?? []} onOpen={onOpen} />
      </div>
    </>
  )
}

function WeekView({ days, today, byDay, onDay, onOpen }: {
  days: string[]; today: string; byDay: Map<string, CalEvent[]>; onDay: (d: string) => void; onOpen: Open
}) {
  const any = days.some((d) => (byDay.get(d) ?? []).length)
  return (
    <>
      <div className="cal-week only-desktop" data-testid="cal-week">
        {days.map((d, i) => (
          <div key={d} className={`cal-wcol ${d === today ? 'today' : ''}`}>
            <button type="button" className="cal-whead" onClick={() => onDay(d)}>{WEEKDAY_SHORT[i]} {d.slice(8, 10)}/{d.slice(5, 7)}</button>
            {(byDay.get(d) ?? []).map((e) => <Chip key={e.key} e={e} onOpen={onOpen} />)}
          </div>
        ))}
      </div>
      <div className="only-mobile">
        {!any && <p className="muted cal-empty">Không có việc trong tuần này.</p>}
        {days.filter((d) => (byDay.get(d) ?? []).length).map((d) => <DayList key={d} day={d} events={byDay.get(d)!} onOpen={onOpen} />)}
      </div>
    </>
  )
}
