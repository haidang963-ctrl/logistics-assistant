import { useState, type FormEvent } from 'react'
import { BrandMark } from '../components/Layout'
import { ErrorBox, Field } from '../components/ui'
import { errorText, supabase } from '../lib/supabase'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) setError(error.message === 'Invalid login credentials' ? 'Email hoặc mật khẩu không đúng.' : errorText(error))
    setBusy(false)
  }

  async function forgot() {
    setError(''); setInfo('')
    if (!email.trim()) return setError('Nhập email trước, rồi bấm "Quên mật khẩu?".')
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
    if (err) setError(errorText(err))
    else setInfo('Nếu email này có tài khoản, hộp thư sẽ nhận link đặt mật khẩu mới trong vài phút.')
  }

  return (
    <div className="login-wrap">
      <form className="login card" onSubmit={submit}>
        <div className="login-brand"><BrandMark /> Logistics Assistant</div>
        <div>
          <h1>Đăng nhập</h1>
          <div className="page-subtitle">Chỉ tài khoản được cấp quyền mới truy cập được.</div>
        </div>
        <Field label="Email">
          <input type="email" inputMode="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Mật khẩu">
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <ErrorBox>{error}</ErrorBox>
        {info && <p className="muted small" style={{ margin: 0 }}>{info}</p>}
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button>
        <button type="button" className="btn btn-ghost btn-block" onClick={forgot}>Quên mật khẩu?</button>
      </form>
    </div>
  )
}
