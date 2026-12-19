// Phase 3C e2e: giá bán / giá mua theo xe/cont trên booking, gợi ý giá ở form booking, giá mua theo lần điều xe Brotex,
// chỉ người được xem giá mua thấy giá mua / lãi. Local test DB only, "[TEST]" data.
// Usage: node e2e/phase3c.mjs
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
const SHOTS = process.env.SHOTS ?? 'e2e/screenshots/phase3c'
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
const FROM = `[TEST] KCN P ${uniq}`, TO = `[TEST] Cảng P ${uniq}`, CUST = `[TEST] Khách 3C ${uniq}`, BRX = `[TEST] BROTEX 3C ${uniq}`
sql(`delete from public.buy_price_viewers where org_id = '${org}' and user_id in ('${STAFF.id}', '${VIEWER.id}')`)
await rpc('save_supplier_rate', { p_org: org, p_group: null, p_expected_version: null, p_rate: { supplier_name: `[TEST] NVT rẻ ${uniq}`,
  route_from: FROM, route_to: TO, vehicle_type: '40HC', base_price: 3800000 } })
const q = await rpc('save_customer_quote', { p_org: org, p_id: null, p_expected_version: null, p_quote: { customer_name: CUST },
  p_lines: [{ route_from: FROM, route_to: TO, vehicle_type: '40HC', price: 4500000 }] })
await rpc('set_customer_quote_status', { p_id: q.id, p_expected_version: q.version, p_status: 'accepted' })
const mk = (customer, conts) => rpc('save_booking', { p_org: org,
  p_booking: { transport_type: 'Domestic', customer_name: customer, vehicle_type: '40HC', unit_count: conts.length, status: 'Confirmed',
    pickup_location: FROM, delivery_location: TO, supplier_name: `[TEST] NVT ${uniq}` },
  p_units: conts.map((c) => ({ vehicle_type: '40HC', container_no: c })), p_new_master: [{ kind: 'customer', name: customer }] })
const bk = await mk(CUST, [`PRCU${uniq}1`])
const bx = await mk(BRX, [`PRXU${uniq}1`])
sql(`update public.customers set flow = 'brotex_cotton' where org_id = '${org}' and name = '${BRX}';`)
const [bxUnit] = await api(`/booking_units?booking_id=eq.${bx.id}`)
const pack = await rpc('add_trip', { p_unit: bxUnit.id, p_purpose: 'pack', p_trip_at: new Date().toISOString(), p_supplier_name: '[TEST] NVT Đóng',
  p_driver_name: '[TEST] TX Đóng', p_driver_phone: null, p_truck_plate: null })
await rpc('add_trip', { p_unit: bxUnit.id, p_purpose: 'deliver', p_trip_at: new Date(Date.now() + 864e5).toISOString(), p_supplier_name: '[TEST] NVT Giao',
  p_driver_name: '[TEST] TX Giao', p_driver_phone: null, p_truck_plate: null })

// ---------- 1. Booking form: suggestion line (quoted price + cheapest carrier price), nothing filled automatically
let p = await open(1366)
await p.goto(`${BASE}/bookings/${bk.id}/edit`)
const hint = p.getByTestId('price-hint')
await hint.getByText('4.500.000').waitFor()
const ht = await hint.innerText()
if (!ht.includes(q.quote_code) || !ht.includes('khách đã đồng ý') || !ht.includes('3.800.000') || !ht.includes('700.000')) fail(`hint ${ht}`)
await p.screenshot({ path: `${SHOTS}/1-goi-y-form.png` })
ok(`form booking gợi ý: "Giá đã báo khách 4.500.000 (${q.quote_code}, khách đã đồng ý) · Giá NVT rẻ nhất 3.800.000 · Lãi 700.000"`)

