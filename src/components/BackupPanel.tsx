// Phase 4A/4B: "Sao lưu / Khôi phục" tab. Backup: owner + admin. Restore: owner only (checked again by the database).
import { useCallback, useEffect, useState } from 'react'
import Icon from './Icon'
import { useToast } from './toast'
import { Card, ConfirmDialog, ErrorBox, Segmented } from './ui'
import { useAuth, useOrg } from '../lib/auth'
import {
  SCOPE_LABEL, downloadBackup, loadExportHistory, readBackupFile, runRestore, type ExportHistoryRow, type ParsedBackup, type RestoreMode,
  type RestoreResult,
} from '../lib/backup'
import { errorText } from '../lib/supabase'
import { fmtDateTime } from '../lib/time'

export default function BackupPanel() {
  const org = useOrg()
  const [histTick, setHistTick] = useState(0)
  const reloadHistory = useCallback(() => setHistTick((n) => n + 1), [])
  if (!org.isAdmin) {
    return <Card title="Sao lưu / Khôi phục"><p className="muted" style={{ margin: 0 }}>Chỉ chủ tổ chức và quản trị viên được sao lưu dữ liệu.</p></Card>
  }
  return (
    <div className="backup-grid">
      <BackupCard onDone={reloadHistory} />
      {org.role === 'owner'
        ? <RestoreCard onDone={reloadHistory} />
        : <Card title="Khôi phục"><p className="muted" style={{ margin: 0 }}>Chỉ chủ tổ chức được khôi phục dữ liệu.</p></Card>}
      <HistoryCard tick={histTick} />
    </div>
  )
}

function BackupCard({ onDone }: { onDone: () => void }) {
  const org = useOrg()
  const email = useAuth().session?.user.email ?? ''
  const toast = useToast()
  const [withHistory, setWithHistory] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  async function go() {
    setError('')
    setBusy('Đang chuẩn bị…')
    try {
      const r = await downloadBackup({ orgId: org.orgId, orgName: org.orgName, userEmail: email, withHistory }, setBusy)
      toast(`Đã tải ${r.fileName} (${r.rows} dòng).`)
      onDone()
    } catch (e) { setError(errorText(e)) } finally { setBusy('') }
  }
  return (
    <Card title="Sao lưu ra Excel">
      <p style={{ marginTop: 0 }}>Một file Excel, mỗi loại dữ liệu một sheet. File <b>nội bộ</b>: không gửi cho khách.</p>
      <label className="check"><input type="checkbox" checked={withHistory} onChange={(e) => setWithHistory(e.target.checked)} /> Kèm lịch sử thay đổi (file nặng hơn)</label>
      <ErrorBox>{error}</ErrorBox>
      <div className="backup-actions">
        <button className="btn btn-primary" onClick={go} disabled={!!busy} data-testid="backup-download"><Icon name="download" /> Tải file sao lưu</button>
        {busy && <span className="muted">{busy}</span>}
      </div>
    </Card>
  )
}

const MODES: { value: RestoreMode; label: string }[] = [{ value: 'merge', label: 'Gộp' }, { value: 'full', label: 'Toàn bộ' }]
const MODE_HELP: Record<RestoreMode, string> = {
  merge: 'Thêm dòng chưa có, cập nhật dòng trong app cũ hơn file. Không tắt / huỷ gì.',
  full: 'Đưa dữ liệu về đúng như file. Không xoá: shipment không có trong file chuyển "Đã huỷ", danh mục / tài xế chuyển "Ngưng dùng", nhắc việc và báo giá chuyển "Đã huỷ".',
}

