// Phase 3B e2e: phiếu báo giá khách hàng (lập phiếu, giá mua + lãi chỉ người được phép thấy, gợi ý giá bán, trạng thái,
// sao chép, huỷ), In / PDF và Excel không có giá mua / lãi / ghi chú nội bộ. Local test DB only, "[TEST]" data.
// Usage: node e2e/phase3b.mjs
import { chromium } from 'playwright'
import ExcelJS from 'exceljs'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { execSync } from 'node:child_process'

const BASE = 'http://localhost:5173'
const API = process.env.API ?? 'http://localhost:3000'
const DB = process.env.PGDB ?? 'la_e2e'
const SECRET = process.env.JWT_SECRET ?? 'test-secret-test-secret-test-secret-123456'
const OWNER = { id: '11111111-1111-1111-1111-111111111111', email: 'dang@test.local' }
const STAFF = { id: '22222222-2222-2222-2222-222222222222', email: 'staff@test.local' }
const VIEWER = { id: '33333333-3333-3333-3333-333333333333', email: 'viewer@test.local' }
const SHOTS = process.env.SHOTS ?? 'e2e/screenshots/phase3b'
fs.mkdirSync(SHOTS, { recursive: true })
const sql = (q) => execSync(`sudo -u postgres psql -X -q -At -v ON_ERROR_STOP=1 -d ${DB}`, { input: q }).toString().trim()
try { execSync(`sudo -u postgres psql -X -q -d ${DB} -f e2e/seed-users.sql`, { stdio: 'ignore' }) } catch { /* checked below */ }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 3600
function tokenFor(u) {
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', exp })}`
  return `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`
}
const sessionFor = (u) => ({ access_token: tokenFor(u), refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: exp,
  user: { id: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } })
