// Calendar (Dang duyệt 23/12: gộp Nhắc việc, mẫu docs/mock/shipment): việc cần làm bên phải, tick xong ngay.
// Phase 2B-1: reminders placed by Deadline (Vietnam days) + vehicle pickup / delivery times (view only, on/off).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import ReminderDetail, { useCanAct, useComplete } from '../components/ReminderDetail'
import { BellButton } from '../components/NotificationBell'
import ReminderForm from '../components/ReminderForm'
import { useToast } from '../components/toast'
import { Dialog, ErrorBox, Loading, Segmented } from '../components/ui'
import { useAuth, useOrg } from '../lib/auth'
import { useAutoRefresh, useWide } from '../lib/hooks'
import {
  VIEW_PARAM, WEEKDAY_SHORT, dayLabel, groupByDay, loadCalendarReminders, loadVehicleTimes, matchReminder, reminderEvents, shiftDate,
  vehicleEvents, viewDays, viewFromParam, viewTitle, type CalEvent, type CalView, type VehicleTime,
} from '../lib/calendar'
import { loadMaster, type MasterItem } from '../lib/master'
import { useNotifications } from '../lib/notifications'
import { KINDS, KIND_LABEL, KIND_SHORT, NO_DEADLINE, customerText, isOverdue, linkText, loadMembers, loadOpenReminders, tabOf, type Member, type ReminderItem } from '../lib/reminders'
import { errorText } from '../lib/supabase'
import { combineVn, fmtDateTime, fmtTime, splitVn, vnToday } from '../lib/time'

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
  // Điện thoại: 2 phần "Việc cần làm" (mặc định) / "Lịch tháng"
  const part = params.get('phan') === 'lich' || params.has('xem') || params.has('ngay') ? 'lich' : 'viec'

  const days = useMemo(() => viewDays(view, date), [view, date])
  const from = days[0], to = days[days.length - 1]

  const [rems, setRems] = useState<ReminderItem[] | null>(null)
  const [todo, setTodo] = useState<ReminderItem[] | null>(null)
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
    let live = true
    loadOpenReminders(org.orgId).then((x) => { if (live) setTodo(x) }).catch((e) => { if (live) setError(errorText(e)) })
    return () => { live = false }
  }, [org.orgId, tick, reload])
  useEffect(() => {
    loadMembers(org.orgId).then(setMembers).catch(() => {})
    loadMaster(org.orgId, 'customer').then(setCustomers).catch(() => {})
  }, [org.orgId])
  const reloadAll = useCallback(() => setReload((n) => n + 1), [])
  useAutoRefresh(reloadAll) // Dang 25/12: việc / xe mới hiện không cần tải lại trang

  const shownRems = useMemo(() => (rems ?? []).filter((r) => matchReminder(r, { who, me, kind, customer })), [rems, who, me, kind, customer])
  const shownVeh = useMemo(() => showVeh ? veh.filter((v) => !customer || v.customerId === customer) : [], [veh, showVeh, customer])
  const byDay = useMemo(() => groupByDay([...reminderEvents(shownRems), ...vehicleEvents(shownVeh)]), [shownRems, shownVeh])
  const shownTodo = useMemo(() => todo && todo.filter((r) => matchReminder(r, { who, me, kind, customer })), [todo, who, me, kind, customer])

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
  const listQs = new URLSearchParams(Object.entries({ nguoi: who === 'me' ? '' : who, loai: kind, kh: customer }).filter(([, v]) => v)).toString()
  const moves = (
    <div className="cal-move">
      <button className="btn btn-icon-only" aria-label="Trước" onClick={() => set('ngay', shiftDate(view, date, -1))}><Icon name="back" /></button>
      <h2 className="cal-title" data-testid="cal-title">{viewTitle(view, date)}</h2>
      <button className="btn btn-icon-only" aria-label="Sau" onClick={() => set('ngay', shiftDate(view, date, 1))}><Icon name="chevron" /></button>
      {date !== today && <button className="btn" onClick={() => setMany({ ngay: '', phan: 'lich' })}>Hôm nay</button>}
    </div>
  )
  const views = <Segmented options={VIEWS} value={view} onChange={(v) => setMany({ xem: v === 'month' ? '' : VIEW_PARAM[v], phan: 'lich' })} />
  const filterBtn = <button type="button" className="btn" onClick={() => setSheet(true)} data-testid="m-filter"><Icon name="filter" size={16} /> Lọc{filterCount > 0 && ` (${filterCount})`}</button>
  const grid = (
      <div className="card flush cal-grid">
        {error && <div style={{ padding: 16 }}><ErrorBox>{error}</ErrorBox></div>}
        {!rems && !error && <div style={{ padding: 16 }}><Loading /></div>}
        {rems && view === 'month' && (
          <MonthView days={days} date={date} today={today} byDay={byDay} onPick={(d) => set('ngay', d)} onDay={goDay} onOpen={openEvent} />
        )}
        {rems && view === 'week' && <WeekView days={days} today={today} byDay={byDay} onDay={goDay} onOpen={openEvent} />}
        {rems && view === 'day' && <DayList day={date} events={byDay.get(date) ?? []} onOpen={openEvent} />}
      </div>
  )
  const todoCard = <TodoCard items={shownTodo} onOpen={(id) => set('r', id)} onChanged={reloadAll} allTo={`/reminders${listQs ? `?${listQs}` : ''}`} />
  return (
    <section className="cal">
      <div className="cal-bar">
        <h1>Calendar</h1>
        {wide && <>{views}{moves}</>}
        <span className="sp" />
        {wide && <BellButton className="btn cal-bell" text="Thông báo" />}
        {filterBtn}
        {org.canEdit && <button className="btn btn-primary only-desktop" onClick={() => setCreating(true)}><Icon name="plus" /> Thêm nhắc việc</button>}
      </div>
      {sheet && <Dialog title="Lọc" onClose={() => setSheet(false)} footer={<button type="button" className="btn btn-primary" onClick={() => setSheet(false)}>Xong</button>}>
        <div className="m-sheet cal-sheet">{filters}</div></Dialog>}
      {wide ? <div className="cal-2">{grid}{todoCard}</div> : <>
        <div className="cal-parts"><Segmented options={[{ value: 'viec', label: 'Việc cần làm' }, { value: 'lich', label: 'Lịch tháng' }]} value={part}
          onChange={(v) => setMany(v === 'lich' ? { phan: 'lich' } : { phan: '', xem: '', ngay: '' })} /></div>
        {part === 'viec' ? todoCard : <><div className="cal-mbar">{views}{moves}</div>{grid}</>}
      </>}

      {org.canEdit && <button className="fab only-mobile" onClick={() => setCreating(true)} aria-label="Thêm nhắc việc"><Icon name="plus" size={26} /></button>}
      {creating && <ReminderForm preset={{ due_at: combineVn(date, '09:00') }} onClose={() => setCreating(false)}
        onSaved={() => { setCreating(false); toast('Đã tạo nhắc việc.'); reloadAll(); void refresh() }} />}
      {openId && <ReminderDetail id={openId} onClose={() => set('r', '')} onChanged={reloadAll} />}
    </section>
  )
}