// ---------- 2. Owner: Cập nhật xe → Lấy theo báo giá + Giá NVT rẻ nhất → saved; detail shows Giá bán / Giá mua / Lãi
await p.goto(`${BASE}/bookings/${bk.id}`)
await p.getByRole('button', { name: 'Cập nhật xe 1' }).click()
const d = dialog(p)
await d.getByTestId('unit-prices').waitFor()
await d.getByRole('button', { name: 'Lấy theo báo giá' }).click()
await d.getByText(`Theo ${q.quote_code}`).waitFor()
if ((await d.getByLabel('Giá bán', { exact: true }).inputValue()) !== '4.500.000') fail('sell from quote')
await d.getByRole('button', { name: 'Giá NVT rẻ nhất' }).click()
await d.getByText('Lãi dự kiến: 700.000').waitFor()
await p.screenshot({ path: `${SHOTS}/2-cap-nhat-gia.png` })
await save(p)
await p.getByTestId('unit-sell').getByText('4.500.000').waitFor()
await p.getByTestId('unit-buy').getByText('3.800.000').waitFor()
await p.getByTestId('unit-profit').getByText('700.000').waitFor()
const [u1] = await api(`/booking_units?booking_id=eq.${bk.id}&select=id,sell_price`)
const [bp] = await api(`/unit_buy_prices?unit_id=eq.${u1.id}`)
if (Number(u1.sell_price) !== 4500000 || Number(bp.buy_price) !== 3800000 || bp.trip_id !== null) fail(`saved ${JSON.stringify([u1, bp])}`)
ok('chủ: Cập nhật xe → "Lấy theo báo giá" (4.500.000) + "Giá NVT rẻ nhất" (3.800.000), lãi 700.000; booking hiện Giá bán / Giá mua / Lãi')

// ---------- 3. Brotex: buy price per trip (Đóng hàng / Giao hàng)
await p.goto(`${BASE}/bookings/${bx.id}`)
await p.getByRole('button', { name: 'Cập nhật xe 1' }).click()
const bd = dialog(p)
await bd.getByLabel('Giá mua Đóng hàng').fill('1500000')
await bd.getByLabel('Giá mua Giao hàng').fill('2000000')
await bd.getByLabel('Giá bán', { exact: true }).fill('4200000')
await bd.getByText('Lãi dự kiến: 700.000').waitFor()
await save(p)
await p.getByTestId('unit-buy').getByText('3.500.000').waitFor()
const bps = await api(`/unit_buy_prices?unit_id=eq.${bxUnit.id}&order=buy_price`)
if (bps.length !== 2 || bps[0].trip_id !== pack.id || Number(bps[1].buy_price) !== 2000000) fail(`brotex buy ${JSON.stringify(bps)}`)
ok('Brotex: giá mua riêng cho lần Đóng hàng (1.500.000) và lần Giao hàng (2.000.000); giá mua cont = 3.500.000, lãi 700.000')

// ---------- 4. Staff without access: no buy price anywhere, sell price editable; viewer sees sell price only
const s = await open(1366, STAFF)
await s.goto(`${BASE}/bookings/${bk.id}`)
await s.getByTestId('unit-sell').waitFor()
if (await s.getByTestId('unit-buy').count() || await s.getByTestId('unit-profit').count()) fail('staff sees buy / profit')
await s.getByRole('button', { name: 'Cập nhật xe 1' }).click()
const sd = dialog(s)
await sd.getByLabel('Giá bán', { exact: true }).waitFor()
if (await sd.getByLabel('Giá mua', { exact: true }).count()) fail('staff sees buy input')
await sd.getByLabel('Giá bán', { exact: true }).fill('4600000')
await save(s)
await s.getByTestId('unit-sell').getByText('4.600.000').waitFor()
const hist = await api(`/audit_logs?table_name=eq.unit_buy_prices&org_id=eq.${org}`, {}, STAFF)
if (hist.length) fail('staff reads buy-price history')
await s.goto(`${BASE}/bookings/${bk.id}/edit`)
await s.getByTestId('price-hint').getByText('4.500.000').waitFor()
if ((await s.getByTestId('price-hint').innerText()).includes('NVT')) fail('staff hint shows carrier price')
const v = await open(1366, VIEWER)
await v.goto(`${BASE}/bookings/${bk.id}`)
await v.getByTestId('unit-sell').getByText('4.600.000').waitFor()
if (await v.getByTestId('unit-buy').count()) fail('viewer sees buy')
ok('nhân viên chưa được phép: sửa giá bán, không thấy giá mua / lãi / lịch sử giá mua, gợi ý chỉ có giá đã báo khách; chỉ xem: thấy giá bán')

// ---------- 5. Phone width
const m = await open(390)
await m.goto(`${BASE}/bookings/${bx.id}`)
await m.getByRole('button', { name: 'Cập nhật xe 1' }).click()
await dialog(m).getByTestId('unit-prices').waitFor()
if (await overflow(m) > 1) fail('390px overflow')
await m.screenshot({ path: `${SHOTS}/3-dien-thoai.png` })
ok('điện thoại 390 px: phần Giá trong Cập nhật xe không tràn ngang')

await browser.close()
console.log(`\nPHASE 3C E2E PASS (${step} bước). Ảnh: ${SHOTS}/`)
