import { useSearchParams } from 'react-router-dom'
// Phase 3A: Báo giá – Tra giá + Giá nhà vận tải (+ quyền xem giá mua for the owner). 3B (báo giá khách) comes next.
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import Icon from '../components/Icon'
import MasterInput from '../components/MasterInput'
import { DateInput } from '../components/DateTimeInputs'
import { useToast } from '../components/toast'
import { Card, ConfirmDialog, Dialog, EmptyState, ErrorBox, Field, Loading, PageHeader } from '../components/ui'
import { useOrg } from '../lib/auth'
import CustomerQuotes from './CustomerQuotes'
import { loadAllMaster, type MasterLists } from '../lib/master'
import {
  NOT_MIGRATED, SURCHARGES, STATE_LABEL, blankRate, canSeeBuyPrice, cancelRate, fmtMoney, fmtPct, loadBuyPriceAccess,
  loadRates, lookupRates, moneyDigits, rateDraft, rateState, routeText, saveRate, setBuyPriceAccess,
  type MemberAccess, type RateDraft, type RateState, type SupplierRate,
} from '../lib/rates'
import OptSelect from '../components/OptSelect'
import { downloadSheet, lineMatch, options, ratesSheet, routeOpt, sortRates, typeOpt, type Sort, type SortKey } from '../lib/quoteExcel'
import { errorText } from '../lib/supabase'
import { fmtDate, fmtDateTime, vnToday } from '../lib/time'

type Tab = 'lookup' | 'supplier' | 'customer' | 'access'
const EMPTY_MASTER: MasterLists = { customer: [], supplier: [], location: [], vehicle_type: [] }

