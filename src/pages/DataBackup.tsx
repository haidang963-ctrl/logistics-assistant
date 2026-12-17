import { useCallback, useEffect, useState, type FormEvent } from 'react'
import Icon from '../components/Icon'
import { useOrg } from '../lib/auth'
import { loadMaster, MASTER_LABEL, saveMaster, type MasterItem, type MasterKind } from '../lib/master'
import { errorText } from '../lib/supabase'

const KINDS: MasterKind[] = ['customer', 'supplier', 'location', 'vehicle_type']
type Tab = MasterKind | 'backup'

export default function DataBackup() {
  const [tab, setTab] = useState<Tab>('customer')
  return (
    <section>
      <div className="page-head"><h1>Dữ liệu & Sao lưu</h1></div>
      <div className="tabs">
        {KINDS.map((k) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{MASTER_LABEL[k]}</button>
        ))}
        <button className={tab === 'backup' ? 'active' : ''} onClick={() => setTab('backup')}>Sao lưu / Khôi phục</button>
      </div>
      {tab === 'backup' ? <BackupInfo /> : <MasterList key={tab} kind={tab} />}
    </section>
  )
}

function BackupInfo() {
  return (
    <div className="panel">
      <p>Các chức năng sau sẽ có ở các phase tiếp theo:</p>
      <ul>
        <li><strong>Phase 2:</strong> Xuất sao lưu đầy đủ (Excel), xuất dữ liệu chọn lọc, lịch sử xuất file.</li>
        <li><strong>Phase 3:</strong> Nhập file sao lưu, kiểm tra, xem trước, khôi phục toàn bộ hoặc gộp, có tự sao lưu trước khi khôi phục.</li>
      </ul>
      <p className="muted small">Mọi thay đổi booking hiện đã được ghi lịch sử trong cơ sở dữ liệu.</p>
    </div>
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
    <div>
      <div className="filters panel">
        <input type="search" placeholder={`Tìm ${MASTER_LABEL[kind].toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="inline"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> <span>Hiện mục đã ngưng dùng</span></label>
        {org.canEdit && <button className="primary" onClick={() => setEditing({ active: true })}><Icon name="plus" /> Thêm</button>}
      </div>
      {error && <p className="error">{error}</p>}
      {!items && !error && <p className="muted">Đang tải…</p>}
      {items && shown.length === 0 && <p className="panel muted">Chưa có dữ liệu.</p>}
      {shown.length > 0 && (
        <ul className="rows panel">
          {shown.map((i) => (
            <li key={i.id}>
              <button className="row-link plain" onClick={() => org.canEdit && setEditing(i)} disabled={!org.canEdit}>
                <div className="row-main">
                  <strong>{i.name}</strong>{!i.active && <span className="muted small"> (ngưng dùng)</span>}
                  <div className="muted small">{[i.phone, i.email, i.address, i.notes].filter(Boolean).join(' · ')}</div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <MasterEdit kind={kind} item={editing} party={party} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load() }} />
      )}
    </div>
  )
}

function MasterEdit({ kind, item, party, onClose, onSaved }: {
  kind: MasterKind; item: Partial<MasterItem>; party: boolean; onClose: () => void; onSaved: () => void
}) {
  const org = useOrg()
  const [f, setF] = useState<Partial<MasterItem>>(item)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof MasterItem) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy || !f.name?.trim()) return
    setBusy(true)
    setError('')
    try {
      await saveMaster(org.orgId, kind, f)
      onSaved()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <form className="modal panel" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h2>{item.id ? 'Sửa' : 'Thêm'} {MASTER_LABEL[kind].toLowerCase()}</h2>
        <fieldset disabled={busy}>
          <div className="grid">
            <label className="span-all"><span>Tên <span className="req">*</span></span>
              <input value={f.name ?? ''} onChange={set('name')} required autoFocus /></label>
            {party && <>
              <label><span>Điện thoại</span><input type="tel" value={f.phone ?? ''} onChange={set('phone')} /></label>
              <label><span>Email</span><input type="email" value={f.email ?? ''} onChange={set('email')} /></label>
              <label><span>Mã số thuế</span><input value={f.tax_code ?? ''} onChange={set('tax_code')} /></label>
            </>}
            {(party || kind === 'location') && (
              <label className="span-all"><span>Địa chỉ</span><input value={f.address ?? ''} onChange={set('address')} /></label>
            )}
            <label className="span-all"><span>Ghi chú</span><input value={f.notes ?? ''} onChange={set('notes')} /></label>
            {item.id && (
              <label className="inline span-all">
                <input type="checkbox" checked={f.active ?? true} onChange={(e) => setF((x) => ({ ...x, active: e.target.checked }))} />
                <span>Đang sử dụng (bỏ chọn để ẩn khỏi gợi ý, dữ liệu cũ vẫn giữ nguyên)</span>
              </label>
            )}
          </div>
        </fieldset>
        {item.id && <p className="muted small">Đổi tên ở đây không thay đổi tên đã ghi trên các booking cũ.</p>}
        {error && <p className="error">{error}</p>}
        <div className="btn-row end">
          <button type="button" onClick={onClose} disabled={busy}>Huỷ</button>
          <button className="primary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
        </div>
      </form>
    </div>
  )
}
