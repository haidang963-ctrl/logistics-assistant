// Phase 3A e2e: Giá nhà vận tải (5 surcharge columns, several routes at once, versions, cancel), Tra giá (cheapest first),
// buy prices only for the owner + members the owner allows (DB-enforced). Local test DB only, "[TEST]" data.
// Usage: node e2e/phase3a.mjs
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
const SHOTS = process.env.SHOTS ?? 'e2e/screenshots/phase3a'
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
const FROM = `[TEST] KCN A ${uniq}`, TO = `[TEST] Cảng B ${uniq}`, TO2 = `[TEST] ICD C ${uniq}`
const SUP = `[TEST] NVT Một ${uniq}`, SUP2 = `[TEST] NVT Hai ${uniq}`
sql(`delete from public.buy_price_viewers where org_id = '${org}' and user_id in ('${STAFF.id}', '${VIEWER.id}')`)

// ---------- 1. Owner adds 2 routes of one supplier in one go, with surcharge columns
let p = await open(1366)
await p.goto(`${BASE}/quotations`)
await p.getByRole('button', { name: 'Giá nhà vận tải' }).click()
await p.getByRole('button', { name: 'Thêm giá NVT' }).click()
const d = dialog(p)
await d.getByRole('combobox', { name: /^Nhà vận tải/ }).fill(SUP)
await d.getByRole('button', { name: 'Thêm tuyến' }).click()
const lines = d.getByTestId('rate-line')
if ((await lines.count()) !== 2) fail('2 route lines expected')
const fillLine = async (i, to, price, extra = {}) => {
  const l = lines.nth(i)
  await l.getByLabel('Điểm lấy hàng', { exact: true }).fill(FROM)
  await l.getByLabel('Điểm giao hàng', { exact: true }).fill(to)
  await l.getByLabel('Loại xe/cont', { exact: true }).fill("40'")
  await l.getByLabel('Đơn giá', { exact: true }).fill(price)
  for (const [k, v] of Object.entries(extra)) { await l.getByLabel(k, { exact: true }).fill(''); await l.getByLabel(k, { exact: true }).fill(v) }
}
await fillLine(0, TO, '4500000', { 'PT xăng dầu': '5', 'PT hạ trái tuyến': '300000', 'PT kiểm hoá': '250000', 'Neo xe': '500000', 'Nâng hạ': '150000' })
if ((await lines.nth(0).getByLabel('Đơn giá', { exact: true }).inputValue()) !== '4.500.000') fail('money input format')
await fillLine(1, TO2, '3800000')
await save(p)
const mine = await api(`/supplier_rates?supplier_name=eq.${encodeURIComponent(SUP)}&order=route_to`)
if (mine.length !== 2) fail(`2 rates expected, got ${mine.length}`)
const r1 = mine.find((r) => r.route_to === TO)
if (Number(r1.base_price) !== 4500000 || Number(r1.fuel_pct) !== 5 || Number(r1.off_route_charge) !== 300000 || Number(r1.inspection_charge) !== 250000
  || Number(r1.waiting_charge) !== 500000 || Number(r1.loading_charge) !== 150000 || r1.version_no !== 1 || !r1.is_current) fail(`rate 1 ${JSON.stringify(r1)}`)
await p.getByLabel('Tìm giá').fill(uniq)
const table = p.getByTestId('rate-table')
await table.locator('tbody tr').nth(1).waitFor()
const hdr = (await table.locator('thead th').allInnerTexts()).map((t) => t.split('\n')[0]).join('|')
if (!hdr.toUpperCase().includes('ĐƠN GIÁ|PT XĂNG DẦU|PT HẠ TRÁI TUYẾN|PT KIỂM HOÁ|NEO XE|NÂNG HẠ')) fail(`columns ${hdr}`)
await table.locator('tr', { hasText: TO }).getByText('4.500.000').waitFor()
await table.locator('tr', { hasText: TO }).getByText('300.000').waitFor()
await p.screenshot({ path: `${SHOTS}/1-gia-nvt.png` })
ok('chủ thêm 2 tuyến của 1 NVT cùng lúc; mỗi phụ thu 1 cột (xăng dầu %, hạ trái tuyến, kiểm hoá, neo xe, nâng hạ); số tiền 4.500.000')