export default function Quotations() {
  const org = useOrg()
  // U5: 2 phần: Báo giá từ nhà cung cấp (Tra giá, Giá NVT, Quyền xem giá mua) và Báo giá cho khách (?phan=khach)
  const [params] = useSearchParams()
  const [tab, setTab] = useState<Tab>(params.get('phan') === 'khach' ? 'customer' : 'lookup')
  const [allowed, setAllowed] = useState<boolean | null | undefined>(undefined) // undefined = loading, null = not migrated
  const [rates, setRates] = useState<SupplierRate[] | null>(null)
  const [master, setMaster] = useState<MasterLists>(EMPTY_MASTER)
  const [error, setError] = useState('')
  const isOwner = org.role === 'owner'

  const load = useCallback(() => {
    setError('')
    canSeeBuyPrice(org.orgId).then(async (ok) => {
      setAllowed(ok)
      if (ok) setRates(await loadRates(org.orgId))
    }).catch((e) => setError(errorText(e)))
  }, [org.orgId])
  useEffect(load, [load])
  useEffect(() => { loadAllMaster(org.orgId).then(setMaster).catch(() => undefined) }, [org.orgId])

  return (
    <section>
      <PageHeader title="Quotations" subtitle="Giá mua của nhà vận tải và giá bán cho khách hàng" />
      <div className="qt-parts">
        <button type="button" className={`qt-part ${tab !== 'customer' ? 'active' : ''}`} onClick={() => setTab('lookup')} aria-pressed={tab !== 'customer'}>
          <b>Báo giá từ nhà cung cấp</b><span>Giá nhà vận tải theo tuyến · tra giá</span></button>
        <button type="button" className={`qt-part ${tab === 'customer' ? 'active' : ''}`} onClick={() => setTab('customer')} aria-pressed={tab === 'customer'}>
          <b>Báo giá cho khách</b><span>Tạo, gửi, in báo giá có logo</span></button>
      </div>
      {tab !== 'customer' && (
        <div className="tabs">
          <button className={tab === 'lookup' ? 'active' : ''} onClick={() => setTab('lookup')}>Tra giá</button>
          <button className={tab === 'supplier' ? 'active' : ''} onClick={() => setTab('supplier')}>Giá nhà vận tải</button>
          {isOwner && <button className={tab === 'access' ? 'active' : ''} onClick={() => setTab('access')}>Quyền xem giá mua</button>}
        </div>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}
      {tab === 'customer' ? (
        <CustomerQuotes rates={allowed ? rates : null} master={master} />
      ) : allowed === undefined && !error ? <Loading />
        : allowed === null ? <Card><EmptyState icon="db" title="Chưa sẵn sàng">{NOT_MIGRATED}</EmptyState></Card>
        : tab === 'access' && isOwner ? <AccessPanel />
        : !allowed ? (
          <Card><EmptyState icon="alert" title="Bạn chưa được xem giá mua" >Giá nhà vận tải chỉ chủ tổ chức và người được chủ cho phép mới xem được. Hãy nhờ chủ tổ chức bật quyền cho bạn.</EmptyState></Card>
        ) : !rates ? <Loading />
        : tab === 'lookup' ? <Lookup rates={rates} master={master} />
        : <SupplierRates rates={rates} master={master} onChanged={load} />}
    </section>
  )
}

// ---------------------------------------------------------------- Tra giá
function Lookup({ rates, master }: { rates: SupplierRate[]; master: MasterLists }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [type, setType] = useState('')
  const res = useMemo(() => lookupRates(rates, from, to, type), [rates, from, to, type])
  const ready = from.trim() || to.trim()
  const list = res.exact.length ? res.exact : res.similar
  const best = res.exact[0]
  return (
    <>
      <Card>
        <div className="form-grid cols-3">
          <MasterInput label="Điểm lấy hàng" value={from} onChange={setFrom} list={master.location} />
          <MasterInput label="Điểm giao hàng" value={to} onChange={setTo} list={master.location} />
          <MasterInput label="Loại xe/cont" value={type} onChange={setType} list={master.vehicle_type} />
        </div>
      </Card>
      {ready && best && (
        <div className="kpis" data-testid="lookup-best">
          <div className="kpi" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}><span className="kpi-label">Giá NVT rẻ nhất</span><strong className="kpi-value">{fmtMoney(best.base_price)}</strong>
            <span className="muted small">{best.supplier_name}{best.expiry_date ? ` · đến ${fmtDate(best.expiry_date)}` : ''}{best.vat_included ? ' · đã gồm VAT' : ' · chưa VAT'}</span></div>
          <div className="kpi" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}><span className="kpi-label">Số NVT có giá tuyến này</span><strong className="kpi-value">{res.exact.length}</strong>
            <span className="muted small">còn hiệu lực</span></div>
        </div>
      )}
      <Card flush title={!ready ? 'Chọn tuyến để tra giá' : res.exact.length ? `Giá nhà vận tải còn hiệu lực (${res.exact.length})`
        : res.similar.length ? `Chưa có giá đúng tuyến – tuyến gần giống (${res.similar.length})` : 'Chưa có giá cho tuyến này'}>
        {ready && list.length > 0 && <RateTable rates={list} highlightFirst={res.exact.length > 0} testId="lookup-table" />}
        {ready && !list.length && <div style={{ padding: 16 }} className="muted">Chưa có nhà vận tải nào báo giá tuyến này. Thêm ở tab "Giá nhà vận tải".</div>}
      </Card>
    </>
  )
}

function Surcharges({ r }: { r: SupplierRate }) {
  return <>{SURCHARGES.map((s) => <td key={s.key} className="tight mono" style={{ textAlign: 'right' }}>
    {r[s.key] == null ? <span className="muted">—</span> : s.pct ? fmtPct(r[s.key]) : fmtMoney(r[s.key])}</td>)}</>
}

function stateTag(st: RateState) {
  const cls = st === 'active' ? 'tag ok-tag' : st === 'expiring' ? 'tag warn-tag' : st === 'cancelled' || st === 'expired' ? 'tag danger' : 'tag'
  return <span className={cls} data-testid="rate-state">{STATE_LABEL[st]}</span>
}

