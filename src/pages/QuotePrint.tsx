// Phase 3B: printable quotation (A4 landscape) – mockup docs/phase3-mau/mau-3-ban-in.png. Opened in a new tab from the
// quotation; the browser's Print → "Lưu dưới dạng PDF" makes the PDF. Only what the customer may see: no buy prices,
// no margin, no internal notes.
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { ErrorBox, Loading } from '../components/ui'
import { useOrg } from '../lib/auth'
import { PRINT_HEADER, customerRows, hasFuel, loadPrintInfo, loadQuote, type CustomerInfo, type PrintInfo, type Quote } from '../lib/quotes'
import { supabase, errorText } from '../lib/supabase'
import { fmtDate } from '../lib/time'

export default function QuotePrint() {
  const { id } = useParams()
  const org = useOrg()
  const [data, setData] = useState<{ q: Quote; info: PrintInfo & { name: string; logo: string | null }; cust: CustomerInfo | null; by: string } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!id) return
    ;(async () => {
      const q = await loadQuote(id)
      const [info, cust, by] = await Promise.all([
        loadPrintInfo(org.orgId),
        q.customer_id ? supabase.from('customers').select('*').eq('id', q.customer_id).maybeSingle().then((r) => r.data as CustomerInfo | null) : null,
        q.created_by ? supabase.from('profiles').select('full_name, email').eq('id', q.created_by).maybeSingle().then((r) => r.data) : null,
      ])
      setData({ q, info, cust, by: by?.full_name || by?.email || '' })
      document.title = `Báo giá ${q.quote_code}`
    })().catch((e) => setError(errorText(e)))
  }, [id, org.orgId])
  if (error) return <div style={{ padding: 24 }}><ErrorBox>{error}</ErrorBox></div>
  if (!data) return <Loading />
  const { q, info, cust, by } = data
  const lines = q.customer_quote_lines ?? []
  const terms = (q.terms ?? '').split('\n').map((t) => t.trim()).filter(Boolean)
  if (q.vat_text) terms.unshift(`Giá ${q.vat_text.charAt(0).toLowerCase()}${q.vat_text.slice(1)}.`)
  if (hasFuel(lines) && !terms.some((t) => t.includes('(*)'))) terms.push('(*) Phụ thu biến động xăng dầu tính theo % đơn giá.')
  const contact = [info.print_address && `Địa chỉ: ${info.print_address}`, info.print_tax_code && `MST: ${info.print_tax_code}`,
    info.print_phone && `ĐT: ${info.print_phone}`, info.print_email && `Email: ${info.print_email}`].filter(Boolean).join(' · ')
  return (
    <div className="print-page">
      <div className="print-bar no-print">
        <button className="btn btn-primary" onClick={() => window.print()}>In / Lưu PDF</button>
        <span className="muted small">Chọn khổ A4, hướng Ngang. Muốn lưu PDF: chọn máy in "Lưu dưới dạng PDF".</span>
      </div>
      <article className="print-sheet" data-testid="quote-print">
        <header className="print-top">
          <div className="print-brand">{info.logo && <img src={info.logo} alt="" className="print-logo" />}<div><div className="print-company">{(info.print_name || info.name).toUpperCase()}</div>{contact && <div className="print-muted">{contact}</div>}</div></div>
          <div style={{ textAlign: 'right' }}>Số: <strong>{q.quote_code}</strong><br />Ngày: {fmtDate(q.quote_date)}</div>
        </header>
        <h1 className="print-title">BẢNG BÁO GIÁ VẬN CHUYỂN</h1>
        {q.valid_to && <p className="print-muted" style={{ textAlign: 'center', marginTop: 0 }}>Hiệu lực đến {fmtDate(q.valid_to)}</p>}
        <div className="print-to">
          <div>Kính gửi: <strong>{q.customer_name}</strong>{cust?.company_name && <><br />Tên công ty: {cust.company_name}</>}</div>
          <div>{(cust?.contact_name || cust?.contact_phone) && <>Người liên hệ: {[cust?.contact_name, cust?.contact_phone].filter(Boolean).join(' · ')}<br /></>}
            Đơn vị tính: VND / chuyến</div>
        </div>
        <table className="print-table">
          <thead><tr>{PRINT_HEADER.map((h, i) => <th key={h} style={{ textAlign: i < 3 ? 'left' : 'right' }}>{h}</th>)}</tr></thead>
          <tbody>{customerRows(lines).map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i} style={{ textAlign: i < 3 ? 'left' : 'right', fontWeight: i === 3 ? 700 : undefined }}>{c}</td>)}</tr>)}</tbody>
        </table>
        {terms.length > 0 && <div className="print-terms"><strong>Điều kiện:</strong><ul>{terms.map((t) => <li key={t}>{t}</li>)}</ul></div>}
        <footer className="print-sign">
          <div><strong>XÁC NHẬN CỦA KHÁCH HÀNG</strong><div className="print-muted">(ký, ghi rõ họ tên)</div></div>
          <div style={{ textAlign: 'center' }}><strong>NGƯỜI LẬP</strong><div className="print-signer">{by}</div></div>
        </footer>
      </article>
    </div>
  )
}
