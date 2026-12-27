// E2E Quotations: lọc nhà vận tải / tuyến / loại xe + xuất Excel (Dang 27/12). DB test MỚI, dev server :5173 + PostgREST :3000, xem e2e/README.md.
import { chromium } from 'playwright'
import crypto from 'node:crypto'
import fs from 'node:fs'
import ExcelJS from 'exceljs'

const BASE = 'http://localhost:5173'
const SECRET = process.env.JWT_SECRET ?? 'test-secret-test-secret-test-secret-123456'
const SHOTS = process.env.SHOTS ?? 'e2e/screenshots'
fs.mkdirSync(SHOTS, { recursive: true })
const OWNER = ['11111111-1111-1111-1111-111111111111', 'dang@test.local']
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
function session([sub, email]) {
  const exp = Math.floor(Date.now() / 1000) + 3600
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, email, role: 'authenticated', aud: 'authenticated', exp })}`
  return { access_token: `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`, refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: exp,
    user: { id: sub, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } }
}
const token = session(OWNER).access_token
const api = async (path, init = {}) => {
  const r = await fetch(`http://localhost:3000/${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', prefer: 'return=representation', ...init.headers } })
  const t = await r.text()
  if (!r.ok) throw new Error(`${path}: ${t}`)
  return t ? JSON.parse(t) : null
}
let step = 0
const ok = (m) => console.log(`✓ ${++step}. ${m}`)
const must = (c, m) => { if (!c) throw new Error(m) }
const errors = []
async function open(browser, who, viewport) {
  const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 500, hasTouch: viewport.width < 500, locale: 'en-US', timezoneId: 'America/New_York', deviceScaleFactor: 2 })
  const page = await ctx.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(BASE)
  await page.evaluate((s) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)), session(who))
  await page.goto(BASE)
  return page
}

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' })
try {
  const [{ org_id }] = await api('organization_members?select=org_id&limit=1')
  const rpc = (name, body) => api(`rpc/${name}`, { method: 'POST', body: JSON.stringify(body) })
  const none = { fuel_pct: null, off_route_charge: null, inspection_charge: null, waiting_charge: null, loading_charge: null }
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
  for (const [n, from, to, type, price] of [
    ['[TEST] NVT A', 'KCN PHƯỚC ĐÔNG', 'CẢNG CÁT LÁI', 'Tải 2T', 1500000], ['[TEST] NVT A', 'KCN PHƯỚC ĐÔNG', 'CẢNG CÁT LÁI', 'Tải 10T', 3000000],
    ['[TEST] NVT A', 'KCN PHƯỚC ĐÔNG', 'KCN TÂN ĐỨC', 'Tải 5T', 2200000], ['[TEST] NVT B', 'KCN PHƯỚC ĐÔNG', 'Cảng Cát Lái', 'Tải 10T', 2900000], ['[TEST] NVT B', 'KHO QUẬN 7', 'KCN TÂN ĐỨC', 'Cont 40', 5000000]])
    await rpc('save_supplier_rate', { p_org: org_id, p_group: null, p_expected_version: null, p_rate: { ...none, supplier_name: n, route_from: from, route_to: to, vehicle_type: type, base_price: price, vat_included: false, conditions: '', effective_date: today, expiry_date: null } })
  const line = (to, type, price) => ({ ...none, route_from: 'KCN PHƯỚC ĐÔNG', route_to: to, vehicle_type: type, price })
  for (const [c, lines] of [['[TEST] KHÁCH X', [line('CẢNG CÁT LÁI', 'Tải 10T', 3500000), line('KCN TÂN ĐỨC', 'Tải 5T', 2600000)]], ['[TEST] KHÁCH Y', [line('KCN TÂN ĐỨC', 'Tải 10T', 4100000)]]])
    await rpc('save_customer_quote', { p_org: org_id, p_id: null, p_expected_version: null, p_quote: { customer_name: c, quote_date: today, valid_to: null, vat_text: 'Chưa gồm VAT 8%', terms: '', internal_notes: 'NOI BO BI MAT', copied_from: null }, p_lines: lines })

  const page = await open(browser, OWNER, { width: 1366, height: 768 })
  const count = async (t) => { await page.locator('.toolbar .count', { hasText: new RegExp(`^${t}$`) }).waitFor() }
  const texts = (l) => page.getByLabel(l, { exact: true }).locator('option').allTextContents()
  const excel = async () => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Excel', exact: true }).click()])
    const f = `${SHOTS}/${d.suggestedFilename()}`
    await d.saveAs(f)
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f)
    const rows = []; wb.worksheets[0].eachRow((r) => rows.push(r.values.slice(1)))
    return { name: d.suggestedFilename(), rows, text: JSON.stringify(rows) }
  }
  await page.goto(`${BASE}/quotations`)
  await page.getByRole('button', { name: 'Giá nhà vận tải', exact: true }).click()
  await count('5 giá')
  must((await texts('Lọc loại xe')).join() === 'Mọi loại xe,Cont 40,Tải 2T,Tải 5T,Tải 10T', `loại xe: ${await texts('Lọc loại xe')}`)
  must((await texts('Lọc tuyến')).length === 4, `tuyến gộp tên viết khác: ${await texts('Lọc tuyến')}`)
  await page.screenshot({ path: `${SHOTS}/q1-nvt.png` })
  const col = () => page.getByTestId('rate-table').locator('tbody tr td:nth-child(3)').allTextContents()
  const head = page.getByRole('columnheader', { name: 'Loại xe' }).getByRole('button')
  await head.click(); must((await col()).join() === 'Cont 40,Tải 2T,Tải 5T,Tải 10T,Tải 10T', `xếp A→Z: ${await col()}`)
  await head.click(); must((await col()).join() === 'Tải 10T,Tải 10T,Tải 5T,Tải 2T,Cont 40', `xếp Z→A: ${await col()}`)
  await page.screenshot({ path: `${SHOTS}/q1b-sort.png` })
  ok('bấm tiêu đề cột để xếp A→Z / Z→A')
  await page.getByLabel('Lọc tuyến').selectOption({ label: 'KCN PHƯỚC ĐÔNG → CẢNG CÁT LÁI' }); await count('3 giá')
  await page.getByLabel('Lọc loại xe').selectOption({ label: 'Tải 10T' }); await count('2 giá')
  must(!(await texts('Lọc loại xe')).includes('Cont 40'), 'ô loại xe chỉ còn loại có ở tuyến')
  await page.screenshot({ path: `${SHOTS}/q2-nvt-loc.png` })
  await page.getByLabel('Nhà vận tải', { exact: true }).selectOption('[TEST] NVT B'); await count('1 giá')
  ok('giá NVT: lọc nhà vận tải + tuyến + loại xe cùng lúc')
  const a = await excel()
  must(/^GIA-NVT_NOI-BO_/.test(a.name) && a.rows.at(-1)[0] === '[TEST] NVT B' && a.rows.at(-1)[4] === 2900000 && !a.text.includes('5000000'), a.text)
  ok('Excel giá NVT: đúng các dòng đang lọc, tiền là số')
  await page.getByRole('button', { name: 'Xoá lọc' }).click(); await count('5 giá')

  await page.getByRole('button', { name: /^Báo giá cho khách/ }).click(); await count('2 phiếu')
  await page.screenshot({ path: `${SHOTS}/q3-khach.png` })
  const full = await excel()
  must(full.rows.filter((r) => /^BG-/.test(r[0])).length === 3, full.text)
  must(!/NOI BO|NVT|giá mua|2900000|1500000/i.test(full.text), 'file khách lộ dữ liệu nội bộ')
  await page.getByLabel('Lọc tuyến').selectOption({ label: 'KCN PHƯỚC ĐÔNG → KCN TÂN ĐỨC' }); await count('2 phiếu')
  await page.getByLabel('Lọc loại xe').selectOption({ label: 'Tải 5T' }); await count('1 phiếu')
  const b = await excel()
  must(b.rows.filter((r) => /^BG-/.test(r[0])).length === 1 && b.text.includes('2600000') && !b.text.includes('3500000'), b.text)
  ok('báo giá khách: lọc + Excel đúng dòng, không có giá mua / ghi chú nội bộ')

  const m = await open(browser, OWNER, { width: 390, height: 844 })
  await m.goto(`${BASE}/quotations`)
  await m.getByRole('button', { name: 'Giá nhà vận tải', exact: true }).click()
  await m.getByLabel('Lọc tuyến').waitFor()
  must(!(await m.getByRole('button', { name: 'Excel', exact: true }).isVisible()), 'điện thoại không có nút Excel ở trang này')
  must(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'tràn ngang')
  await m.screenshot({ path: `${SHOTS}/q4-dt.png` })
  ok('điện thoại: có ô lọc, không tràn ngang')
  must(!errors.length, errors.join('\n'))
  console.log('QUOTATIONS E2E PASSED')
} finally { await browser.close() }