function RateTable({ rates, highlightFirst, onOpen, testId, sort, onSort }: {
  rates: SupplierRate[]; highlightFirst?: boolean; onOpen?: (r: SupplierRate) => void; testId?: string; sort?: Sort; onSort?: (k: SortKey) => void
}) {
  const today = vnToday()
  const th = (key: SortKey, label: string) => !onSort ? <th>{label}</th> : (
    <th aria-sort={sort?.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
      <button type="button" className={`th-sort ${sort?.key === key ? 'on' : ''}`} title="Bấm để xếp A→Z, bấm lại Z→A" onClick={() => onSort(key)}>
        {label} <span aria-hidden="true">{sort?.key === key ? (sort.desc ? '▼' : '▲') : '↕'}</span></button></th>)
  return (
    <div className="table-scroll">
      <table className="table" data-testid={testId}>
        <thead><tr>
          {th('supplier', 'Nhà vận tải')}{th('route', 'Tuyến')}{th('type', 'Loại xe')}<th style={{ textAlign: 'right' }}>Đơn giá</th>
          {SURCHARGES.map((s) => <th key={s.key} style={{ textAlign: 'right' }}>{s.label}<span className="sub">{s.unit}</span></th>)}
          <th>Hiệu lực</th><th>Trạng thái</th>
        </tr></thead>
        <tbody>
          {rates.map((r, i) => (
            <tr key={r.id} className={onOpen ? 'clickable' : ''} onClick={() => onOpen?.(r)} style={highlightFirst && i === 0 ? { background: 'var(--success-bg)' } : undefined}>
              <td><strong>{r.supplier_name}</strong>{highlightFirst && i === 0 && <> <span className="tag ok-tag">Rẻ nhất</span></>}</td>
              <td style={{ minWidth: 220 }}>{routeText(r) || '—'}</td>
              <td className="tight">{r.vehicle_type || '—'}</td>
              <td className="tight mono" style={{ textAlign: 'right' }}><strong>{fmtMoney(r.base_price)}</strong>
                <span className="sub">{r.vat_included ? 'đã gồm VAT' : 'chưa VAT'}</span></td>
              <Surcharges r={r} />
              <td className="tight small">{r.effective_date ? fmtDate(r.effective_date) : '…'} – {r.expiry_date ? fmtDate(r.expiry_date) : 'chưa hạn'}</td>
              <td className="tight">{stateTag(rateState(r, today))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------- Giá nhà vận tải
function SupplierRates({ rates, master, onChanged }: { rates: SupplierRate[]; master: MasterLists; onChanged: () => void }) {
  const org = useOrg()
  const [q, setQ] = useState('')
  const [supplier, setSupplier] = useState('')
  const [route, setRoute] = useState('')
  const [type, setType] = useState('')
  const [sort, setSort] = useState<Sort>({ key: 'supplier', desc: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [state, setState] = useState<'usable' | 'all' | RateState>('usable')
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<SupplierRate | null>(null)
  const today = vnToday()
  const current = rates.filter((r) => r.is_current)
  const base = current.filter((r) => {
    const st = rateState(r, today)
    if (state === 'usable' ? !(st === 'active' || st === 'expiring') : state !== 'all' && st !== state) return false
    const t = q.trim().toLowerCase()
    return !t || [r.supplier_name, r.route_from, r.route_to, r.vehicle_type].some((x) => (x ?? '').toLowerCase().includes(t))
  })
  // Mỗi ô chỉ còn các lựa chọn khớp với những ô kia
  const pick = (s: string, rt: string, tp: string) => base.filter((r) => (!s || r.supplier_name === s) && lineMatch(r, { route: rt, type: tp }))
  const nvtOpt = (r: SupplierRate) => ({ key: r.supplier_name, label: r.supplier_name })
  const shown = sortRates(pick(supplier, route, type), sort)
  const all = { nvt: options(current.map(nvtOpt)), route: options(current.map(routeOpt)), type: options(current.map(typeOpt)) }
  const labelOf = (l: { key: string; label: string }[], k: string) => l.find((o) => o.key === k)?.label
  async function excel() {
    setBusy(true); setError('')
    try {
      await downloadSheet(ratesSheet(shown, [`Xuất ngày ${fmtDate(today)}`, `${shown.length} giá`, supplier, labelOf(all.route, route), labelOf(all.type, type), q.trim() && `tìm "${q.trim()}"`].filter(Boolean).join(' · ')))
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  return (
    <div className="card flush">
      <div className="toolbar qt-bar">
        <div className="search"><Icon name="search" size={16} />
          <input type="search" aria-label="Tìm giá" placeholder="Tìm nhà vận tải, tuyến, loại xe…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <span className="count">{shown.length} giá</span>
        <button type="button" className="btn only-desktop" disabled={busy || !shown.length} onClick={excel} title="Các giá đang lọc. File nội bộ có giá mua, không gửi khách"><Icon name="download" size={16} /> {busy ? 'Đang xuất…' : 'Excel'}</button>
        {org.canEdit && <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" /> Thêm giá NVT</button>}
        <div className="qt-filters">
          <OptSelect label="Nhà vận tải" all="Mọi nhà vận tải" value={supplier} onChange={setSupplier} list={options(pick('', route, type).map(nvtOpt))} every={all.nvt} />
          <OptSelect label="Lọc tuyến" all="Mọi tuyến" value={route} onChange={setRoute} list={options(pick(supplier, '', type).map(routeOpt))} every={all.route} />
          <OptSelect label="Lọc loại xe" all="Mọi loại xe" value={type} onChange={setType} list={options(pick(supplier, route, '').map(typeOpt))} every={all.type} />
          <select aria-label="Trạng thái giá" value={state} onChange={(e) => setState(e.target.value as typeof state)}>
            <option value="usable">Còn hiệu lực</option><option value="expiring">Sắp hết hạn (7 ngày)</option>
            <option value="future">Chưa tới ngày</option><option value="expired">Hết hiệu lực</option>
            <option value="cancelled">Đã huỷ</option><option value="all">Tất cả</option>
          </select>
          {(supplier || route || type || q) && <button type="button" className="btn btn-ghost" onClick={() => { setSupplier(''); setRoute(''); setType(''); setQ('') }}>Xoá lọc</button>}
        </div>
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {shown.length === 0 ? current.length ? <EmptyState icon="tag" title="Không có giá khớp bộ lọc">Bỏ bớt bộ lọc hoặc bấm "Xoá lọc".</EmptyState> : <EmptyState icon="tag" title="Chưa có giá">Bấm "Thêm giá NVT" để nhập bảng giá nhà vận tải gửi.</EmptyState>
        : <RateTable rates={shown} onOpen={setOpen} testId="rate-table" sort={sort}
          onSort={(key) => setSort((s) => ({ key, desc: s.key === key && !s.desc }))} />}
      {adding && <RateDialog master={master} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); onChanged() }} />}
      {open && <RateDetail rate={open} history={rates.filter((r) => r.rate_group_id === open.rate_group_id)} master={master}
        onClose={() => setOpen(null)} onChanged={() => { setOpen(null); onChanged() }} />}
    </div>
  )
}

function MoneyInput({ label, value, onChange, pct, required }: { label: string; value: string; onChange: (v: string) => void; pct?: boolean; required?: boolean }) {
  return pct
    ? <input aria-label={label} inputMode="decimal" value={value} required={required} placeholder="%" onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ''))} />
    : <input aria-label={label} inputMode="numeric" value={fmtMoney(value)} required={required} placeholder="—" onChange={(e) => onChange(moneyDigits(e.target.value))} />
}

type Line = Pick<RateDraft, 'route_from' | 'route_to' | 'vehicle_type' | 'base_price' | 'fuel_pct' | 'off_route_charge' | 'inspection_charge' | 'waiting_charge' | 'loading_charge'>
const blankLine = (): Line => {
  const b = blankRate()
  return { route_from: '', route_to: '', vehicle_type: '', base_price: '', fuel_pct: b.fuel_pct, off_route_charge: '', inspection_charge: '', waiting_charge: '', loading_charge: '' }
}

/** New prices (several routes of one supplier at once) or "Cập nhật giá" (one route, creates a new version). */
function RateDialog({ master, current, onClose, onSaved }: { master: MasterLists; current?: SupplierRate; onClose: () => void; onSaved: () => void }) {
  const org = useOrg()
  const toast = useToast()
  const start = current ? { ...rateDraft(current), effective_date: vnToday(), expiry_date: '' } : blankRate()
  const [head, setHead] = useState({ supplier_name: start.supplier_name, vat_included: start.vat_included, effective_date: start.effective_date, expiry_date: start.expiry_date, conditions: start.conditions })
  const [lines, setLines] = useState<Line[]>(current ? [start] : [blankLine()])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const setLine = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...p } : l)))

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const ready = lines.filter((l) => l.base_price)
    if (!head.supplier_name.trim()) return setError('Chưa chọn nhà vận tải.')
    if (!ready.length) return setError('Chưa nhập đơn giá.')
    setBusy(true)
    setError('')
    try {
      for (const l of ready) await saveRate(org.orgId, { ...blankRate(), ...head, ...l }, current)
      toast(current ? 'Đã cập nhật giá (giá cũ vẫn giữ trong lịch sử).' : `Đã lưu ${ready.length} giá.`)
      onSaved()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <Dialog title={current ? `Cập nhật giá · ${current.supplier_name}` : 'Thêm giá nhà vận tải'} onClose={() => !busy && onClose()}
      footer={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>Huỷ</button>
        <button type="submit" form="rate-edit" className="btn btn-primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
      </>}>
      <form id="rate-edit" onSubmit={save}>
        <fieldset disabled={busy}>
          <div className="form-grid">
            <MasterInput label="Nhà vận tải" required className="span-all" value={head.supplier_name} list={master.supplier}
              onChange={(v) => setHead((h) => ({ ...h, supplier_name: v }))} />
            <Field label="Hiệu lực từ ngày"><DateInput aria-label="Hiệu lực từ ngày" value={head.effective_date} onChange={(v) => setHead((h) => ({ ...h, effective_date: v }))} /></Field>
            <Field label="Đến ngày" hint="Để trống = chưa có hạn"><DateInput aria-label="Hiệu lực đến ngày" value={head.expiry_date} onChange={(v) => setHead((h) => ({ ...h, expiry_date: v }))} /></Field>
            <label className="check span-all"><input type="checkbox" checked={head.vat_included} onChange={(e) => setHead((h) => ({ ...h, vat_included: e.target.checked }))} /> Giá đã gồm VAT</label>
          </div>
          {lines.map((l, i) => (
            <div key={i} className="rate-line" data-testid="rate-line">
              <div className="rate-line-head"><strong>{current ? 'Tuyến' : `Tuyến ${i + 1}`}</strong>
                {!current && lines.length > 1 && <button type="button" className="btn-icon danger" aria-label={`Bỏ tuyến ${i + 1}`} onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))}><Icon name="trash" size={16} /></button>}</div>
              <div className="form-grid cols-3">
                <MasterInput label="Điểm lấy hàng" value={l.route_from} list={master.location} onChange={(v) => setLine(i, { route_from: v })} />
                <MasterInput label="Điểm giao hàng" value={l.route_to} list={master.location} onChange={(v) => setLine(i, { route_to: v })} />
                <MasterInput label="Loại xe/cont" value={l.vehicle_type} list={master.vehicle_type} onChange={(v) => setLine(i, { vehicle_type: v })} />
                <Field label="Đơn giá (VND)" required><MoneyInput label="Đơn giá" required={i === 0} value={l.base_price} onChange={(v) => setLine(i, { base_price: v })} /></Field>
                {SURCHARGES.map((s) => (
                  <Field key={s.key} label={`${s.label} (${s.pct ? '%' : 'VND'} ${s.pct ? '' : s.unit})`.replace(' )', ')')}>
                    <MoneyInput label={s.label} pct={s.pct} value={l[s.key]} onChange={(v) => setLine(i, { [s.key]: v })} />
                  </Field>
                ))}
              </div>
            </div>
          ))}
          {!current && <button type="button" className="btn btn-dashed btn-block" onClick={() => setLines((ls) => [...ls, { ...blankLine(), route_from: ls[ls.length - 1]?.route_from ?? '' }])}>
            <Icon name="plus" /> Thêm tuyến</button>}
          <Field label="Điều kiện / ghi chú" className="span-all"><input value={head.conditions} onChange={(e) => setHead((h) => ({ ...h, conditions: e.target.value }))} placeholder="VD: PT xăng dầu khi giá dầu DO tăng trên 10%" /></Field>
          {current && <p className="muted small">Lưu sẽ tạo giá mới từ ngày bắt đầu; giá cũ ({fmtMoney(current.base_price)}) tự hết hiệu lực từ hôm trước và vẫn giữ trong lịch sử.</p>}
        </fieldset>
        {error && <ErrorBox>{error}</ErrorBox>}
      </form>
    </Dialog>
  )
}

