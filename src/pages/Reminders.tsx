import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Icon from '../components/Icon'
import ReminderDetail, { ReminderBadges, useCanAct, useComplete } from '../components/ReminderDetail'
import ReminderForm from '../components/ReminderForm'
import { useToast } from '../components/toast'
import { Dialog, EmptyState, ErrorBox, Loading, PageHeader } from '../components/ui'
import { useAuth, useOrg } from '../lib/auth'
import { useWide } from '../lib/hooks'
import type { ReminderKind, ReminderPriority } from '../lib/database.types'
import { loadMaster, type MasterItem } from '../lib/master'
import { useNotifications } from '../lib/notifications'
import {
  KINDS, KIND_LABEL, KIND_SHORT, PRIORITY_LABEL, TABS, customerText, isOverdue, inNext7Days, linkText, loadClosed, NO_DEADLINE, loadMembers, loadOpenReminders, tabOf,
  type Member, type ReminderItem, type Tab,
} from '../lib/reminders'
import { errorText } from '../lib/supabase'
import { fmtDateTime } from '../lib/time'

const PAGE = 50

export default function Reminders() {
  const org = useOrg()
  const wide = useWide()
  const [sheet, setSheet] = useState(false)
  const me = useAuth().session?.user.id ?? ''
  const toast = useToast()
  const { tick, refresh } = useNotifications()
  const canAct = useCanAct()
  const [params, setParams] = useSearchParams()
  const [items, setItems] = useState<ReminderItem[] | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [customers, setCustomers] = useState<MasterItem[]>([])
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [shown, setShown] = useState(PAGE)
  const [closed, setClosed] = useState<Record<'done' | 'cancelled', { rows: ReminderItem[]; count: number } | null>>({ done: null, cancelled: null })

  // Quick successive changes (tab, then a filter) must not overwrite each other: build on the latest URL we set
  const latest = useRef(params)
  useEffect(() => { latest.current = params }, [params])
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(latest.current)
    if (v) p.set(k, v); else p.delete(k)
    latest.current = p
    setParams(p, { replace: true })
  }
  const who = params.get('nguoi') ?? 'me' // "Của tôi" by default
  const kind = params.get('loai') ?? ''
  const customer = params.get('kh') ?? ''
  const bookingQ = params.get('bk') ?? ''
  const prio = params.get('ut') ?? ''
  const openId = params.get('r')

  const load = useCallback(() => {
    loadOpenReminders(org.orgId).then(setItems).catch((e) => setError(errorText(e)))
  }, [org.orgId])
  // Completed / cancelled: filtered and paged on the server (there can be thousands)
  const [closedTick, setClosedTick] = useState(0)
  const reloadAll = useCallback(() => { load(); setClosedTick((n) => n + 1) }, [load])
  const tabParam = params.get('tab')
  useEffect(() => {
    let live = true
    const f = { who, me, kind, prio, customer, bookingQ }
    Promise.all([
      loadClosed(org.orgId, 'done', f, tabParam === 'done' ? shown : 1),
      loadClosed(org.orgId, 'cancelled', f, tabParam === 'cancelled' ? shown : 1),
    ]).then(([done, cancelled]) => { if (live) setClosed({ done, cancelled }) }).catch((e) => setError(errorText(e)))
    return () => { live = false }
  }, [org.orgId, who, me, kind, prio, customer, bookingQ, tabParam, shown, tick, closedTick])
  useEffect(() => { load() }, [load, tick]) // tick: every in-app check (≤ 60 s) also refreshes the list
  useEffect(() => {
    loadMembers(org.orgId).then(setMembers).catch(() => {})
    loadMaster(org.orgId, 'customer').then(setCustomers).catch(() => {})
  }, [org.orgId])

  const filtered = useMemo(() => (items ?? []).filter((r) => {
    const owner = r.assigned_to ?? r.created_by
    if (who === 'me' && owner !== me) return false
    if (who !== 'me' && who !== 'all' && owner !== who) return false
    if (kind && r.kind !== kind) return false
    if (prio && r.priority !== prio) return false
    if (customer && r.customer_id !== customer) return false
    if (bookingQ && !(r.bookings?.booking_code ?? '').toLowerCase().includes(bookingQ.trim().toLowerCase())) return false
    return true
  }), [items, who, kind, prio, customer, bookingQ, me])

  const now = Date.now()
  const byTab = useMemo(() => {
    const m: Record<Tab, ReminderItem[]> = { today: [], tomorrow: [], upcoming: [], overdue: [], nodeadline: [], done: [], cancelled: [] }
    for (const r of filtered) m[tabOf(r, now)].push(r)
    m.done = closed.done?.rows ?? []
    m.cancelled = closed.cancelled?.rows ?? []
    const byRemind = (a: ReminderItem, b: ReminderItem) => (a.remind_at ?? '').localeCompare(b.remind_at ?? '')
    m.today.sort((a, b) => (a.priority === 'high' ? 0 : 1) - (b.priority === 'high' ? 0 : 1) || byRemind(a, b))
    m.tomorrow.sort(byRemind)
    m.upcoming.sort(byRemind)
    m.overdue.sort((a, b) => (a.due_at ?? '').localeCompare(b.due_at ?? ''))
    m.nodeadline.sort((a, b) => a.created_at.localeCompare(b.created_at))
    return m
  }, [filtered, now, closed])

  // First visit: overdue tab if anything is overdue, otherwise today
  const week = params.get('xem') === '7ngay' // from Tổng quan: "Sắp tới (7 ngày)"
  const tab = (tabParam as Tab | null) ?? (items && byTab.overdue.length ? 'overdue' : 'today')
  const weekList = useMemo(() => filtered.filter((r) => inNext7Days(r, now)).sort((a, b) => (a.remind_at ?? '').localeCompare(b.remind_at ?? '')), [filtered, now])
  const list = week ? weekList : byTab[tab]
  const tabCount = (t: Tab) => t === 'done' || t === 'cancelled' ? closed[t]?.count ?? 0 : byTab[t].length

  const complete = useComplete(reloadAll)
  const closeDetail = () => set('r', '')

  const filtersOn = who !== 'me' || kind || customer || bookingQ || prio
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
          <div className="search">
            <Icon name="search" size={16} />
            <input type="search" placeholder="Mã shipment" aria-label="Shipment" value={bookingQ} onChange={(e) => set('bk', e.target.value)} />
          </div>
          <select aria-label="Ưu tiên" value={prio} onChange={(e) => set('ut', e.target.value)}>
            <option value="">Mọi mức ưu tiên</option>
            {(['high', 'normal', 'low'] as ReminderPriority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select>
          {filtersOn && <button className="btn btn-ghost" onClick={() => setParams(tab ? { tab } : {}, { replace: true })}>Xoá lọc</button>}
    </>
  )
  const filterCount = [who !== 'me', kind, customer, bookingQ, prio].filter(Boolean).length
  return (
    <section>
      <PageHeader title="Nhắc việc" subtitle="Danh sách đầy đủ, kể cả việc đã xong"
        back={<Link to="/calendar" className="btn btn-sm">‹ Calendar</Link>}
        actions={org.canEdit && <button className="btn btn-primary only-desktop" onClick={() => setCreating(true)}><Icon name="plus" /> Thêm nhắc việc</button>} />

      <div className="card flush">
        <div className="r-tabs" role="tablist" aria-label="Lọc nhắc việc">
          {TABS.filter((t) => t.value !== 'nodeadline' || byTab.nodeadline.length > 0 || tab === 'nodeadline').map((t) => (
            <button key={t.value} role="tab" aria-selected={!week && tab === t.value}
              className={`${!week && tab === t.value ? 'active' : ''} ${t.value === 'overdue' && byTab.overdue.length ? 'has-overdue' : ''}`}
              onClick={() => { if (week) set('xem', ''); set('tab', t.value); setShown(PAGE) }}>
              {t.label} <span className="r-tab-count">{tabCount(t.value)}</span>
            </button>
          ))}
        </div>
        {wide ? <div className="toolbar r-filters">{filters}</div>
          : <div className="r-loc"><button type="button" className="btn" onClick={() => setSheet(true)} data-testid="m-filter"><Icon name="filter" size={16} /> Lọc{filterCount > 0 && ` (${filterCount})`}</button></div>}
        {!wide && sheet && <Dialog title="Lọc" onClose={() => setSheet(false)} footer={<button type="button" className="btn btn-primary" onClick={() => setSheet(false)}>Xong</button>}>
          <div className="m-sheet">{filters}</div></Dialog>}

        {week && (
          <div className="week-banner" data-testid="week-banner">
            <span><b>Sắp tới (7 ngày)</b>: {weekList.length} việc có thời điểm nhắc từ ngày mai đến hết ngày thứ 7</span>
            <button className="btn btn-sm btn-ghost" onClick={() => set('xem', '')}>Bỏ, xem theo mục</button>
          </div>
        )}
        {(week || tab !== 'overdue') && byTab.overdue.length > 0 && (
          <button className="overdue-banner" onClick={() => { if (week) set('xem', ''); set('tab', 'overdue') }} data-testid="overdue-banner">
            <Icon name="alert" size={16} /> {byTab.overdue.length} việc quá hạn, bấm để xem
          </button>
        )}

        {error && <div style={{ padding: 16 }}><ErrorBox>{error}</ErrorBox></div>}
        {!items && !error && <div style={{ padding: 16 }}><Loading /></div>}
        {items && list.length === 0 && (
          <EmptyState icon="clock" title={`Không có việc trong mục "${week ? 'Sắp tới (7 ngày)' : TABS.find((t) => t.value === tab)?.label}"`}>
            {filtersOn ? 'Thử bỏ bớt bộ lọc (đang lọc theo người phụ trách, loại, khách hàng…).' : null}
          </EmptyState>
        )}

        {list.length > 0 && (
          <>
            <div className="table-scroll only-desktop">
              <table className="table">
                <thead><tr><th></th><th>Thời điểm nhắc</th><th>Nhắc việc</th><th>Shipment / xe</th><th>Khách hàng</th>
                  <th>Deadline</th><th>Phụ trách</th><th></th></tr></thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.id} className={`clickable ${isOverdue(r) ? 'row-overdue' : ''}`} onClick={() => set('r', r.id)}>
                      <td className="tight" onClick={(e) => e.stopPropagation()}>
                        {r.status === 'open' && canAct(r) && (
                          <button className="r-check" aria-label={`Hoàn thành: ${r.title}`} onClick={() => complete(r)}><Icon name="check" size={14} /></button>
                        )}
                      </td>
                      <td className="tight mono">{r.remind_at ? fmtDateTime(r.remind_at) : <span className="muted">—</span>}</td>
                      <td className="cell-2"><span className="r-title">{r.title}</span>
                        <span className="sub"><span className="kind-tag">{KIND_SHORT[r.kind as ReminderKind]}</span> <ReminderBadges r={r} /></span></td>
                      <td>{linkText(r) || <span className="muted">—</span>}</td>
                      <td>{customerText(r) || <span className="muted">—</span>}</td>
                      <td className={`tight mono ${isOverdue(r) ? 'danger-text' : ''}`}>{r.due_at ? fmtDateTime(r.due_at) : <span className="muted">{NO_DEADLINE}</span>}</td>
                      <td>{members.find((m) => m.id === (r.assigned_to ?? r.created_by))?.name ?? '—'}</td>
                      <td className="tight"><button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); set('r', r.id) }}>Chi tiết</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="list only-mobile r-cards">
              {list.map((r) => (
                <li key={r.id} className={`list-item r-card ${isOverdue(r) ? 'is-overdue' : ''} ${r.status !== 'open' ? 'is-closed' : ''}`}>
                  {r.status === 'open' && canAct(r)
                    ? <button className="r-check" aria-label={`Hoàn thành: ${r.title}`} onClick={() => complete(r)}><Icon name="check" size={16} /></button>
                    : <span className="r-check-space" />}
                  <button className="r-card-body" onClick={() => set('r', r.id)} aria-label={`Mở nhắc việc: ${r.title}`}>
                    <span className="r-card-top"><span className="kind-tag">{KIND_SHORT[r.kind]}</span><ReminderBadges r={r} /></span>
                    <span className="r-title">{r.title}</span>
                    {(linkText(r) || customerText(r)) && <span className="r-line">{[linkText(r), customerText(r)].filter(Boolean).join(' · ')}</span>}
                    {r.due_at ? (
                      <span className="r-line"><Icon name="bell" size={13} /> {fmtDateTime(r.remind_at)}
                        <span className={isOverdue(r) ? 'danger-text' : ''}> · Deadline {fmtDateTime(r.due_at)}</span></span>
                    ) : <span className="r-line muted">{NO_DEADLINE}</span>}
                  </button>
                </li>
              ))}
            </ul>
            {!week && (tab === 'done' || tab === 'cancelled') && (closed[tab]?.count ?? 0) > list.length && (
              <div className="more-row">
                <span className="muted">Đang hiện {list.length} / {closed[tab]?.count} việc</span>
                <button className="btn" onClick={() => setShown((n) => n + PAGE)}>Xem thêm {Math.min(PAGE, (closed[tab]?.count ?? 0) - list.length)}</button>
              </div>
            )}
          </>
        )}
      </div>

      {org.canEdit && (
        <button className="fab only-mobile" onClick={() => setCreating(true)} aria-label="Nhắc việc mới"><Icon name="plus" size={26} /></button>
      )}
      {creating && <ReminderForm onClose={() => setCreating(false)}
        onSaved={() => { setCreating(false); toast('Đã tạo nhắc việc.'); reloadAll(); void refresh() }} />}
      {openId && <ReminderDetail id={openId} onClose={closeDetail} onChanged={reloadAll} />}
    </section>
  )
}