function RestoreCard({ onDone }: { onDone: () => void }) {
  const org = useOrg()
  const email = useAuth().session?.user.email ?? ''
  const toast = useToast()
  const [file, setFile] = useState<ParsedBackup | null>(null)
  const [mode, setMode] = useState<RestoreMode>('merge')
  const [preview, setPreview] = useState<RestoreResult | null>(null)
  const [otherOrgOk, setOtherOrgOk] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [done, setDone] = useState<RestoreResult | null>(null)

  const otherOrg = !!file && file.orgId !== org.orgId
  const fileErrors = file?.errors ?? []
  const canRestore = !!preview && preview.mode === mode && fileErrors.length === 0 && preview.errors.length === 0 && (!otherOrg || otherOrgOk)

  async function pick(f: File | undefined) {
    setFile(null); setPreview(null); setDone(null); setError(''); setOtherOrgOk(false)
    if (!f) return
    setBusy('Đang đọc file…')
    try { setFile(await readBackupFile(f)) } catch (e) { setError(errorText(e)) } finally { setBusy('') }
  }
  async function check(m = mode) {
    if (!file) return
    setError(''); setPreview(null)
    setBusy('Đang kiểm tra và xem trước…')
    try { setPreview(await runRestore(org.orgId, m, file.data, true)) } catch (e) { setError(errorText(e)) } finally { setBusy('') }
  }
  async function restore() {
    if (!file) return
    setConfirm(false); setError('')
    try {
      setBusy('Đang tự tải 1 file sao lưu dữ liệu hiện tại…')
      await downloadBackup({ orgId: org.orgId, orgName: org.orgName, userEmail: email, withHistory: false, reason: 'Tự sao lưu trước khi khôi phục' }, setBusy)
      setBusy('Đang khôi phục…')
      const r = await runRestore(org.orgId, mode, file.data, false)
      setDone(r); setPreview(null)
      toast('Đã khôi phục xong.')
      onDone()
    } catch (e) { setError(`Khôi phục KHÔNG thực hiện, dữ liệu giữ nguyên. ${errorText(e)}`) } finally { setBusy('') }
  }

  return (
    <Card title="Khôi phục từ file sao lưu">
      <ol className="restore-steps">
        <li>Chọn file sao lưu (.xlsx) đã tải từ app.</li>
        <li>Chọn cách khôi phục, bấm <b>Kiểm tra</b> để xem trước. Chưa đổi gì.</li>
        <li>Bấm <b>Khôi phục</b>: app tự tải 1 file sao lưu hiện tại trước, rồi mới khôi phục (lỗi một dòng là huỷ hết).</li>
      </ol>
      <input type="file" accept=".xlsx" aria-label="File sao lưu" onChange={(e) => pick(e.target.files?.[0])} disabled={!!busy} data-testid="restore-file" />
      {file && (
        <p className="restore-file">File của <b>{file.orgName || '?'}</b>, sao lưu lúc {file.savedAt || '?'} · {file.sheets.map((s) => `${s.label} ${s.rows}`).join(' · ')}</p>
      )}
      {otherOrg && (
        <div className="warn-box">
          File này của tổ chức khác ({file!.orgName}). Dữ liệu sẽ vào tổ chức đang dùng: <b>{org.orgName}</b>.
          <label className="check"><input type="checkbox" checked={otherOrgOk} onChange={(e) => setOtherOrgOk(e.target.checked)} /> Tôi hiểu, khôi phục vào {org.orgName}</label>
        </div>
      )}
      {fileErrors.length > 0 && <ErrorList title={`File có ${fileErrors.length} lỗi, cần sửa trước khi khôi phục`} errors={fileErrors} />}
      {file && (
        <>
          <div className="restore-mode">
            <Segmented options={MODES} value={mode} onChange={(m) => { setMode(m); setPreview(null) }} />
            <button className="btn" onClick={() => check()} disabled={!!busy || fileErrors.length > 0} data-testid="restore-check">Kiểm tra</button>
          </div>
          <p className="muted small">{MODE_HELP[mode]}</p>
        </>
      )}
      {busy && <p className="muted">{busy}</p>}
      <ErrorBox>{error}</ErrorBox>
      {preview && <ResultTable r={preview} title={`Xem trước (${mode === 'merge' ? 'Gộp' : 'Toàn bộ'}): chưa đổi gì`} />}
      {preview && preview.errors.length > 0 && <ErrorList title="Các dòng sẽ lỗi, cần sửa file trước" errors={preview.errors} />}
      {preview && (
        <button className={`btn ${mode === 'full' ? 'btn-danger' : 'btn-primary'}`} disabled={!canRestore || !!busy} onClick={() => setConfirm(true)}
          data-testid="restore-run">Khôi phục ({mode === 'merge' ? 'Gộp' : 'Toàn bộ'})</button>
      )}
      {done && <ResultTable r={done} title="Đã khôi phục" />}
      {confirm && (
        <ConfirmDialog title={mode === 'full' ? 'Khôi phục TOÀN BỘ?' : 'Khôi phục (gộp)?'} confirmLabel="Khôi phục" danger={mode === 'full'}
          onConfirm={restore} onCancel={() => setConfirm(false)}>
          {MODE_HELP[mode]} App sẽ tự tải 1 file sao lưu dữ liệu hiện tại trước.
        </ConfirmDialog>
      )}
    </Card>
  )
}

function ResultTable({ r, title }: { r: RestoreResult; title: string }) {
  return (
    <div className="restore-result" data-testid="restore-result">
      <b>{title}</b>
      <div className="table-scroll">
        <table className="table compact">
          <thead><tr><th>Sheet</th><th>Dòng</th><th>Thêm</th><th>Sửa</th><th>Giữ</th><th>Bỏ qua</th>{r.mode === 'full' && <th>Huỷ / ngưng</th>}</tr></thead>
          <tbody>
            {r.tables.map((t) => (
              <tr key={t.table}><td>{t.label}</td><td>{t.rows}</td><td>{t.insert}</td><td>{t.update}</td><td>{t.keep}</td><td>{t.skip}</td>
                {r.mode === 'full' && <td className={t.off ? 'danger-text' : ''}>{t.off}</td>}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function ErrorList({ title, errors }: { title: string; errors: { sheet: string; row: number | null; message: string }[] }) {
  return (
    <div className="error-list">
      <b>{title}</b>
      <ul>{errors.slice(0, 30).map((e, i) => <li key={i}>{e.sheet}{e.row ? `, dòng ${e.row}` : ''}: {e.message}</li>)}</ul>
      {errors.length > 30 && <p className="muted small">… và {errors.length - 30} lỗi khác.</p>}
    </div>
  )
}

function HistoryCard({ tick }: { tick: number }) {
  const org = useOrg()
  const [rows, setRows] = useState<ExportHistoryRow[] | null>(null)
  useEffect(() => { loadExportHistory(org.orgId).then(setRows).catch(() => setRows([])) }, [org.orgId, tick])
  return (
    <Card title="Lịch sử xuất file / khôi phục">
      {rows && rows.length === 0 && <p className="muted" style={{ margin: 0 }}>Chưa có.</p>}
      {rows && rows.length > 0 && (
        <ul className="hist-list">
          {rows.map((h) => (
            <li key={h.id}><span className="mono">{fmtDateTime(h.created_at)}</span> · {SCOPE_LABEL[h.scope] ?? h.scope}
              {h.record_count !== null ? ` · ${h.record_count} dòng` : ''}<span className="muted"> · {h.file_name}</span></li>
          ))}
        </ul>
      )}
    </Card>
  )
}