function RateDetail({ rate, history, master, onClose, onChanged }: { rate: SupplierRate; history: SupplierRate[]; master: MasterLists; onClose: () => void; onChanged: () => void }) {
  const org = useOrg()
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  if (editing) return <RateDialog master={master} current={rate} onClose={() => setEditing(false)} onSaved={onChanged} />
  if (cancelling) return (
    <ConfirmDialog title="Huỷ giá này?" confirmLabel="Huỷ giá" cancelLabel="Không" danger onCancel={() => setCancelling(false)}
      onConfirm={() => cancelRate(rate, reason).then(() => { toast('Đã huỷ giá (vẫn giữ trong lịch sử).'); onChanged() }).catch((e) => { setError(errorText(e)); setCancelling(false) })}>
      <p>Giá {fmtMoney(rate.base_price)} của {rate.supplier_name} ({routeText(rate)}) sẽ không còn hiện ở Tra giá. Lịch sử vẫn giữ.</p>
      <Field label="Lý do"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="VD: NVT ngưng chạy tuyến" /></Field>
    </ConfirmDialog>
  )
  const st = rateState(rate)
  return (
    <Dialog title={`${rate.supplier_name} · ${routeText(rate) || 'chưa ghi tuyến'}`} onClose={onClose}
      footer={<>
        <button type="button" className="btn" onClick={onClose}>Đóng</button>
        {org.canEdit && !rate.cancelled && <button type="button" className="btn btn-danger" onClick={() => setCancelling(true)}>Huỷ giá</button>}
        {org.canEdit && <button type="button" className="btn btn-primary" onClick={() => setEditing(true)}>Cập nhật giá</button>}
      </>}>
      <p style={{ marginTop: 0 }}>{rate.vehicle_type || 'Mọi loại xe'} · {stateTag(st)}{rate.cancel_reason ? <span className="muted small"> · Lý do huỷ: {rate.cancel_reason}</span> : null}</p>
      {rate.conditions && <p className="small">Điều kiện: {rate.conditions}</p>}
      <h3 className="small" style={{ margin: '12px 0 6px' }}>Lịch sử giá ({history.length})</h3>
      <div className="table-scroll"><table className="table" data-testid="rate-history">
        <thead><tr><th>Lần</th><th style={{ textAlign: 'right' }}>Đơn giá</th>{SURCHARGES.map((s) => <th key={s.key} style={{ textAlign: 'right' }}>{s.label}</th>)}<th>Hiệu lực</th><th>Nhập lúc</th></tr></thead>
        <tbody>{history.map((h) => (
          <tr key={h.id}><td className="tight">{h.version_no}{h.is_current ? ' (hiện tại)' : ''}</td>
            <td className="tight mono" style={{ textAlign: 'right' }}>{fmtMoney(h.base_price)}</td><Surcharges r={h} />
            <td className="tight small">{h.effective_date ? fmtDate(h.effective_date) : '…'} – {h.expiry_date ? fmtDate(h.expiry_date) : 'chưa hạn'}</td>
            <td className="tight small">{fmtDateTime(h.created_at)}</td></tr>
        ))}</tbody>
      </table></div>
      {error && <ErrorBox>{error}</ErrorBox>}
    </Dialog>
  )
}