// ---------- 2. Tra giá: cheaper supplier first
await rpc('save_supplier_rate', { p_org: org, p_group: null, p_expected_version: null, p_rate: { supplier_name: SUP2, route_from: FROM,
  route_to: TO, vehicle_type: "40'", base_price: 4200000, vat_included: false } })
await p.reload()
await p.getByRole('button', { name: 'Tra giá' }).click()
await p.getByLabel('Điểm lấy hàng', { exact: true }).fill(FROM)
await p.getByLabel('Điểm giao hàng', { exact: true }).fill(TO)
await p.getByLabel('Loại xe/cont', { exact: true }).fill("40'")
await p.getByTestId('lookup-best').getByText('4.200.000').waitFor()
const lrows = p.getByTestId('lookup-table').locator('tbody tr')
if ((await lrows.count()) !== 2) fail(`lookup rows ${await lrows.count()}`)
if (!(await lrows.nth(0).innerText()).includes(SUP2) || !(await lrows.nth(0).innerText()).includes('Rẻ nhất')) fail('cheapest first')
await p.getByLabel('Điểm giao hàng', { exact: true }).fill(`[TEST] Nơi khác ${uniq}`)
await p.getByText(/Chưa có giá đúng tuyến – tuyến gần giống \(\d+\)/).waitFor()
await p.screenshot({ path: `${SHOTS}/2-tra-gia.png` })
ok('Tra giá: NVT rẻ nhất lên đầu (4.200.000, nhãn "Rẻ nhất"); tuyến chưa có giá → gợi ý tuyến gần giống')

// ---------- 3. Cập nhật giá → new version, old one kept in history; Huỷ giá with reason
await p.getByRole('button', { name: 'Giá nhà vận tải' }).click()
await p.getByLabel('Tìm giá').fill(uniq)
await p.getByTestId('rate-table').locator('tr', { hasText: SUP }).filter({ hasText: TO2 }).click()
await dialog(p).getByRole('button', { name: 'Cập nhật giá' }).click()
const ed = p.getByRole('dialog').filter({ hasText: 'Cập nhật giá ·' })
if ((await ed.getByTestId('rate-line').count()) !== 1) fail('update dialog: one line')
await ed.getByLabel('Đơn giá', { exact: true }).fill('3900000')
await ed.getByRole('button', { name: 'Lưu', exact: true }).click()
await ed.waitFor({ state: 'detached' })
const grp = await api(`/supplier_rates?supplier_name=eq.${encodeURIComponent(SUP)}&route_to=eq.${encodeURIComponent(TO2)}&order=version_no`)
if (grp.length !== 2 || grp[0].is_current || !grp[1].is_current || Number(grp[1].base_price) !== 3900000 || grp[1].version_no !== 2
  || grp[0].rate_group_id !== grp[1].rate_group_id) fail(`versions ${JSON.stringify(grp.map((g) => [g.version_no, g.is_current, g.base_price]))}`)
const still = p.getByRole('dialog')
if (await still.count()) await still.getByRole('button', { name: 'Đóng' }).click().catch(() => {})
await p.getByTestId('rate-table').locator('tr', { hasText: TO2 }).getByText('3.900.000').waitFor()
await p.getByTestId('rate-table').locator('tr', { hasText: TO2 }).click()
await dialog(p).getByTestId('rate-history').getByText('3.800.000').waitFor()
await dialog(p).getByRole('button', { name: 'Huỷ giá' }).click()
const cd = p.getByRole('dialog').filter({ hasText: 'Huỷ giá này?' })
await cd.getByLabel('Lý do').fill('[TEST] NVT ngưng tuyến')
await cd.getByRole('button', { name: 'Huỷ giá', exact: true }).click()
await cd.waitFor({ state: 'detached' })
const [cur] = await api(`/supplier_rates?rate_group_id=eq.${grp[0].rate_group_id}&is_current=is.true`)
if (!cur.cancelled || cur.cancel_reason !== '[TEST] NVT ngưng tuyến') fail(`cancel ${JSON.stringify(cur)}`)
await p.keyboard.press('Escape').catch(() => {})
await p.goto(`${BASE}/quotations`)
await p.getByRole('button', { name: 'Tra giá' }).click()
await p.getByLabel('Điểm lấy hàng', { exact: true }).fill(FROM)
await p.getByLabel('Điểm giao hàng', { exact: true }).fill(TO2)
await p.getByText(/Chưa có giá đúng tuyến/).waitFor()
ok('Cập nhật giá tạo phiên bản 2 (giá cũ 3.800.000 vẫn trong lịch sử); Huỷ giá có lý do → không còn ở Tra giá')

