// Phase 3B: tab "Báo giá khách hàng" – list of quotations + editor (mockup docs/phase3-mau/mau-2-phieu-bao-gia.png).
// Buy price + margin columns appear only for people who may see buy prices (rates !== null) and are never saved on
// the quotation, printed or exported.
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import MasterInput from '../components/MasterInput'
import { DateInput } from '../components/DateTimeInputs'
import { useToast } from '../components/toast'
import { Card, ConfirmDialog, Dialog, EmptyState, ErrorBox, Field, Loading } from '../components/ui'
import { useOrg } from '../lib/auth'
import type { MasterLists } from '../lib/master'
import {
  PRINT_FIELDS, QUOTES_NOT_MIGRATED, QUOTE_STATE_LABEL, blankLine, blankQuote, copyDraft, exportQuoteExcel, loadPrintInfo,
  loadQuote, loadQuotes, logoFromFile, quoteDraft, quoteState, saveQuote, savePrintInfo, savePrintLogo, setQuoteStatus, suggestSell,
  type LineDraft, type PrintInfo, type Quote, type QuoteDraft, type QuoteState, type QuoteStatus,
} from '../lib/quotes'
import { SURCHARGES, fmtMoney, lookupRates, moneyDigits, type SupplierRate } from '../lib/rates'
import OptSelect from '../components/OptSelect'
import { downloadSheet, options, quoteLines, quotesSheet, routeOpt, typeOpt } from '../lib/quoteExcel'
import { uniqNames } from '../lib/usedNames'
import { supabase, errorText } from '../lib/supabase'
import { fmtDate, vnToday } from '../lib/time'
import { combo } from '../lib/combo'

function stateTag(st: QuoteState) {
  const cls = st === 'accepted' ? 'tag ok-tag' : st === 'sent' ? 'tag info-tag' : st === 'rejected' || st === 'cancelled' || st === 'expired' ? 'tag danger' : 'tag'
  return <span className={cls} data-testid="quote-state">{QUOTE_STATE_LABEL[st]}</span>
}

type Open = { id: string } | { draft: QuoteDraft; copiedFrom?: string } | null

export default function CustomerQuotes({ rates, master }: { rates: SupplierRate[] | null; master: MasterLists }) {
  const [quotes, setQuotes] = useState<Quote[] | null | undefined>(undefined)
  const [open, setOpen] = useState<Open>(null)
  const [error, setError] = useState('')
  const org = useOrg()
  const load = useCallback(() => { loadQuotes(org.orgId).then(setQuotes).catch((e) => setError(errorText(e))) }, [org.orgId])
  useEffect(load, [load])
  if (error) return <ErrorBox>{error}</ErrorBox>
  if (quotes === undefined) return <Loading />
  if (quotes === null) return <Card><EmptyState icon="db" title="Chưa sẵn sàng">{QUOTES_NOT_MIGRATED}</EmptyState></Card>
  if (open) return <QuoteEditor key={'id' in open ? open.id : 'new'} open={open} rates={rates} master={master} vatTexts={quotes.map((x) => x.vat_text)}
    onBack={() => { setOpen(null); load() }} onOpen={(o) => { setOpen(o); load() }} />
  return <QuoteList quotes={quotes} onOpen={setOpen} />
}

