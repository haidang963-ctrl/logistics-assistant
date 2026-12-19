// Set / change the password: after opening an invitation or "quên mật khẩu" email, or from the menu.
import { useEffect, useState, type FormEvent } from 'react'
import { Dialog, ErrorBox, Field } from './ui'
import { useToast } from './toast'
import { AUTH_LINK_TYPE, errorText, supabase } from '../lib/supabase'

export default function PasswordDialog({ title = 'Đổi mật khẩu', onClose }: { title?: string; onClose: () => void }) {
  const toast = useToast()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (pw.length < 8) return setError('Mật khẩu cần ít nhất 8 ký tự.')
    if (pw !== pw2) return setError('Hai lần nhập không giống nhau.')
    setBusy(true); setError('')
    const { error: err } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (err) return setError(errorText(err))
    toast('Đã lưu mật khẩu mới.')
    onClose()
  }
  return (
    <Dialog title={title} onClose={() => !busy && onClose()}
      footer={<><button type="button" className="btn" onClick={onClose} disabled={busy}>Để sau</button>
        <button type="submit" form="pw-form" className="btn btn-primary" disabled={busy}>Lưu mật khẩu</button></>}>
      <form id="pw-form" onSubmit={save} className="form-grid">
        <Field label="Mật khẩu mới (ít nhất 8 ký tự)" className="span-all">
          <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required />
        </Field>
        <Field label="Nhập lại mật khẩu mới" className="span-all">
          <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required />
        </Field>
      </form>
      <ErrorBox>{error}</ErrorBox>
    </Dialog>
  )
}

/** Shown once after opening an invitation / password-reset link, so the person sets a password to sign in next time */
export function AuthLinkPassword() {
  const [open, setOpen] = useState(AUTH_LINK_TYPE === 'invite' || AUTH_LINK_TYPE === 'recovery')
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') setOpen(true) })
    return () => data.subscription.unsubscribe()
  }, [])
  if (!open) return null
  return <PasswordDialog title={AUTH_LINK_TYPE === 'invite' ? 'Đặt mật khẩu để đăng nhập lần sau' : 'Đặt mật khẩu mới'} onClose={() => setOpen(false)} />
}