// ---------- 4. Staff without permission: no buy prices (screen + API); owner turns it on in "Quyền xem giá mua"
const s = await open(1366, STAFF)
await s.goto(`${BASE}/quotations`)
await s.getByText('Bạn chưa được xem giá mua').waitFor()
if (await s.getByRole('button', { name: 'Quyền xem giá mua' }).count()) fail('staff must not see the access tab')
if ((await api(`/supplier_rates?org_id=eq.${org}`, {}, STAFF)).length) fail('staff reads supplier_rates via API')
let blocked = false
try { await rpc('save_supplier_rate', { p_org: org, p_group: null, p_expected_version: null, p_rate: { supplier_name: 'X', base_price: 1 } }, STAFF) } catch { blocked = true }
if (!blocked) fail('staff saved a price without permission')
blocked = false
try { await rpc('set_buy_price_viewer', { p_org: org, p_user: STAFF.id, p_allow: true }, STAFF) } catch { blocked = true }
if (!blocked) fail('staff granted itself access')
await p.getByRole('button', { name: 'Quyền xem giá mua' }).click()
await p.getByLabel('Cho Nhân viên (test) xem giá mua').check()
await p.getByText('Đã cho Nhân viên (test) xem giá mua.').waitFor()
if (!(await p.getByLabel('Cho Nhân viên (test) xem giá mua').isChecked())) fail('access checkbox')
await p.screenshot({ path: `${SHOTS}/3-quyen-xem-gia.png` })
await s.reload()
await s.getByRole('button', { name: 'Giá nhà vận tải' }).click()
await s.getByLabel('Tìm giá').fill(uniq)
await s.getByTestId('rate-table').getByText('4.500.000').waitFor()
if (!(await api(`/supplier_rates?org_id=eq.${org}&supplier_name=eq.${encodeURIComponent(SUP)}`, {}, STAFF)).length) fail('allowed staff API read')
const v = await open(1366, VIEWER)
await v.goto(`${BASE}/quotations`)
await v.getByText('Bạn chưa được xem giá mua').waitFor()
if ((await api(`/supplier_rates?org_id=eq.${org}`, {}, VIEWER)).length) fail('viewer reads supplier_rates')
await p.getByLabel('Cho Nhân viên (test) xem giá mua').uncheck()
await p.getByText('Đã tắt quyền xem giá mua của Nhân viên (test).').waitFor()
if ((await api(`/supplier_rates?org_id=eq.${org}`, {}, STAFF)).length) fail('staff still reads after access removed')
ok('nhân viên chưa được phép: không thấy giá (màn hình + API), không tự lưu giá / tự cấp quyền; chủ bật → thấy; tắt → hết thấy; "chỉ xem" không thấy')

// ---------- 5. Phone width: no horizontal overflow
const m = await open(390)
await m.goto(`${BASE}/quotations`)
await m.getByRole('button', { name: 'Giá nhà vận tải' }).click()
await m.getByLabel('Tìm giá').fill(uniq)
await m.getByTestId('rate-table').waitFor()
if (await overflow(m) > 1) fail(`390px overflow ${await overflow(m)}`)
await m.getByRole('button', { name: 'Thêm giá NVT' }).click()
await dialog(m).getByTestId('rate-line').waitFor()
if (await overflow(m) > 1) fail('390px dialog overflow')
await m.screenshot({ path: `${SHOTS}/4-dien-thoai.png` })
ok('điện thoại 390 px: bảng giá cuộn trong khung, form thêm giá không tràn ngang')

await browser.close()
console.log(`\nPHASE 3A E2E PASS (${step} bước). Ảnh: ${SHOTS}/`)