// ---------------------------------------------------------------- list
function QuoteList({ quotes, onOpen }: { quotes: Quote[]; onOpen: (o: Open) => void }) {
  const org = useOrg()
  const [q, setQ] = useState('')
  const [st, setSt] = useState<'' | QuoteState>('')
  const [cust, setCust] = useState('')
  const [route, setRoute] = useState('')
  const [type, setType] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [printInfo, setPrintInfo] = useState(false)
  const base = quotes.filter((x) => {
    if (st && quoteState(x) !== st) return false
    const t = q.trim().toLowerCase()
    return !t || [x.quote_code, x.customer_name, ...(x.customer_quote_lines ?? []).flatMap((l) => [l.route_from, l.route_to])]
      .some((v) => (v ?? '').toLowerCase().includes(t))
  })
  // Mỗi ô chỉ còn các lựa chọn khớp với những ô kia
  const pick = (c: string, r: string, t: string) => base.filter((x) => (!c || x.customer_name === c) && ((!r && !t) || quoteLines(x, { route: r, type: t }).length > 0))
  const linesOf = (l: Quote[], r: string, t: string) => l.flatMap((x) => quoteLines(x, { route: r, type: t }))
  const custOpt = (x: Quote) => ({ key: x.customer_name, label: x.customer_name })
  const shown = pick(cust, route, type)
  const all = { cust: options(quotes.map(custOpt)), route: options(linesOf(quotes, '', '').map(routeOpt)), type: options(linesOf(quotes, '', '').map(typeOpt)) }
  const labelOf = (l: { key: string; label: string }[], k: string) => l.find((o) => o.key === k)?.label
  async function excel() {
    setBusy(true); setError('')
    try {
      await downloadSheet(quotesSheet(shown, { route, type }, [`Xuất ngày ${fmtDate(vnToday())}`, `${shown.length} phiếu`, cust, labelOf(all.route, route), labelOf(all.type, type), st && QUOTE_STATE_LABEL[st], q.trim() && `tìm "${q.trim()}"`].filter(Boolean).join(' · ')))
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  return (
    <div className="card flush">
      <div className="toolbar qt-bar">
        <div className="search"><Icon name="search" size={16} />
          <input type="search" aria-label="Tìm báo giá" placeholder="Tìm số phiếu, khách hàng, tuyến…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <span className="count">{shown.length} phiếu</span>
        <button type="button" className="btn only-desktop" disabled={busy || !linesOf(shown, route, type).length} onClick={excel} title="Các phiếu đang lọc, mỗi tuyến một dòng. Không có giá mua"><Icon name="download" size={16} /> {busy ? 'Đang xuất…' : 'Excel'}</button>
        {org.role === 'owner' && <button className="btn" onClick={() => setPrintInfo(true)}><Icon name="edit" size={16} /> Thông tin in</button>}
        {org.canEdit && <button className="btn btn-primary" onClick={() => onOpen({ draft: blankQuote() })}><Icon name="plus" /> Lập báo giá</button>}
        <div className="qt-filters">
          <OptSelect label="Lọc khách hàng" all="Mọi khách hàng" value={cust} onChange={setCust} list={options(pick('', route, type).map(custOpt))} every={all.cust} />
          <OptSelect label="Lọc tuyến" all="Mọi tuyến" value={route} onChange={setRoute} list={options(linesOf(pick(cust, '', type), '', type).map(routeOpt))} every={all.route} />
          <OptSelect label="Lọc loại xe" all="Mọi loại xe" value={type} onChange={setType} list={options(linesOf(pick(cust, route, ''), route, '').map(typeOpt))} every={all.type} />
          <select aria-label="Trạng thái phiếu" value={st} onChange={(e) => setSt(e.target.value as typeof st)}>
            <option value="">Mọi trạng thái</option>
            {(Object.keys(QUOTE_STATE_LABEL) as QuoteState[]).map((k) => <option key={k} value={k}>{QUOTE_STATE_LABEL[k]}</option>)}
          </select>
          {(cust || route || type || q) && <button type="button" className="btn btn-ghost" onClick={() => { setCust(''); setRoute(''); setType(''); setQ('') }}>Xoá lọc</button>}
        </div>
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {shown.length === 0 && quotes.length ? <EmptyState icon="tag" title="Không có phiếu khớp bộ lọc">Bỏ bớt bộ lọc hoặc bấm "Xoá lọc".</EmptyState>
        : shown.length === 0 ? <EmptyState icon="tag" title="Chưa có phiếu báo giá">Bấm "Lập báo giá" để báo giá cho khách.</EmptyState> : (
        <div className="table-scroll"><table className="table" data-testid="quote-table">
          <thead><tr><th>Số phiếu</th><th>Khách hàng</th><th>Ngày báo giá</th><th>Hiệu lực đến</th><th>Số tuyến</th><th>Trạng thái</th></tr></thead>
          <tbody>{shown.map((x) => (
            <tr key={x.id} className="clickable" onClick={() => onOpen({ id: x.id })}>
              <td className="tight mono"><strong>{x.quote_code}</strong></td><td>{x.customer_name}</td>
              <td className="tight">{fmtDate(x.quote_date)}</td><td className="tight">{x.valid_to ? fmtDate(x.valid_to) : '—'}</td>
              <td className="tight">{x.customer_quote_lines?.length ?? 0}</td><td className="tight">{stateTag(quoteState(x))}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {printInfo && <PrintInfoDialog onClose={() => setPrintInfo(false)} />}
    </div>
  )
}

function PrintInfoDialog({ onClose }: { onClose: () => void }) {
  const org = useOrg()
  const toast = useToast()
  const [v, setV] = useState<PrintInfo | null>(null)
  const [logo, setLogo] = useState<{ old: string | null; now: string | null }>({ old: null, now: null })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    loadPrintInfo(org.orgId).then(({ name, logo: l, ...p }) => { setV({ ...p, print_name: p.print_name || name }); setLogo({ old: l, now: l }) })
      .catch((e) => setError(errorText(e)))
  }, [org.orgId])
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!v) return
    setBusy(true)
    try {
      await savePrintInfo(org.orgId, v)
      if (logo.now !== logo.old) await savePrintLogo(org.orgId, logo.now)
      toast('Đã lưu thông tin in trên báo giá.'); onClose()
    } catch (err) { setError(errorText(err)); setBusy(false) }
  }
  async function pickLogo(f: File | undefined) {
    if (!f) return
    try { const d = await logoFromFile(f); setLogo((l) => ({ ...l, now: d })) } catch (err) { setError(errorText(err)) }
  }
  return (
    <Dialog title="Thông tin công ty in trên báo giá" onClose={() => !busy && onClose()}
      footer={<><button type="button" className="btn" onClick={onClose} disabled={busy}>Huỷ</button>
        <button type="submit" form="print-info" className="btn btn-primary" disabled={busy || !v}>Lưu</button></>}>
      {!v ? <Loading /> : (
        <form id="print-info" onSubmit={save}><div className="form-grid">
          {PRINT_FIELDS.map((f) => <Field key={f.key} label={f.label} className="span-all">
            <input value={v[f.key]} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} /></Field>)}
          <Field label="Logo (in góc trái bản in)" className="span-all">
            <div className="logo-pick">
              {logo.now ? <img src={logo.now} alt="Logo" className="logo-preview" /> : <span className="muted small">Chưa có logo</span>}
              <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Chọn logo" onChange={(e) => pickLogo(e.target.files?.[0])} />
              {logo.now && <button type="button" className="btn btn-sm" onClick={() => setLogo((l) => ({ ...l, now: null }))}>Bỏ logo</button>}
            </div>
          </Field>
        </div></form>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}
    </Dialog>
  )
}

// ---------------------------------------------------------------- editor
function MoneyCell({ label, value, onChange, pct, disabled }: { label: string; value: string; onChange: (v: string) => void; pct?: boolean; disabled?: boolean }) {
  return pct
    ? <input aria-label={label} className="cell-input" inputMode="decimal" value={value} disabled={disabled} placeholder="—"
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ''))} />
    : <input aria-label={label} className="cell-input" inputMode="numeric" value={fmtMoney(value)} disabled={disabled} placeholder="—"
        onChange={(e) => onChange(moneyDigits(e.target.value))} />
}

