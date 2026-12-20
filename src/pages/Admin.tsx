// Phase 5A + 5C: Thành viên (vai trò, tạm khoá, thêm người) và Nhật ký hoạt động. Owner / admin only.
// Every rule is checked again by the database (add_member / set_member_role / set_member_disabled).
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import { DateInput } from '../components/DateTimeInputs'
import { useToast } from '../components/toast'
import { Card, ConfirmDialog, ErrorBox, Loading, PageHeader } from '../components/ui'
import { useAuth, useOrg } from '../lib/auth'
import { ROLE_LABEL } from '../lib/labels'
import { errorText, supabase } from '../lib/supabase'
import { addDays, fmtDate, fmtDateTime, vnDayStart, vnToday } from '../lib/time'
import { labelOf } from '../lib/backup'

type Role = 'owner' | 'admin' | 'staff' | 'viewer'
interface MemberRow { user_id: string; role: Role; disabled?: boolean; created_at: string; name: string; email: string }

const rpc = (fn: string, args: object) => supabase.rpc(fn as never, args as never)

async function loadMemberRows(orgId: string): Promise<MemberRow[]> {
  const { data, error } = await supabase.from('organization_members').select('*, profiles(full_name, email)').eq('org_id', orgId)
  if (error) throw error
  return (data ?? []).map((m) => {
    const x = m as unknown as MemberRow & { profiles: { full_name: string | null; email: string | null } | null }
    return { user_id: x.user_id, role: x.role, disabled: !!x.disabled, created_at: x.created_at, name: x.profiles?.full_name || x.profiles?.email || '—', email: x.profiles?.email ?? '' }
  }).sort((a, b) => ['owner', 'admin', 'staff', 'viewer'].indexOf(a.role) - ['owner', 'admin', 'staff', 'viewer'].indexOf(b.role) || a.name.localeCompare(b.name, 'vi'))
}

export default function Admin() {
  const org = useOrg()
  const [tab, setTab] = useState<'members' | 'log'>('members')
  if (!org.isAdmin) return <section><PageHeader title="Quản trị" /><Card><p className="muted" style={{ margin: 0 }}>Chỉ chủ tổ chức và quản trị viên.</p></Card></section>
  return (
    <section>
      <PageHeader title="Quản trị" subtitle={org.orgName} />
      <div className="tabs">
        <button className={tab === 'members' ? 'active' : ''} onClick={() => setTab('members')}>Thành viên</button>
        <button className={tab === 'log' ? 'active' : ''} onClick={() => setTab('log')}>Nhật ký hoạt động</button>
      </div>
      {tab === 'members' ? <Members /> : <ActivityLog />}
    </section>
  )
}