const TODO_MAX = 40
/** Việc cần làm: quá hạn, hôm nay, sắp tới; tick là xong ngay (có Hoàn tác) */
function TodoCard({ items, onOpen, onChanged, allTo }: { items: ReminderItem[] | null; onOpen: (id: string) => void; onChanged: () => void; allTo: string }) {
  const complete = useComplete(onChanged)
  const canAct = useCanAct()
  const now = Date.now()
  const today = vnToday()
  const groups: { over: ReminderItem[]; today: ReminderItem[]; next: ReminderItem[] } = { over: [], today: [], next: [] }
  for (const r of items ?? []) { const t = tabOf(r, now); groups[t === 'overdue' ? 'over' : t === 'today' ? 'today' : 'next'].push(r) }
  const byDue = (a: ReminderItem, b: ReminderItem) => (a.due_at ?? '9').localeCompare(b.due_at ?? '9')
  const list = [...groups.over.sort(byDue), ...groups.today.sort(byDue), ...groups.next.sort(byDue)]
  const when = (r: ReminderItem) => {
    if (!r.due_at) return NO_DEADLINE
    if (isOverdue(r, now)) {
      const h = Math.floor((now - Date.parse(r.due_at)) / 3600_000)
      return h >= 24 ? `Quá hạn ${Math.floor(h / 24)} ngày` : h >= 1 ? `Quá hạn ${h} giờ` : 'Vừa quá hạn'
    }
    const d = splitVn(r.due_at)
    return d.date === today ? `Hôm nay ${d.time}` : `${fmtDateTime(r.due_at).slice(0, 5)} ${d.time}`
  }
  return (
    <div className="card todo" data-testid="todo">
      <h2 className="only-desktop">Việc cần làm</h2>
      {!items ? <Loading /> : <>
        <p className="todo-n"><b className={groups.over.length ? 'danger-text' : 'muted'}>Quá hạn {groups.over.length}</b> · <b>Hôm nay {groups.today.length}</b> · <b className="muted">Sắp tới {groups.next.length}</b></p>
        {!list.length && <p className="muted">Không có việc nào.</p>}
        <ul>{list.slice(0, TODO_MAX).map((r) => {
          const sub = r.bookings?.booking_code && !r.title.includes(r.bookings.booking_code) ? r.bookings.booking_code : customerText(r)
          return (
            <li key={r.id} className={isOverdue(r, now) ? 'over' : ''}>
              {canAct(r) ? <button type="button" className="todo-ck" aria-label={`Hoàn thành: ${r.title}`} title="Đánh dấu đã xong" onClick={() => complete(r)}><Icon name="check" size={13} /></button> : <span className="todo-ck off" />}
              <button type="button" className="todo-t" onClick={() => onOpen(r.id)}><b>{r.title}</b><span><i>{when(r)}</i>{sub && ` · ${sub}`}</span></button>
            </li>)
        })}</ul>
        <Link to={allTo} className="todo-all">{list.length > TODO_MAX ? `Xem đủ ${list.length} việc và việc đã xong` : 'Xem danh sách và việc đã xong'}</Link>
        <div className="todo-leg"><span className="veh">Giờ xe</span><span className="rem">Nhắc việc</span><span className="over">Quá hạn</span></div>
      </>}
    </div>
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
      <span className="ev-time">{e.type === 'reminder' && e.overdue ? 'Quá hạn ·' : evTime(e)}</span> <span className="ev-title">{e.type === 'vehicle' ? e.short : e.reminder.title}</span>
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
