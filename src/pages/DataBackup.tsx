import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import Icon from '../components/Icon'
import { useToast } from '../components/toast'
import { Dialog, EmptyState, ErrorBox, Field, Loading, PageHeader } from '../components/ui'
import { useOrg } from '../lib/auth'
import { useUsedNames, withUsed } from '../lib/usedNames'
import { isMapUrl, loadMaster, MASTER_LABEL, saveMaster, type MasterItem, type MasterKind } from '../lib/master'
import { errorText } from '../lib/supabase'
import DimsInput from '../components/DimsInput'
import { cbmText, dimDraft, dimsText, dimValues, hasDimColumns } from '../lib/cbm'
import MasterInput from '../components/MasterInput'
import BackupPanel from '../components/BackupPanel'
import { blankDriver, driverDraft, licenseExpired, loadDrivers, saveDriver, type Driver, type DriverDraft } from '../lib/drivers'
import { DateInput } from '../components/DateTimeInputs'
import { fmtDate, vnToday } from '../lib/time'

const KINDS: MasterKind[] = ['customer', 'supplier', 'location', 'vehicle_type']
type Tab = MasterKind | 'driver'

/** Trang Backup (Dang 28/12: tách khỏi Data) */
export function Backup() {
  return <section><PageHeader title="Backup" subtitle="Sao lưu và khôi phục dữ liệu" /><BackupPanel /></section>
}

export default function DataBackup() {
  const { hash } = useLocation()
  const [tab, setTab] = useState<Tab>('customer')
  if (hash === '#sao-luu') return <Navigate to="/backup" replace /> // đường dẫn cũ
  return (
    <section>
      <PageHeader title="Data" subtitle="Danh mục dùng chung" />
      <div className="tabs">
        {KINDS.map((k) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{MASTER_LABEL[k]}</button>
        ))}
        <button className={tab === 'driver' ? 'active' : ''} onClick={() => setTab('driver')}>Tài xế</button>
      </div>
      {tab === 'driver' ? <DriverList /> : <MasterList key={tab} kind={tab} />}
    </section>
  )
}