async function api(path, opts = {}, user = OWNER) {
  const r = await fetch(`${API}${path}`, { ...opts, headers: { Authorization: `Bearer ${tokenFor(user)}`, 'Content-Type': 'application/json',
    Prefer: 'return=representation', ...(opts.headers ?? {}) } })
  const t = await r.text()
  const j = t ? JSON.parse(t) : null
  if (!r.ok) throw Object.assign(new Error(`${path}: ${t}`), { status: r.status, body: j })
  return j
}
const rpc = (fn, args, user = OWNER) => api(`/rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) }, user)


let step = 0
const ok = (m) => console.log(`✓ ${++step}. ${m}`)
const fail = (m) => { throw new Error(m) }
async function typeDT(scope, label, dmy, hm) {
  await scope.getByLabel(`${label} - ngày`, { exact: true }).fill('')
  await scope.getByLabel(`${label} - ngày`, { exact: true }).pressSequentially(dmy.replaceAll('/', ''))
  await scope.getByLabel(`${label} - giờ`, { exact: true }).fill('')
  await scope.getByLabel(`${label} - giờ`, { exact: true }).pressSequentially(hm.replace(':', ''))
}
const dialog = (page) => page.getByRole('dialog')
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' })
async function open(width, user = OWNER, tz = 'America/New_York', height = 900) {
  const mobile = width < 500
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: 'en-US', timezoneId: tz, acceptDownloads: true })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => fail(`page error: ${e.message}`))
  await page.goto(BASE)
  await page.evaluate((s) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)), sessionFor(user))
  return page
}
async function save(page) {
  await dialog(page).getByRole('button', { name: 'Lưu', exact: true }).click()
  await dialog(page).waitFor({ state: 'detached' })
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

const [{ org_id: org }] = await api('/organization_members?select=org_id&user_id=eq.' + OWNER.id)
const uniq = Date.now().toString().slice(-5)
const FROM = `[TEST] KCN Q ${uniq}`, TO = `[TEST] Cảng Q ${uniq}`, TO2 = `[TEST] ICD Q ${uniq}`
const CUST = `[TEST] Khách BG ${uniq}`, SECRET_NOTE = `[TEST] bí mật ${uniq}`
sql(`delete from public.buy_price_viewers where org_id = '${org}' and user_id in ('${STAFF.id}', '${VIEWER.id}');
     insert into public.customers (org_id, name, company_name, contact_name, contact_phone)
     values ('${org}', '${CUST}', '[TEST] CÔNG TY TNHH BG ${uniq}', 'Chị Lan', '0912000111');`)
await rpc('save_supplier_rate', { p_org: org, p_group: null, p_expected_version: null, p_rate: { supplier_name: `[TEST] NVT BG ${uniq}`,
  route_from: FROM, route_to: TO, vehicle_type: '40HC', base_price: 3800000 } })

// ---------- 1. Owner sets the print header, makes a quotation with buy price + margin + suggested price
let p = await open(1366)
await p.goto(`${BASE}/quotations`)
await p.getByRole('button', { name: 'Báo giá cho khách' }).click()
await p.getByRole('button', { name: 'Thông tin in' }).click()
await dialog(p).getByLabel('Tên công ty (in trên báo giá)').fill('[TEST] CÔNG TY TNHH VẬN TẢI MẪU')
await dialog(p).getByLabel('Mã số thuế').fill('0312345678')
await save(p)
await p.getByRole('button', { name: 'Lập báo giá' }).click()
const ed = p.getByTestId('quote-editor')
await ed.getByRole('combobox', { name: /^Khách hàng/ }).fill(CUST)
await ed.getByLabel('Điểm lấy 1').fill(FROM)
await ed.getByLabel('Điểm giao 1').fill(TO)
await ed.getByLabel('Loại xe 1').fill('40HC')
await ed.getByTestId('buy-price').first().getByText('3,800,000').waitFor()
await ed.getByLabel('Lãi gợi ý %').fill('15')
await ed.getByRole('button', { name: 'Điền giá gợi ý' }).click()
if ((await ed.getByLabel('Đơn giá 1', { exact: true }).inputValue()) !== '4,370,000') fail('suggested price')
await ed.getByLabel('Đơn giá 1', { exact: true }).fill('4500000')
await ed.getByTestId('margin').first().getByText('700,000').waitFor()
await ed.getByLabel('PT xăng dầu 1').fill('5')
await ed.getByLabel('PT hạ trái tuyến 1').fill('500000')
await ed.getByRole('button', { name: 'Thêm tuyến' }).click()
if ((await ed.getByLabel('Điểm lấy 2').inputValue()) !== FROM) fail('new line copies pickup')
await ed.getByLabel('Điểm giao 2').fill(TO2)
await ed.getByLabel('Loại xe 2').fill('40HC')
await ed.getByLabel('Đơn giá 2', { exact: true }).fill('3900000')
await ed.getByLabel('Nâng hạ 2').fill('300000')
await ed.getByLabel('Điều kiện (in cho khách)').fill('Thanh toán 30 ngày kể từ ngày hoá đơn.\n(*) Phụ thu xăng dầu khi giá dầu DO tăng trên 10%.')
await ed.getByLabel('Ghi chú nội bộ (không in)').fill(SECRET_NOTE)
await p.screenshot({ path: `${SHOTS}/1-lap-phieu.png` })
await ed.getByRole('button', { name: 'Lập phiếu' }).click()
const title = p.getByRole('heading', { name: /^Báo giá BG-\d{4}-\d{4}/ })
await title.waitFor()
const code = (await title.innerText()).match(/BG-\d{4}-\d{4}/)[0]
const [qrow] = await api(`/customer_quotes?quote_code=eq.${code}&org_id=eq.${org}&select=*,customer_quote_lines(*)`)
const ls = qrow.customer_quote_lines.sort((a, b) => a.seq - b.seq)
if (qrow.customer_name !== CUST || !qrow.customer_id || qrow.status !== 'draft' || qrow.vat_text !== 'Chưa gồm VAT 8%' || ls.length !== 2
  || Number(ls[0].price) !== 4500000 || Number(ls[0].fuel_pct) !== 5 || Number(ls[0].off_route_charge) !== 500000 || ls[0].loading_charge !== null
  || Number(ls[1].loading_charge) !== 300000) fail(`saved quote ${JSON.stringify(qrow)}`)
ok(`chủ lập phiếu ${code}: 2 tuyến, phụ thu từng cột; thấy giá mua rẻ nhất 3,800,000 + lãi 700,000; gợi ý +15% = 4,370,000 (làm tròn nghìn)`)

// ---------- 2. Status, Excel (landscape, no buy price / margin / internal notes), print page
await p.getByRole('button', { name: 'Đã gửi khách' }).click()
await p.getByTestId('quote-editor').getByTestId('quote-state').getByText('Đã gửi').waitFor()
const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Xuất Excel' }).click()])
if (dl.suggestedFilename() !== `BAO-GIA_${code}.xlsx`) fail(`file ${dl.suggestedFilename()}`)
await dl.saveAs(`/tmp/${dl.suggestedFilename()}`)
const wb = new ExcelJS.Workbook()
await wb.xlsx.readFile(`/tmp/${dl.suggestedFilename()}`)
const ws = wb.worksheets[0]
const cells = []; ws.eachRow((r) => cells.push(r.values.slice(1).map((v) => v ?? '').join('|')))
const all = cells.join('\n')
for (const must of ['[TEST] CÔNG TY TNHH VẬN TẢI MẪU', 'MST: 0312345678', `Số: ${code}`, 'BẢNG BÁO GIÁ VẬN CHUYỂN', `Kính gửi: ${CUST}`,
  `Tên công ty: [TEST] CÔNG TY TNHH BG ${uniq}`, 'Người liên hệ: Chị Lan · 0912000111', 'STT|Tuyến (lấy → giao)|Loại xe|Đơn giá|PT xăng dầu (*)|PT hạ trái tuyến /chuyến|PT kiểm hoá /lần|Neo xe /ngày|Nâng hạ /lần',
  `1|${FROM} → ${TO}|40HC|4,500,000|5% đơn giá|500,000|—|—|—`, `2|${FROM} → ${TO2}|40HC|3,900,000|—|—|—|—|300,000`,
  '• Giá chưa gồm VAT 8%.', '• (*) Phụ thu xăng dầu', 'NGƯỜI LẬP']) if (!all.includes(must)) fail(`Excel missing "${must}":\n${all}`)
if (/3[.,]800[.,]000|700[.,]000|bí mật|Giá mua|Lãi/.test(all)) fail('Excel leaks internal data')
if (ws.pageSetup.orientation !== 'landscape') fail('Excel not landscape')
const pr = await p.context().newPage()
await pr.goto(`${BASE}/print/quote/${qrow.id}`)
const sheet = pr.getByTestId('quote-print')
await sheet.getByText('BẢNG BÁO GIÁ VẬN CHUYỂN').waitFor()
const ptext = await sheet.innerText()
for (const must of [code, CUST, '4,500,000', '5% đơn giá', '300,000', 'Người liên hệ: Chị Lan · 0912000111', 'Thanh toán 30 ngày', 'XÁC NHẬN CỦA KHÁCH HÀNG'])
  if (!ptext.includes(must)) fail(`print missing ${must}`)
if (/3[.,]800[.,]000|700[.,]000|bí mật|Giá mua/.test(ptext)) fail('print leaks internal data')
if (await pr.locator('.sidebar, nav').count()) fail('print page shows the app menu')
await pr.emulateMedia({ media: 'print' })
if (await pr.getByRole('button', { name: 'In / Lưu PDF' }).isVisible()) fail('print button visible when printing')
await pr.emulateMedia({ media: 'screen' })
await pr.screenshot({ path: `${SHOTS}/2-ban-in.png`, fullPage: true })
await pr.close()
ok('Đã gửi khách; Excel khổ ngang + trang In/PDF đúng mẫu (thông tin công ty, người liên hệ, phụ thu từng cột, điều kiện), KHÔNG có giá mua / lãi / ghi chú nội bộ')

// ---------- 3. Staff without buy-price access: can edit the quotation but sees no buy price / margin; viewer read-only
const s = await open(1366, STAFF)
await s.goto(`${BASE}/quotations`)
await s.getByRole('button', { name: 'Báo giá cho khách' }).click()
await s.getByTestId('quote-table').locator('tr', { hasText: code }).click()
const sed = s.getByTestId('quote-editor')
await sed.getByLabel('Đơn giá 1', { exact: true }).waitFor()
if (await sed.getByTestId('buy-price').count() || await sed.getByText('Giá mua rẻ nhất').count()) fail('staff sees buy price')
if (await s.getByRole('button', { name: 'Thông tin in' }).count()) fail('staff sees print info button')
await sed.getByLabel('Đơn giá 2', { exact: true }).fill('3950000')
await sed.getByRole('button', { name: 'Lưu', exact: true }).click()
await s.getByText('Đã lưu phiếu báo giá.').waitFor()
const [ql2] = await api(`/customer_quote_lines?quote_id=eq.${qrow.id}&seq=eq.2`)
if (Number(ql2.price) !== 3950000) fail('staff edit not saved')
const v = await open(1366, VIEWER)
await v.goto(`${BASE}/quotations`)
await v.getByRole('button', { name: 'Báo giá cho khách' }).click()
if (await v.getByRole('button', { name: 'Lập báo giá' }).count()) fail('viewer can create')
await v.getByTestId('quote-table').locator('tr', { hasText: code }).click()
if (!(await v.getByTestId('quote-editor').getByLabel('Đơn giá 1', { exact: true }).isDisabled())) fail('viewer can type')
if (await v.getByRole('button', { name: 'Huỷ phiếu' }).count()) fail('viewer can cancel')
ok('nhân viên chưa được xem giá mua: sửa được phiếu, không thấy giá mua / lãi / nút Thông tin in; "chỉ xem": xem được, không sửa, không huỷ')

// ---------- 4. Copy, stale edit conflict, cancel with reason
await p.reload()
await p.getByRole('button', { name: 'Báo giá cho khách' }).click()
await p.getByTestId('quote-table').locator('tr', { hasText: code }).click()
await p.getByRole('button', { name: 'Sao chép phiếu' }).click()
await p.getByRole('heading', { name: 'Phiếu báo giá mới' }).waitFor()
if ((await p.getByLabel('Đơn giá 2', { exact: true }).inputValue()) !== '3,950,000') fail('copy lines')
await p.getByRole('button', { name: 'Lập phiếu' }).click()
const t2 = p.getByRole('heading', { name: /^Báo giá BG-/ })
await t2.waitFor()
const code2 = (await t2.innerText()).match(/BG-\d{4}-\d{4}/)[0]
if (code2 === code) fail('copy got same code')
const [c2] = await api(`/customer_quotes?quote_code=eq.${code2}&org_id=eq.${org}`)
if (c2.copied_from !== qrow.id || c2.status !== 'draft') fail(`copy row ${JSON.stringify(c2)}`)
await p.getByRole('button', { name: 'Huỷ phiếu' }).click()
const cd = p.getByRole('dialog').filter({ hasText: 'Huỷ phiếu báo giá?' })
await cd.getByLabel('Lý do').fill('[TEST] khách đổi tuyến')
await cd.getByRole('button', { name: 'Huỷ phiếu', exact: true }).click()
await p.getByTestId('quote-editor').getByTestId('quote-state').getByText('Đã huỷ').waitFor()
if (!(await p.getByLabel('Đơn giá 1', { exact: true }).isDisabled())) fail('cancelled quote still editable')
if (await p.getByRole('button', { name: 'Lưu', exact: true }).count()) fail('save on cancelled quote')
await p.getByRole('button', { name: 'Danh sách phiếu' }).click()
await p.getByLabel('Tìm báo giá').fill(uniq)
await p.getByTestId('quote-table').locator('tr', { hasText: code2 }).getByText('Đã huỷ').waitFor()
await p.getByTestId('quote-table').locator('tr', { hasText: code }).getByText('Đã gửi').waitFor()
await p.screenshot({ path: `${SHOTS}/3-danh-sach.png` })
ok(`Sao chép phiếu → ${code2} (nháp, giữ tuyến + giá); Huỷ phiếu có lý do → khoá, không sửa; danh sách hiện trạng thái`)

// ---------- 5. Phone width
const m = await open(390)
await m.goto(`${BASE}/quotations`)
await m.getByRole('button', { name: 'Báo giá cho khách' }).click()
await m.getByTestId('quote-table').locator('tr', { hasText: code }).click()
await m.getByTestId('quote-lines').waitFor()
if (await overflow(m) > 1) fail(`390px overflow ${await overflow(m)}`)
await m.screenshot({ path: `${SHOTS}/4-dien-thoai.png` })
ok('điện thoại 390 px: phiếu báo giá không tràn ngang (bảng tuyến cuộn trong khung)')

await browser.close()
console.log(`\nPHASE 3B E2E PASS (${step} bước). Ảnh: ${SHOTS}/`)