function Members() {
  const org = useOrg()
  const me = useAuth().session?.user.id ?? ''
  const toast = useToast()
  const [rows, setRows] = useState<MemberRow[] | null>(null)
  const [error, setError] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('staff')
  const [busy, setBusy] = useState(false)
  const [lock, setLock] = useState<MemberRow | null>(null)
  const load = useCallback(() => { loadMemberRows(org.orgId).then(setRows).catch((e) => setError(errorText(e))) }, [org.orgId])
  useEffect(load, [load])
  const isOwner = org.role === 'owner'
  const canTouch = (m: MemberRow) => m.user_id !== me && m.role !== 'owner' && (isOwner || m.role !== 'admin')
  const roleChoices: Role[] = isOwner ? ['admin', 'staff', 'viewer'] : ['staff', 'viewer']

  async function act(p: PromiseLike<{ error: unknown }>, ok: string) {
    setError('')
    const { error: e } = await p
    if (e) setError(errorText(e)); else { toast(ok); load() }
  }
  async function add(e: FormEvent) {
    e.preventDefault()
    if (!email.trim() || busy) return
    setBusy(true)
    await act(rpc('add_member', { p_org: org.orgId, p_email: email.trim(), p_role: role }), `Đã thêm ${email.trim()}.`)
    setEmail('')
    setBusy(false)
  }
  return (
    <div className="admin-grid">
      <div className="card flush">
        <ErrorBox>{error}</ErrorBox>
        {!rows && !error && <div style={{ padding: 16 }}><Loading /></div>}
        {rows && (
          <ul className="list member-list" data-testid="members">
            {rows.map((m) => (
              <li key={m.user_id} className={`member ${m.disabled ? 'is-locked' : ''}`}>
                <div className="member-main">
                  <span className="li-title">{m.name}{m.user_id === me && <span className="muted"> (bạn)</span>}</span>
                  <span className="muted small">{m.email} · tham gia {fmtDate(m.created_at)}{m.disabled && <b className="danger-text"> · Tạm khoá</b>}</span>
                </div>
                <div className="member-actions">
                  {canTouch(m) ? (
                    <select aria-label={`Vai trò của ${m.name}`} value={m.role}
                      onChange={(e) => act(rpc('set_member_role', { p_org: org.orgId, p_user: m.user_id, p_role: e.target.value }), 'Đã đổi vai trò.')}>
                      {[...new Set([m.role, ...roleChoices])].map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                    </select>
                  ) : <span className="tag">{ROLE_LABEL[m.role]}</span>}
                  {canTouch(m) && (m.disabled
                    ? <button className="btn btn-sm" onClick={() => act(rpc('set_member_disabled', { p_org: org.orgId, p_user: m.user_id, p_disabled: false }), 'Đã mở khoá.')}>Mở khoá</button>
                    : <button className="btn btn-sm btn-danger" onClick={() => setLock(m)}>Tạm khoá</button>)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Card title="Thêm thành viên">
        <ol className="restore-steps">
          <li>Trong Supabase: <b>Authentication → Users → Invite user</b>, nhập email người cần thêm.</li>
          <li>Nhập email đó dưới đây, chọn vai trò, bấm Thêm (không cần chờ người đó mở email).</li>
          <li>Người đó mở email mời, vào app và đặt mật khẩu (app tự hỏi).</li>
        </ol>
        <form className="add-member" onSubmit={add}>
          <input type="email" required placeholder="email@congty.vn" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <select aria-label="Vai trò" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {roleChoices.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
          <button className="btn btn-primary" disabled={busy}><Icon name="plus" /> Thêm</button>
        </form>
        <p className="muted small">Quản trị: như chủ, trừ khôi phục dữ liệu, cấp quyền xem giá mua và cấp vai trò Quản trị. Nhân viên: tạo / sửa booking, điều xe, báo giá. Chỉ xem: không sửa gì.</p>
      </Card>
      {lock && (
        <ConfirmDialog title={`Tạm khoá ${lock.name}?`} confirmLabel="Tạm khoá" danger onCancel={() => setLock(null)}
          onConfirm={() => { const m = lock; setLock(null); void act(rpc('set_member_disabled', { p_org: org.orgId, p_user: m.user_id, p_disabled: true }), 'Đã tạm khoá.') }}>
          Người này mất quyền vào dữ liệu của tổ chức ngay. Lịch sử họ đã làm vẫn giữ. Có thể mở khoá lại.
        </ConfirmDialog>
      )}
    </div>
  )
}

const TABLE_LABEL: Record<string, string> = {
  bookings: 'Booking', booking_units: 'Xe - Container', reminders: 'Nhắc việc', customers: 'Khách hàng', suppliers: 'Nhà vận tải',
  locations: 'Địa điểm', vehicle_types: 'Loại xe', drivers: 'Tài xế', unit_trips: 'Lần điều xe', supplier_rates: 'Giá NVT',
  customer_quotes: 'Báo giá', unit_buy_prices: 'Giá mua', customer_rates: 'Giá bán', attachments: 'File đính kèm',
}
const ACTION_LABEL: Record<string, string> = { INSERT: 'Tạo', UPDATE: 'Sửa', DELETE: 'Xoá', RESTORE: 'Khôi phục' }
interface LogRow { id: number; table_name: string; record_id: string; booking_id: string | null; action: string; field: string | null; old_value: string | null; new_value: string | null; changed_by: string | null; changed_at: string }
const PAGE = 100
const short = (v: string | null) => (v === null ? '—' : v.length > 60 ? `${v.slice(0, 60)}…` : v)

function ActivityLog() {
  const org = useOrg()
  const today = vnToday()
  const [from, setFrom] = useState(addDays(today, -6))
  const [to, setTo] = useState(today)
  const [who, setWho] = useState('')
  const [table, setTable] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [rows, setRows] = useState<LogRow[] | null>(null)
  const [members, setMembers] = useState<MemberRow[]>([])
  const [error, setError] = useState('')
  useEffect(() => { loadMemberRows(org.orgId).then(setMembers).catch(() => {}) }, [org.orgId])
  useEffect(() => {
    let live = true
    if (!from || !to) return
    let q = supabase.from('audit_logs').select('*').eq('org_id', org.orgId)
      .gte('changed_at', vnDayStart(from)).lt('changed_at', vnDayStart(addDays(to, 1)))
    if (who) q = q.eq('changed_by', who)
    if (table) q = q.eq('table_name', table)
    q.order('changed_at', { ascending: false }).order('id', { ascending: false }).limit(limit)
      .then(({ data, error: e }) => { if (!live) return; if (e) setError(errorText(e)); else { setError(''); setRows((data ?? []) as LogRow[]) } })
    return () => { live = false }
  }, [org.orgId, from, to, who, table, limit])
  const name = (id: string | null) => members.find((m) => m.user_id === id)?.name ?? (id ? '—' : 'Hệ thống')
  return (
    <div className="card flush">
      <div className="toolbar rep-filters">
        <label className="rep-date">Từ <DateInput aria-label="Từ ngày" value={from} onChange={setFrom} /></label>
        <label className="rep-date">Đến <DateInput aria-label="Đến ngày" value={to} onChange={setTo} /></label>
        <select aria-label="Người" value={who} onChange={(e) => { setWho(e.target.value); setLimit(PAGE) }}>
          <option value="">Mọi người</option>
          {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
        </select>
        <select aria-label="Loại dữ liệu" value={table} onChange={(e) => { setTable(e.target.value); setLimit(PAGE) }}>
          <option value="">Mọi loại</option>
          {Object.entries(TABLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <ErrorBox>{error}</ErrorBox>
      {!rows && !error && <div style={{ padding: 16 }}><Loading /></div>}
      {rows && rows.length === 0 && <p className="muted" style={{ padding: 16 }}>Không có thay đổi nào trong khoảng này.</p>}
      {rows && rows.length > 0 && (
        <div className="table-scroll">
          <table className="table compact" data-testid="activity-log">
            <thead><tr><th>Lúc</th><th>Người</th><th>Dữ liệu</th><th>Thao tác</th><th>Cột</th><th>Cũ → mới</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="mono tight">{fmtDateTime(r.changed_at)}</td>
                  <td>{name(r.changed_by)}</td>
                  <td>{r.booking_id ? <Link to={`/bookings/${r.booking_id}`}>{TABLE_LABEL[r.table_name] ?? r.table_name}</Link> : TABLE_LABEL[r.table_name] ?? r.table_name}</td>
                  <td>{ACTION_LABEL[r.action] ?? r.action}</td>
                  <td>{r.field ? labelOf(r.field) : ''}</td>
                  <td className="log-change">{r.action === 'UPDATE' ? `${short(r.old_value)} → ${short(r.new_value)}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows && rows.length >= limit && <div className="more-row"><button className="btn" onClick={() => setLimit((n) => n + PAGE)}>Xem thêm {PAGE}</button></div>}
    </div>
  )
}