// ---------------------------------------------------------------- Quyền xem giá mua (owner)
function AccessPanel() {
  const org = useOrg()
  const toast = useToast()
  const [list, setList] = useState<MemberAccess[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => { loadBuyPriceAccess(org.orgId).then(setList).catch((e) => setError(errorText(e))) }, [org.orgId])
  useEffect(load, [load])
  function toggle(m: MemberAccess, allow: boolean) {
    setError('')
    setList((l) => l?.map((x) => (x.user_id === m.user_id ? { ...x, allowed: allow } : x)) ?? l) // show the tick at once
    setBuyPriceAccess(org.orgId, m.user_id, allow)
      .then(() => toast(allow ? `Đã cho ${m.name} xem giá mua.` : `Đã tắt quyền xem giá mua của ${m.name}.`))
      .catch((err) => setError(errorText(err)))
      .finally(load)
  }
  const ROLE: Record<string, string> = { owner: 'Chủ tổ chức', admin: 'Quản trị', staff: 'Nhân viên', viewer: 'Chỉ xem' }
  return (
    <Card title="Ai được xem và nhập giá mua (giá nhà vận tải, lãi)">
      <p className="muted small" style={{ marginTop: 0 }}>Chỉ chủ tổ chức và người được bật ở đây mới thấy giá mua. Người khác không đọc được dữ liệu này (chặn ở cơ sở dữ liệu).</p>
      {error && <ErrorBox>{error}</ErrorBox>}
      {!list ? <Loading /> : (
        <ul className="list" data-testid="access-list">{list.map((m) => (
          <li key={m.user_id} className="list-item" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span><strong>{m.name}</strong> <span className="muted small">· {ROLE[m.role] ?? m.role}</span></span>
            <label className="check"><input type="checkbox" aria-label={`Cho ${m.name} xem giá mua`} checked={m.allowed} disabled={m.role === 'owner'}
              onChange={(e) => toggle(m, e.target.checked)} /> Được xem giá mua</label>
          </li>
        ))}</ul>
      )}
    </Card>
  )
}