function MasterList({ kind }: { kind: MasterKind }) {
  const org = useOrg()
  const [items, setItems] = useState<MasterItem[] | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Partial<MasterItem> | null>(null)
  const [q, setQ] = useState('')
  const [showInactive, setShowInactive] = useState(false)

  const load = useCallback(() => {
    loadMaster(org.orgId, kind).then(setItems).catch((e) => setError(errorText(e)))
  }, [org.orgId, kind])
  useEffect(load, [load])

  const shown = (items ?? []).filter((i) => (showInactive || i.active) && i.name.toLowerCase().includes(q.trim().toLowerCase()))
  const party = kind === 'customer' || kind === 'supplier'

  return (
    <div className="card flush">
      <div className="toolbar">
        <div className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder={`Tìm ${MASTER_LABEL[kind].toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className="check"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Hiện mục ngưng dùng</label>
        <span className="count">{items ? `${shown.length} mục` : ''}</span>
        {org.canEdit && <button className="btn btn-primary" onClick={() => setEditing({ active: true })}><Icon name="plus" /> Thêm</button>}
      </div>
      {error && <div style={{ padding: 16 }}><ErrorBox>{error}</ErrorBox></div>}
      {!items && !error && <div style={{ padding: '0 16px' }}><Loading /></div>}
      {items && shown.length === 0 && (
        <EmptyState icon="db" title="Chưa có dữ liệu">Giá trị mới gõ trong shipment có thể được lưu vào đây.</EmptyState>
      )}
      {shown.length > 0 && (
        <ul className="list">
          {shown.map((i) => (
            <li key={i.id} className={i.map_url ? 'li-has-map' : undefined}>
              {i.map_url && <a className="btn btn-sm li-map" href={i.map_url} target="_blank" rel="noopener noreferrer"><Icon name="pin" size={14} /> Bản đồ</a>}
              <button className="list-item" onClick={() => org.canEdit && setEditing(i)} disabled={!org.canEdit}>
                <div className="li-top"><span className="li-title">{i.name}</span>{!i.active && <span className="tag">Ngưng dùng</span>}</div>
                {kind === 'vehicle_type' && 'len_m' in i && <div className="li-line"><span>{cbmText(i) ? `${cbmText(i)} · ${dimsText(i)}` : 'Chưa có kích thước'}</span></div>}
                {[i.company_name, i.contact_name, i.contact_phone, i.phone, i.email, i.address, i.notes].some(Boolean) && (
                  <div className="li-line"><span>{[i.company_name, [i.contact_name, i.contact_phone].filter(Boolean).join(' '), i.phone, i.email, i.address, i.notes].filter(Boolean).join(' · ')}</span></div>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <MasterEdit kind={kind} item={editing} party={party} withDims={kind === 'vehicle_type' && hasDimColumns(items ?? [])} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load() }} />
      )}
    </div>
  )
}

function MasterEdit({ kind, item, party, withDims, onClose, onSaved }: {
  kind: MasterKind; item: Partial<MasterItem>; party: boolean; withDims: boolean; onClose: () => void; onSaved: () => void
}) {
  const org = useOrg()
  const toast = useToast()
  const [f, setF] = useState<Partial<MasterItem>>(item)
  const [dims, setDims] = useState(() => dimDraft(item))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof MasterItem) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  const mapOk = !!f.map_url?.trim() && isMapUrl(f.map_url.trim())
  const mapField = (
  <Field label="Vị trí (link bản đồ)" className="span-all"
    hint={<>Google Maps: chọn điểm → Chia sẻ → Sao chép đường liên kết, rồi dán vào đây.{mapOk && <> <a href={f.map_url!.trim()} target="_blank" rel="noopener noreferrer">Mở bản đồ</a></>}</>}>
    <input type="url" inputMode="url" value={f.map_url ?? ''} onChange={set('map_url')} maxLength={500} placeholder="https://maps.app.goo.gl/…" />
  </Field>
  )

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy || !f.name?.trim()) return
    setBusy(true)
    setError('')
    try {
      await saveMaster(org.orgId, kind, withDims ? { ...f, ...dimValues(dims) } : f)
      toast('Đã lưu lên máy chủ.')
      onSaved()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <Dialog title={`${item.id ? 'Sửa' : 'Thêm'} ${MASTER_LABEL[kind].toLowerCase()}`} onClose={() => !busy && onClose()}
      footer={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>Huỷ</button>
        <button type="submit" form="master-edit" className="btn btn-primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
      </>}>
      <form id="master-edit" onSubmit={save}>
        <fieldset disabled={busy}>
          <div className="form-grid">
            <Field label={party ? 'Tên gọi (dùng trong shipment)' : 'Tên'} required className="span-all"><input value={f.name ?? ''} onChange={set('name')} required autoFocus /></Field>
            {party && <>
              <Field label="Tên công ty" className="span-all"><input value={f.company_name ?? ''} onChange={set('company_name')} maxLength={200} placeholder="Tên đầy đủ trên hoá đơn" /></Field>
              <Field label="Người liên hệ"><input value={f.contact_name ?? ''} onChange={set('contact_name')} maxLength={100} /></Field>
              <Field label="SĐT người liên hệ"><input type="tel" inputMode="tel" value={f.contact_phone ?? ''} onChange={set('contact_phone')} maxLength={30} /></Field>
            </>}
            {party && <>
              <Field label="Điện thoại công ty"><input type="tel" inputMode="tel" value={f.phone ?? ''} onChange={set('phone')} /></Field>
              <Field label="Email"><input type="email" inputMode="email" value={f.email ?? ''} onChange={set('email')} /></Field>
              <Field label="Mã số thuế"><input inputMode="numeric" value={f.tax_code ?? ''} onChange={set('tax_code')} /></Field>
            </>}
            {(party || kind === 'location') && (
              <Field label="Địa chỉ" className="span-all"><input value={f.address ?? ''} onChange={set('address')} /></Field>
            )}
            {kind === 'customer' && mapField}
            {kind === 'location' && <>
              <Field label="Người liên hệ"><input value={f.contact_name ?? ''} onChange={set('contact_name')} maxLength={100} /></Field>
              <Field label="SĐT người liên hệ"><input type="tel" inputMode="tel" value={f.contact_phone ?? ''} onChange={set('contact_phone')} maxLength={30} /></Field>
              {mapField}
            </>}
            {withDims && <DimsInput value={dims} onChange={(v) => { setDims(v); setError('') }} hint="Lòng thùng, tính bằng mét. Giá nhà vận tải của loại xe này tự hiện CBM." />}
            <Field label="Ghi chú" className="span-all"><input value={f.notes ?? ''} onChange={set('notes')} /></Field>
            {item.id && (
              <label className="check span-all">
                <input type="checkbox" checked={f.active ?? true} onChange={(e) => setF((x) => ({ ...x, active: e.target.checked }))} />
                Đang sử dụng (bỏ chọn để ẩn khỏi gợi ý; shipment cũ giữ nguyên)
              </label>
            )}
          </div>
        </fieldset>
        {item.id && <p className="muted small">Đổi tên ở đây không thay đổi tên đã ghi trên các shipment cũ.</p>}
        {error && <ErrorBox>{error}</ErrorBox>}
      </form>
    </Dialog>
  )
}

/** Gói 2D: driver list (name, phone, plate, supplier). Picking a driver in a form fills phone + plate. */
function DriverList() {
  const org = useOrg()
  const [items, setItems] = useState<Driver[] | null>(null)
  const [suppliers, setSuppliers] = useState<MasterItem[]>([])
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<DriverDraft | null>(null)
  const [q, setQ] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  const used = useUsedNames()
  const load = useCallback(() => {
    loadDrivers(org.orgId).then(setItems).catch((e) => setError(errorText(e)))
    loadMaster(org.orgId, 'supplier').then(setSuppliers).catch(() => {})
  }, [org.orgId])
  useEffect(load, [load])
  const t = q.trim().toLowerCase()
  const shown = (items ?? []).filter((d) => (showInactive || d.active)
    && [d.name, d.phone, d.truck_plate, d.supplier_name].some((x) => (x ?? '').toLowerCase().includes(t)))
  const blank: DriverDraft = blankDriver()
  const today = vnToday()
  return (
    <div className="card flush">
      <div className="toolbar">
        <div className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder="Tìm tài xế, SĐT, biển số…" aria-label="Tìm tài xế" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className="check"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Hiện mục ngưng dùng</label>
        <span className="count">{items ? `${shown.length} tài xế` : ''}</span>
        {org.canEdit && <button className="btn btn-primary" onClick={() => setEditing(blank)}><Icon name="plus" /> Thêm tài xế</button>}
      </div>
      {error && <div style={{ padding: 16 }}><ErrorBox>{error}</ErrorBox></div>}
      {!items && !error && <div style={{ padding: '0 16px' }}><Loading /></div>}
      {items && shown.length === 0 && <EmptyState icon="truck" title="Chưa có tài xế">Thêm tài xế để chọn nhanh khi điều xe (tự điền SĐT, biển số).</EmptyState>}
      {shown.length > 0 && (
        <ul className="list" data-testid="driver-list">
          {shown.map((d) => (
            <li key={d.id}>
              <button className="list-item" disabled={!org.canEdit} onClick={() => setEditing(driverDraft(d))}>
                <div className="li-top"><span className="li-title">{d.name}</span>{!d.active && <span className="tag">Ngưng dùng</span>}
                  {licenseExpired(d, today) && <span className="tag danger" data-testid="license-expired">GPLX hết hạn {fmtDate(d.license_expires_on)}</span>}</div>
                <div className="li-line"><span>{[d.phone, d.truck_plate, d.supplier_name, d.notes].filter(Boolean).join(' · ') || '—'}</span></div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && <DriverEdit item={editing} suppliers={withUsed({ customer: [], supplier: suppliers, location: [], vehicle_type: [] }, { supplier: used.supplier }).supplier} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </div>
  )
}

function DriverEdit({ item, suppliers, onClose, onSaved }: { item: DriverDraft; suppliers: MasterItem[]; onClose: () => void; onSaved: () => void }) {
  const org = useOrg()
  const toast = useToast()
  const [f, setF] = useState<DriverDraft>(item)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof DriverDraft) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy || !f.name.trim()) return
    setBusy(true)
    setError('')
    try {
      await saveDriver(org.orgId, f)
      toast('Đã lưu lên máy chủ.')
      onSaved()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }
  return (
    <Dialog title={item.id ? 'Sửa tài xế' : 'Thêm tài xế'} onClose={() => !busy && onClose()}
      footer={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>Huỷ</button>
        <button type="submit" form="driver-edit" className="btn btn-primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
      </>}>
      <form id="driver-edit" onSubmit={save}>
        <fieldset disabled={busy}>
          <div className="form-grid">
            <Field label="Tên tài xế" required className="span-all"><input value={f.name} onChange={set('name')} required autoFocus maxLength={100} /></Field>
            <Field label="Điện thoại"><input type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} maxLength={30} /></Field>
            <Field label="Biển số xe"><input autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={f.truck_plate} onChange={set('truck_plate')} maxLength={20} /></Field>
            <MasterInput label="Nhà vận tải" className="span-all" value={f.supplier_name} list={suppliers}
              onChange={(v) => setF((x) => ({ ...x, supplier_name: v }))} />
            <Field label="Số CCCD"><input inputMode="numeric" value={f.id_number} onChange={set('id_number')} maxLength={20} /></Field>
            <Field label="Ngày cấp CCCD"><DateInput aria-label="Ngày cấp CCCD" value={f.id_issued_on} onChange={(v) => setF((x) => ({ ...x, id_issued_on: v }))} /></Field>
            <Field label="Số GPLX"><input autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={f.license_no} onChange={set('license_no')} maxLength={20} /></Field>
            <Field label="Ngày hết hạn GPLX"><DateInput aria-label="Ngày hết hạn GPLX" value={f.license_expires_on} onChange={(v) => setF((x) => ({ ...x, license_expires_on: v }))} /></Field>
            <Field label="Ghi chú" className="span-all"><input value={f.notes} onChange={set('notes')} /></Field>
            {item.id && (
              <label className="check span-all">
                <input type="checkbox" checked={f.active} onChange={(e) => setF((x) => ({ ...x, active: e.target.checked }))} />
                Đang sử dụng (bỏ chọn để ẩn khỏi gợi ý; shipment cũ giữ nguyên)
              </label>
            )}
          </div>
        </fieldset>
        {error && <ErrorBox>{error}</ErrorBox>}
      </form>
    </Dialog>
  )
}