function QuoteEditor({ open, rates, master, vatTexts, onBack, onOpen }: {
  vatTexts: (string | null)[]; open: Exclude<Open, null>; rates: SupplierRate[] | null; master: MasterLists; onBack: () => void; onOpen: (o: Open) => void
}) {
  const org = useOrg()
  const toast = useToast()
  const [quote, setQuote] = useState<Quote | null>(null)
  const [d, setD] = useState<QuoteDraft | null>('draft' in open ? open.draft : null)
  const [pct, setPct] = useState('15')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const id = 'id' in open ? open.id : null
  useEffect(() => {
    if (!id) return
    loadQuote(id).then((q) => { setQuote(q); setD(quoteDraft(q)) }).catch((e) => setError(errorText(e)))
  }, [id])
  const buy = useMemo(() => (d?.lines ?? []).map((l) => {
    if (!rates || !(l.route_from.trim() || l.route_to.trim())) return null
    return lookupRates(rates, l.route_from, l.route_to, l.vehicle_type).exact[0] ?? null
  }), [d, rates])
  if (!d) return error ? <ErrorBox>{error}</ErrorBox> : <Loading />

  const st = quote ? quoteState(quote) : 'draft'
  const locked = !org.canEdit || quote?.status === 'cancelled'
  const setLine = (i: number, p: Partial<LineDraft>) => setD({ ...d, lines: d.lines.map((l, k) => (k === i ? { ...l, ...p } : l)) })
  const dirty = !quote || JSON.stringify(quoteDraft(quote)) !== JSON.stringify(d)

  async function save(e?: FormEvent) {
    e?.preventDefault()
    if (busy || !d) return
    if (!d.customer_name.trim()) return setError('Chưa chọn khách hàng.')
    if (!d.lines.some((l) => l.price.trim())) return setError('Cần ít nhất một tuyến có đơn giá.')
    if (d.valid_to && d.quote_date && d.valid_to < d.quote_date) return setError('Hiệu lực đến phải sau ngày báo giá.')
    setBusy(true)
    setError('')
    try {
      const saved = await saveQuote(org.orgId, d, quote, 'copiedFrom' in open ? open.copiedFrom : null)
      toast(quote ? 'Đã lưu phiếu báo giá.' : `Đã lập phiếu ${saved.quote_code}.`)
      if (quote) { const q = await loadQuote(quote.id); setQuote(q); setD(quoteDraft(q)) } else onOpen({ id: saved.id })
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  async function status(s: QuoteStatus, why?: string) {
    if (!quote) return
    setBusy(true)
    setError('')
    try {
      await setQuoteStatus(quote, s, why)
      toast(`Đã chuyển phiếu sang "${QUOTE_STATE_LABEL[s]}".`)
      const q = await loadQuote(quote.id); setQuote(q); setD(quoteDraft(q))
    } catch (err) { setError(errorText(err)) } finally { setBusy(false); setCancelling(false) }
  }
  async function excel() {
    if (!quote) return
    setBusy(true)
    try {
      const [info, cust, creator] = await Promise.all([
        loadPrintInfo(org.orgId),
        quote.customer_id ? supabase.from('customers').select('*').eq('id', quote.customer_id).maybeSingle().then((r) => r.data) : Promise.resolve(null),
        quote.created_by ? supabase.from('profiles').select('full_name, email').eq('id', quote.created_by).maybeSingle().then((r) => r.data) : Promise.resolve(null),
      ])
      await exportQuoteExcel(quote, info, cust as never, creator?.full_name || creator?.email || '')
    } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  function fillSuggested() {
    const p = Number(pct.replace(',', '.'))
    if (!Number.isFinite(p)) return
    let n = 0
    const lines = d!.lines.map((l, i) => {
      const s = suggestSell(buy[i]?.base_price, p)
      if (l.price.trim() || s === null) return l
      n++
      return { ...l, price: String(s) }
    })
    setD({ ...d!, lines })
    toast(n ? `Đã điền giá gợi ý cho ${n} tuyến.` : 'Không có tuyến trống giá nào có giá NVT để gợi ý.')
  }

  return (
    <form onSubmit={save} data-testid="quote-editor">
      <div className="quote-head">
        <div>
          <button type="button" className="btn btn-ghost" onClick={onBack}><Icon name="back" size={16} /> Danh sách phiếu</button>
          <h2 style={{ margin: '6px 0 2px' }}>{quote ? `Báo giá ${quote.quote_code}` : 'Phiếu báo giá mới'} {quote && stateTag(st)}</h2>
          {quote?.cancel_reason && <span className="muted small">Lý do huỷ: {quote.cancel_reason}</span>}
        </div>
        <div className="quote-actions">
          {quote && org.canEdit && <button type="button" className="btn" disabled={busy}
            onClick={() => onOpen({ draft: copyDraft(quote), copiedFrom: quote.id })}>Sao chép phiếu</button>}
          {quote && <Link className={`btn${dirty ? ' disabled' : ''}`} to={`/print/quote/${quote.id}`} target="_blank"
            onClick={(e) => { if (dirty) { e.preventDefault(); setError('Hãy lưu phiếu trước khi in.') } }}>In / PDF</Link>}
          {quote && <button type="button" className="btn" disabled={busy || dirty} onClick={excel}><Icon name="download" size={16} /> Xuất Excel</button>}
          {!locked && <button type="submit" className="btn btn-primary" disabled={busy || !dirty}>{busy ? 'Đang lưu…' : quote ? 'Lưu' : 'Lập phiếu'}</button>}
        </div>
      </div>

      <fieldset disabled={busy || locked}>
        <Card>
          <div className="form-grid cols-4">
            <MasterInput label="Khách hàng" required value={d.customer_name} list={master.customer} onChange={(v) => setD({ ...d, customer_name: v })} />
            <Field label="Ngày báo giá"><DateInput aria-label="Ngày báo giá" value={d.quote_date} onChange={(v) => setD({ ...d, quote_date: v })} /></Field>
            <Field label="Hiệu lực đến"><DateInput aria-label="Hiệu lực đến" value={d.valid_to} onChange={(v) => setD({ ...d, valid_to: v })} /></Field>
            <Field label="Giá"><input aria-label="Giá (VAT)" value={d.vat_text} {...combo('vat-options')} onChange={(e) => setD({ ...d, vat_text: e.target.value })} />
              <datalist id="vat-options">{uniqNames(['Chưa gồm VAT 8%', 'Chưa gồm VAT 10%', 'Đã gồm VAT', ...vatTexts]).map((v) => <option key={v} value={v} />)}</datalist></Field>
          </div>
        </Card>

        <Card flush title="Các tuyến báo giá" actions={rates ? <span className="muted small"><span className="tag warn-tag">Nội bộ</span> cột giá mua và lãi không in, không xuất cho khách</span> : undefined}>
          <div className="table-scroll"><table className="table quote-lines" data-testid="quote-lines">
            <thead><tr>
              <th>#</th><th>Điểm lấy</th><th>Điểm giao</th><th>Loại xe</th><th style={{ textAlign: 'right' }}>Đơn giá</th>
              {SURCHARGES.map((s) => <th key={s.key} style={{ textAlign: 'right' }}>{s.label}<span className="sub">{s.unit}</span></th>)}
              {rates && <><th className="internal" style={{ textAlign: 'right' }}>Giá mua rẻ nhất</th><th className="internal" style={{ textAlign: 'right' }}>Lãi</th></>}
              <th />
            </tr></thead>
            <tbody>{d.lines.map((l, i) => {
              const b = buy[i]
              const margin = b && l.price ? Number(l.price) - Number(b.base_price) : null
              return (
                <tr key={i} data-testid="quote-line">
                  <td className="tight">{i + 1}</td>
                  <td><input className="cell-input wide" aria-label={`Điểm lấy ${i + 1}`} {...combo('ql-loc')} value={l.route_from} onChange={(e) => setLine(i, { route_from: e.target.value })} /></td>
                  <td><input className="cell-input wide" aria-label={`Điểm giao ${i + 1}`} {...combo('ql-loc')} value={l.route_to} onChange={(e) => setLine(i, { route_to: e.target.value })} /></td>
                  <td><input className="cell-input" aria-label={`Loại xe ${i + 1}`} {...combo('ql-type')} value={l.vehicle_type} onChange={(e) => setLine(i, { vehicle_type: e.target.value })} /></td>
                  <td><MoneyCell label={`Đơn giá ${i + 1}`} value={l.price} onChange={(v) => setLine(i, { price: v })} /></td>
                  {SURCHARGES.map((s) => <td key={s.key}><MoneyCell label={`${s.label} ${i + 1}`} pct={s.pct} value={l[s.key as keyof LineDraft]}
                    onChange={(v) => setLine(i, { [s.key]: v })} /></td>)}
                  {rates && <>
                    <td className="tight mono internal" style={{ textAlign: 'right' }} data-testid="buy-price">{b ? <>{fmtMoney(b.base_price)}<span className="sub">{b.supplier_name}</span></> : <span className="muted">—</span>}</td>
                    <td className="tight mono internal" style={{ textAlign: 'right', color: margin === null ? undefined : margin >= 0 ? 'var(--success)' : 'var(--danger)' }} data-testid="margin">
                      {margin === null ? <span className="muted">—</span> : fmtMoney(margin)}</td>
                  </>}
                  <td className="tight">{d.lines.length > 1 && !locked && <button type="button" className="btn-icon danger" aria-label={`Bỏ tuyến ${i + 1}`}
                    onClick={() => setD({ ...d, lines: d.lines.filter((_, k) => k !== i) })}><Icon name="trash" size={16} /></button>}</td>
                </tr>
              )
            })}</tbody>
          </table></div>
          <datalist id="ql-loc">{master.location.filter((x) => x.active).map((x) => <option key={x.id} value={x.name} />)}</datalist>
          <datalist id="ql-type">{master.vehicle_type.filter((x) => x.active).map((x) => <option key={x.id} value={x.name} />)}</datalist>
          {!locked && (
            <div className="quote-tools">
              <button type="button" className="btn" onClick={() => setD({ ...d, lines: [...d.lines, { ...blankLine(), route_from: d.lines[d.lines.length - 1]?.route_from ?? '' }] })}>
                <Icon name="plus" /> Thêm tuyến</button>
              {rates && <span className="muted small">Gợi ý giá bán: giá mua rẻ nhất +
                <input aria-label="Lãi gợi ý %" className="cell-input pct" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value.replace(/[^\d.,]/g, ''))} /> %
                <button type="button" className="btn btn-sm" onClick={fillSuggested}>Điền giá gợi ý</button> (làm tròn nghìn, chỉ điền ô còn trống)</span>}
              <span className="muted small">Ô phụ thu để trống = không áp dụng.</span>
            </div>
          )}
        </Card>

        <Card>
          <div className="form-grid">
            <Field label="Điều kiện (in cho khách)" hint="Mỗi dòng một ý. Ghi điều kiện phụ thu xăng dầu (*) ở đây.">
              <textarea rows={4} value={d.terms} onChange={(e) => setD({ ...d, terms: e.target.value })}
                placeholder="Thanh toán 30 ngày kể từ ngày hoá đơn.&#10;(*) Phụ thu xăng dầu khi giá dầu DO tăng trên 10% so với ngày báo giá." /></Field>
            <Field label="Ghi chú nội bộ (không in)"><textarea rows={4} value={d.internal_notes} onChange={(e) => setD({ ...d, internal_notes: e.target.value })} /></Field>
          </div>
        </Card>
      </fieldset>

      {quote && org.canEdit && quote.status !== 'cancelled' && (
        <div className="quote-status" data-testid="quote-status">
          <span className="muted small">Trạng thái phiếu:</span>
          {quote.status !== 'sent' && <button type="button" className="btn" disabled={busy || dirty} onClick={() => status('sent')}>Đã gửi khách</button>}
          {quote.status !== 'accepted' && <button type="button" className="btn" disabled={busy || dirty} onClick={() => status('accepted')}>Khách đồng ý</button>}
          {quote.status !== 'rejected' && <button type="button" className="btn" disabled={busy || dirty} onClick={() => status('rejected')}>Khách từ chối</button>}
          {quote.status !== 'draft' && <button type="button" className="btn" disabled={busy || dirty} onClick={() => status('draft')}>Về Nháp</button>}
          <button type="button" className="btn btn-danger" disabled={busy} onClick={() => setCancelling(true)}>Huỷ phiếu</button>
        </div>
      )}
      {error && <ErrorBox>{error}</ErrorBox>}
      {cancelling && (
        <ConfirmDialog title="Huỷ phiếu báo giá?" confirmLabel="Huỷ phiếu" cancelLabel="Không" danger onCancel={() => setCancelling(false)}
          onConfirm={() => { if (!reason.trim()) { setError('Cần ghi lý do huỷ.'); setCancelling(false); return } void status('cancelled', reason) }}>
          <p>Phiếu {quote?.quote_code} sẽ chuyển "Đã huỷ" và không sửa được nữa. Phiếu vẫn được giữ lại.</p>
          <Field label="Lý do"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="VD: Khách đổi tuyến" /></Field>
        </ConfirmDialog>
      )}
    </form>
  )
}
