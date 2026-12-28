// Nhắc sao lưu (Dang 21/12): chủ / quản trị viên mở app mà lần sao lưu gần nhất quá 7 ngày thì hiện một dòng nhắc,
// bấm "Sao lưu ngay" là tải file Excel toàn bộ dữ liệu (như ở trang Backup). "Để mai" ẩn đến hết hôm nay.
import { useEffect, useState } from 'react'
import { useAuth, useOrg } from '../lib/auth'
import { backupDue, downloadBackup, lastBackupAt } from '../lib/backup'
import { useOnline, useWide } from '../lib/hooks'
import { errorText } from '../lib/supabase'
import { vnToday } from '../lib/time'
import { useToast } from './toast'

const SNOOZE = 'la-backup-snooze'

export default function BackupReminder() {
  const org = useOrg()
  const { session } = useAuth()
  const online = useOnline()
  const wide = useWide()
  const toast = useToast()
  const [days, setDays] = useState<number | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [hidden, setHidden] = useState(() => localStorage.getItem(SNOOZE) === vnToday())

  useEffect(() => {
    if (!org.isAdmin || !online || hidden) return
    let live = true
    const load = () => { lastBackupAt(org.orgId).then((t) => { if (live) setDays(backupDue(t)) }).catch(() => {}) }
    load()
    window.addEventListener('la-backup', load)
    return () => { live = false; window.removeEventListener('la-backup', load) }
  }, [org.isAdmin, org.orgId, online, hidden])

  if (!org.isAdmin || !online || hidden || days === null) return null

  async function run() {
    setBusy('Đang chuẩn bị…')
    setError('')
    try {
      const r = await downloadBackup({ orgId: org.orgId, orgName: org.orgName, userEmail: session?.user.email ?? '', withHistory: false }, setBusy)
      toast(`Đã tải ${r.fileName}. Cất file vào máy tính / Drive.`)
      setDays(null)
    } catch (e) { setError(errorText(e)) } finally { setBusy('') }
  }

  return (
    <div className="backup-remind" role="status" data-testid="backup-remind">
      <span>{days === Infinity ? wide ? 'Chưa sao lưu dữ liệu lần nào.' : 'Chưa sao lưu dữ liệu.' : `Đã ${days} ngày chưa sao lưu${wide ? ' dữ liệu' : ''}.`}
        {error && <span className="warn-text"> {error}</span>}</span>
      <span className="backup-remind-btns">
        <button type="button" className="btn btn-sm btn-primary" disabled={!!busy || !online} onClick={run}>{busy || 'Sao lưu ngay'}</button>
        <button type="button" className="btn btn-sm btn-ghost" disabled={!!busy}
          onClick={() => { localStorage.setItem(SNOOZE, vnToday()); setHidden(true) }}>Để mai</button>
      </span>
    </div>
  )
}
