// Brotex e2e: container stages, dispatch trips (add / change driver / cancel), anchor days, Gói 1 (packing area +
// inspection, list filters, one-sheet booking Excel). Real app in Chrome with the browser set to US / Japan time and English locale,
// against local PostgreSQL + PostgREST with migration 0005. All data is "[TEST]" and only in the local test DB.
// Usage: node e2e/brotex.mjs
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
const SHOTS = process.env.SHOTS ?? 'e2e/screenshots/brotex'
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

// ---------- Test data: one Brotex booking (2 containers), one normal domestic booking
const [{ org_id: org }] = await api('/organization_members?select=org_id&user_id=eq.' + OWNER.id)
const uniq = Date.now().toString().slice(-5)
const H = 3600e3
const vnDate = (ms) => new Date(ms + 7 * H).toISOString().slice(0, 10)
const today = vnDate(Date.now())
const brxName = `[TEST] BROTEX KCN PHƯỚC ĐÔNG ${uniq}`
const normalName = `[TEST] Khách thường ${uniq}`
const mk = (customer, conts) => rpc('save_booking', { p_org: org,
  p_booking: { transport_type: 'Domestic', customer_name: customer, booking_date: today, vehicle_type: '40HC', unit_count: conts.length,
    status: 'Confirmed', pickup_location: '[TEST] KCN Phước Đông', delivery_location: '[TEST] Cảng Cát Lái', supplier_name: `[TEST] NVT ${uniq}` },
  p_units: conts.map((c, i) => ({ vehicle_type: '40HC', container_no: c, seal_no: `SL${uniq}${i + 1}` })),
  p_new_master: [{ kind: 'customer', name: customer }] })
const brx = await mk(brxName, [`BRXU${uniq}1`, `BRXU${uniq}2`])
const normal = await mk(normalName, [`NRMU${uniq}1`])
// Flag the customer as Brotex the same way it is done on DEV: by SQL
sql(`update public.customers set flow = 'brotex_cotton' where org_id = '${org}' and name = '${brxName}';`)
const units = await api(`/booking_units?booking_id=eq.${brx.id}&order=seq`)
const [nUnit] = await api(`/booking_units?booking_id=eq.${normal.id}`)
const normalBefore = JSON.stringify(nUnit)
ok(`dữ liệu [TEST]: booking Brotex ${brx.booking_code} (2 container), booking thường ${normal.booking_code}`)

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
const card = (page, cont) => page.getByTestId('brx-card').filter({ hasText: cont })
async function typeDT(scope, label, dmy, hm) {
  await scope.getByLabel(`${label} - ngày`, { exact: true }).fill('')
  await scope.getByLabel(`${label} - ngày`, { exact: true }).pressSequentially(dmy.replaceAll('/', ''))
  await scope.getByLabel(`${label} - giờ`, { exact: true }).fill('')
  await scope.getByLabel(`${label} - giờ`, { exact: true }).pressSequentially(hm.replace(':', ''))
}
const dialog = (page) => page.getByRole('dialog')
// Gói 2C: each container has 2 boxes (Đóng hàng / Giao hàng); driver changes are edited inside the box
const box = (c, purpose) => c.getByTestId(`brx-box-${purpose}`)
async function saveBox(bx) {
  await bx.locator('form').getByRole('button', { name: 'Lưu', exact: true }).click()
  await bx.locator('form').waitFor({ state: 'detached' })
}
async function save(page) {
  await dialog(page).getByRole('button', { name: 'Lưu', exact: true }).click()
  await dialog(page).waitFor({ state: 'detached' })
}
async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
}

// ---------- 1. Laptop 1366, browser in New York time
const p = await open(1366)
await p.goto(`${BASE}/bookings/${brx.id}`)
await p.getByTestId('brx-card').first().waitFor()
if ((await p.getByTestId('brx-card').count()) !== 2) fail('expected 2 Brotex container cards')
const c1 = card(p, `BRXU${uniq}1`), c2 = card(p, `BRXU${uniq}2`)
if (!(await c1.innerText()).includes(`BRXU${uniq}1 · Seal SL${uniq}1 · 40HC`)) fail('header "số cont · seal · loại" missing')
if ((await c1.getByTestId('brx-stage').innerText()) !== 'Chờ đóng hàng') fail('initial stage should be Chờ đóng hàng')
if (await c1.getByTestId('brx-anchor').count()) fail('no anchor days before packing')
ok('chi tiết booking Brotex: 2 thẻ container, tiêu đề số cont · seal · loại, "Chờ đóng hàng", chưa có ngày neo')

// Trip 1: packing, prefilled with the booking supplier
const pack1 = box(c1, 'pack')
if ((await pack1.getByTestId('brx-driver').innerText()) !== 'Chưa điều xe' || (await box(c1, 'deliver').getByTestId('brx-driver').innerText()) !== 'Chưa điều xe') fail('2 empty boxes expected')
if (await c1.getByText(/Lần \d/).count()) fail('no trip numbers on screen')
await pack1.getByRole('button', { name: 'Điều xe đóng hàng' }).click()
let d = pack1.locator('form')
if ((await d.getByLabel('Nhà vận tải').inputValue()) !== `[TEST] NVT ${uniq}`) fail('supplier not prefilled from booking')
await typeDT(d, 'Ngày giờ điều xe', '17/12/2026', '22:00')
await d.getByLabel('Tài xế', { exact: true }).fill('[TEST] Tài xế A')
await d.getByLabel('SĐT tài xế').fill('0900000001')
await d.getByLabel('Biển số xe').fill('51c-111.11')
await saveBox(pack1)
await pack1.getByTestId('brx-driver').getByText('[TEST] Tài xế A').waitFor()
if (!(await pack1.getByTestId('brx-driver').innerText()).includes('51C-111.11')) fail('plate not upper-cased')
ok('ô Đóng hàng / Giao hàng (không số lần): điều xe đóng hàng ngay trong ô, nhà vận tải điền sẵn, biển số tự viết hoa')

// Change driver: lần 1 -> Đã thay, lần 2 active, driver copied onto the container
await pack1.getByRole('button', { name: 'Đổi tài xế' }).click()
d = pack1.locator('form')
await d.getByRole('button', { name: 'Lưu', exact: true }).click()
await d.getByText('Chưa đổi nhà vận tải, tài xế').waitFor()
await d.getByLabel('Tài xế', { exact: true }).fill('[TEST] Tài xế B')
await d.getByLabel('SĐT tài xế').fill('0900000002')
await saveBox(pack1)
await pack1.getByTestId('brx-driver').getByText('[TEST] Tài xế B').waitFor()
if (await pack1.locator('[data-testid=brx-trip]').count()) fail('history must be hidden until "Xem lịch sử"')
await pack1.getByRole('button', { name: 'Xem lịch sử' }).click()
const old1 = pack1.locator('[data-testid=brx-trip][data-state=replaced]')
if (!(await old1.innerText()).includes('[TEST] Tài xế A') || !(await old1.innerText()).includes('đã thay')) fail('replaced trip not kept')
if (!(await c1.innerText()).includes('[TEST] Tài xế B')) fail('driver not copied to container')
ok('đổi tài xế ngay trong ô: tài xế cũ vẫn giữ (sau nút "Xem lịch sử", ghi "đã thay"), tài xế mới hiện trên ô và container')

// Stale "Đổi tài xế/xe": someone else changed it meanwhile
const t2 = (await api(`/unit_trips?unit_id=eq.${units[0].id}&state=eq.active`))[0]
await pack1.getByRole('button', { name: 'Đổi tài xế' }).click()
await rpc('replace_trip', { p_trip: t2.id, p_version: t2.version, p_supplier_name: `[TEST] NVT ${uniq}`, p_driver_name: '[TEST] Tài xế C',
  p_driver_phone: '0900000003', p_truck_plate: '51C-333.33' }, STAFF)
d = pack1.locator('form')
await d.getByLabel('Tài xế', { exact: true }).fill('[TEST] Tài xế X')
await d.getByRole('button', { name: 'Lưu', exact: true }).click()
await d.getByText('Đã có người thay đổi, vui lòng tải lại.').waitFor()
await d.getByRole('button', { name: 'Huỷ', exact: true }).click()
await p.reload()
await pack1.getByTestId('brx-driver').getByText('[TEST] Tài xế C').waitFor()
const active = await api(`/unit_trips?unit_id=eq.${units[0].id}&state=eq.active`)
if (active.length !== 1 || active[0].driver_name !== '[TEST] Tài xế C') fail('stale replace must not create a trip')
ok('hai người cùng đổi tài xế: người sau nhận "Đã có người thay đổi, vui lòng tải lại.", không tạo dòng trùng')

// Stage: Đã đóng hàng asks the packing time, prefilled from the active packing trip (17/12 22:00)
await c1.getByRole('button', { name: 'Đã đóng hàng', exact: true }).click()
d = dialog(p)
if ((await d.getByLabel('Ngày giờ đóng hàng - ngày', { exact: true }).inputValue()) !== '17/12/2026'
    || (await d.getByLabel('Ngày giờ đóng hàng - giờ', { exact: true }).inputValue()) !== '22:00') fail('packing time not prefilled from trip')
await typeDT(d, 'Ngày giờ đóng hàng', '17/12/2026', '23:30')
await save(p)
await c1.getByTestId('brx-stage').getByText('Đã đóng hàng').waitFor()
if ((await c1.getByTestId('brx-packed').innerText()) !== '17/12/2026 23:30') fail('packed time not shown in VN time')
const provisional = Math.max(0, (Date.parse(today) - Date.parse('2026-12-17')) / 864e5 - 1)
if ((await c1.getByTestId('brx-anchor').innerText()) !== `Neo: ${provisional} ngày (tạm tính)`) fail(`provisional anchor should be ${provisional}`)
ok(`Đã đóng hàng: hỏi ngày giờ đóng (điền sẵn từ lần điều xe), hiện 17/12/2026 23:30, "Neo: ${provisional} ngày (tạm tính)"`)

await c1.getByRole('button', { name: 'Đang neo chờ CO', exact: true }).click()
await c1.getByTestId('brx-stage').getByText('Đang neo chờ CO').waitFor()
await c1.getByRole('button', { name: 'Đang giao hàng', exact: true }).click()
await c1.getByTestId('brx-stage').getByText('Đang giao hàng').waitFor()
ok('Đang neo chờ CO, Đang giao hàng: đổi ngay, không hỏi lại ngày')

// Delivery trip, default purpose Giao hàng, supplier from the previous trip
await box(c1, 'deliver').getByRole('button', { name: 'Điều xe giao hàng' }).click()
d = box(c1, 'deliver').locator('form')
await typeDT(d, 'Ngày giờ điều xe', '19/12/2026', '20:00')
await d.getByLabel('Tài xế', { exact: true }).fill('[TEST] Tài xế D')
await saveBox(box(c1, 'deliver'))
await box(c1, 'deliver').getByTestId('brx-driver').getByText('[TEST] Tài xế D').waitFor()

// Delivered: before packing is blocked, then 20/12 00:30 -> 2 days (17 -> 20)
await c1.getByRole('button', { name: 'Đã giao hàng', exact: true }).click()
d = dialog(p)
if ((await d.getByLabel('Ngày giờ giao hàng - ngày', { exact: true }).inputValue()) !== '19/12/2026') fail('delivery time not prefilled from trip')
await typeDT(d, 'Ngày giờ giao hàng', '17/12/2026', '22:00')
await d.getByRole('button', { name: 'Lưu', exact: true }).click()
await d.getByText('Ngày giờ giao hàng không được trước ngày giờ đóng hàng.').waitFor()
await typeDT(d, 'Ngày giờ giao hàng', '20/12/2026', '00:30')
await save(p)
await c1.getByTestId('brx-stage').getByText('Đã giao hàng').waitFor()
if ((await c1.getByTestId('brx-anchor').innerText()) !== 'Neo: 2 ngày') fail('anchor after delivery should be "Neo: 2 ngày"')
if ((await c1.getByTestId('brx-delivered').innerText()) !== '20/12/2026 00:30') fail('delivered time')
ok('Đã giao hàng: giao trước đóng bị chặn; 17/12 23:30 → 20/12 00:30 = "Neo: 2 ngày" (đã chốt)')

// Edit dates later: 17/12 23:30 -> 18/12 00:30 VN = 0 days; then back
await c1.getByRole('button', { name: 'Sửa ngày' }).click()
d = dialog(p)
await typeDT(d, 'Ngày giờ giao hàng', '18/12/2026', '00:30')
await save(p)
await c1.getByTestId('brx-delivered').getByText('18/12/2026 00:30').waitFor()
if ((await c1.getByTestId('brx-anchor').innerText()) !== 'Neo: 0 ngày') fail('23:30 -> 00:30 next day should be 0')
await c1.getByRole('button', { name: 'Sửa ngày' }).click()
await typeDT(dialog(p), 'Ngày giờ giao hàng', '20/12/2026', '00:30')
await save(p)
await c1.getByTestId('brx-anchor').getByText('Neo: 2 ngày').waitFor()
ok('Sửa ngày: 17/12 23:30 → 18/12 00:30 giờ VN = 0 ngày, sửa lại 20/12 = 2 ngày (tính lại tự động)')

// Container 2: packing trip, a delivery trip cancelled with a reason, a new delivery trip; back to Chờ đóng hàng clears times
const pack2 = box(c2, 'pack'), del2 = box(c2, 'deliver')
await pack2.getByRole('button', { name: 'Điều xe đóng hàng' }).click()
await typeDT(pack2.locator('form'), 'Ngày giờ điều xe', '18/12/2026', '07:00')
await pack2.locator('form').getByLabel('Tài xế', { exact: true }).fill('[TEST] Tài xế E')
await saveBox(pack2)
await c2.getByRole('button', { name: 'Đã đóng hàng', exact: true }).click()
await typeDT(dialog(p), 'Ngày giờ đóng hàng', '18/12/2026', '09:00')
await save(p)
await del2.getByRole('button', { name: 'Điều xe giao hàng' }).click()
await typeDT(del2.locator('form'), 'Ngày giờ điều xe', '21/12/2026', '08:00')
await del2.locator('form').getByLabel('Tài xế', { exact: true }).fill('[TEST] Tài xế F')
await saveBox(del2)
await del2.getByRole('button', { name: 'Huỷ chuyến' }).click()
await dialog(p).getByLabel('Lý do huỷ').fill('[TEST] Xe hỏng')
await dialog(p).getByRole('button', { name: 'Huỷ chuyến' }).click()
await dialog(p).waitFor({ state: 'detached' })
await del2.getByRole('button', { name: 'Điều xe giao hàng' }).click()
await typeDT(del2.locator('form'), 'Ngày giờ điều xe', '21/12/2026', '10:00')
await del2.locator('form').getByLabel('Tài xế', { exact: true }).fill('[TEST] Tài xế G')
await saveBox(del2)
await del2.getByTestId('brx-driver').getByText('[TEST] Tài xế G').waitFor()
await del2.getByRole('button', { name: 'Xem lịch sử' }).click()
const cancelled = del2.locator('[data-testid=brx-trip][data-state=cancelled]')
if (!(await cancelled.innerText()).includes('Lý do huỷ: [TEST] Xe hỏng')) fail('cancel reason not kept')
await c2.getByRole('button', { name: 'Chờ đóng hàng', exact: true }).click()
await dialog(p).getByText('Ngày giờ đóng hàng sẽ được xoá').waitFor()
await save(p)
await c2.getByTestId('brx-stage').getByText('Chờ đóng hàng').waitFor()
if ((await c2.getByTestId('brx-packed').innerText()) !== '—' || await c2.getByTestId('brx-anchor').count()) fail('Chờ đóng hàng should clear packing')
await c2.getByRole('button', { name: 'Đã đóng hàng', exact: true }).click()
await typeDT(dialog(p), 'Ngày giờ đóng hàng', '18/12/2026', '09:00')
await save(p)
ok('container 2: 3 lần điều xe (1 huỷ có lý do, vẫn giữ); về "Chờ đóng hàng" cảnh báo + xoá ngày đóng; đủ 5 trạng thái đã dùng')

// History: Vietnamese labels for the new fields
const hist = await p.locator('table.history').innerText()
for (const s of ['Trạng thái container', 'Ngày giờ đóng hàng', 'Ngày giờ giao hàng', 'Đang neo chờ CO', '20/12/2026 00:30'])
  if (!hist.includes(s)) fail(`history missing "${s}"`)
if (/waiting_|cont_stage|packed_at/.test(hist)) fail('history shows raw field names')
ok('lịch sử cập nhật: "Trạng thái container", "Ngày giờ đóng/giao hàng" bằng tiếng Việt, giờ VN')
await p.screenshot({ path: `${SHOTS}/detail-1366.png`, fullPage: true })

// DB agrees: 3 trips per container, one replaced (cont 1 has 2 replaced because of the conflict test)
const trips = await api(`/unit_trips?booking_id=eq.${brx.id}&order=unit_id,trip_no`)
const per = (u) => trips.filter((t) => t.unit_id === u.id)
if (per(units[0]).length !== 4 || per(units[1]).length !== 3) fail(`trip counts ${per(units[0]).length}/${per(units[1]).length}`)
const view = await api(`/brotex_containers_v?booking_id=eq.${brx.id}&order=seq`)
if (view[0].anchor_days !== 2 || view[0].anchor_provisional || view[0].stage !== 'delivered') fail('view cont 1')
ok(`database khớp màn hình: cont 1 có ${per(units[0]).length} lần (2 đã thay), cont 2 có 3 lần (1 huỷ); view neo = 2`)

// ---------- 2. Normal booking: unchanged
await p.goto(`${BASE}/bookings/${normal.id}`)
await p.getByText(`Xe 1/1 · 40HC · NRMU${uniq}1`).waitFor()
if (await p.getByTestId('brx-panel').count()) fail('normal booking must not show Brotex UI')
let blocked = false
try { await rpc('set_unit_stage', { p_unit: nUnit.id, p_version: nUnit.version, p_stage: 'packed', p_packed_at: new Date().toISOString() }) }
catch (e) { blocked = /Chỉ booking nội địa của khách Brotex/.test(e.message) }
if (!blocked) fail('stage on a normal booking must be refused')
const [nAfter] = await api(`/booking_units?booking_id=eq.${normal.id}`)
if (JSON.stringify(nAfter) !== normalBefore) fail('normal unit changed')
ok('booking khách thường: giao diện như cũ, không có phần Brotex; đặt trạng thái container qua API bị chặn; dữ liệu không đổi')

// ---------- 3. Gói 1: Khu vực đóng hàng + Kiểm hoá on the container screen
await p.goto(`${BASE}/bookings/${brx.id}`)
await card(p, `BRXU${uniq}1`).getByRole('button', { name: 'Cập nhật xe 1' }).click()
d = dialog(p)
await d.getByLabel('Khu vực đóng hàng').fill('[TEST] Kho 3, cửa 2')
await d.getByLabel(/Kiểm hoá/).check()
await save(p)
await card(p, `BRXU${uniq}1`).getByText('[TEST] Kho 3, cửa 2').waitFor()
await card(p, `BRXU${uniq}1`).getByTestId('inspection-tag').waitFor()
const [u1db] = await api(`/booking_units?id=eq.${units[0].id}&select=packing_area,inspection`)
if (u1db.packing_area !== '[TEST] Kho 3, cửa 2' || u1db.inspection !== true) fail(`unit 1 db ${JSON.stringify(u1db)}`)
await p.locator('table.history').getByText('Khu vực đóng hàng').first().waitFor()
await p.locator('table.history').getByText('Kiểm hoá').first().waitFor()
// Open + save without changes: nothing written
const auditBefore = (await api(`/audit_logs?booking_id=eq.${brx.id}&select=id`)).length
await card(p, `BRXU${uniq}1`).getByRole('button', { name: 'Cập nhật xe 1' }).click()
await save(p)
if ((await api(`/audit_logs?booking_id=eq.${brx.id}&select=id`)).length !== auditBefore) fail('unchanged quick edit wrote history')
// Normal booking (Dang 19/12): Khu vực đóng hàng + Kiểm hoá on every booking
await p.goto(`${BASE}/bookings/${normal.id}`)
await p.getByRole('button', { name: 'Cập nhật xe 1' }).click()
d = dialog(p)
await d.getByLabel('Khu vực đóng hàng').fill('[TEST] Khu B')
await d.getByLabel(/Kiểm hoá/).check()
await save(p)
await p.getByTestId('inspection-tag').waitFor()
await p.getByText('[TEST] Khu B', { exact: true }).first().waitFor()
const [nU] = await api(`/booking_units?id=eq.${nUnit.id}&select=packing_area`)
if (nU.packing_area !== '[TEST] Khu B') fail(`normal unit packing_area ${JSON.stringify(nU)}`)
ok('màn hình cont: "Khu vực đóng hàng" + "Kiểm hoá" (mọi booking) lưu vào database, có lịch sử, mở-lưu không đổi thì không ghi')

// ---------- 4. Booking list: new filters + "Neo nhiều nhất"
// Test master data for the dropdowns; cont 2 packing trip moved to another supplier (Đổi tài xế/xe), normal unit gets its own type
const packSupplier = `[TEST] NVT ĐÓNG ${uniq}`, unitType = `[TEST] 20GP ${uniq}`
sql(`insert into public.suppliers (org_id, name) values ('${org}', '${packSupplier}'), ('${org}', '[TEST] NVT ${uniq}');
     insert into public.vehicle_types (org_id, name) values ('${org}', '${unitType}'), ('${org}', '[TEST] 40HC ${uniq}');
     update public.booking_units set vehicle_type = '${unitType}' where id = '${nUnit.id}';`)
const [packTrip] = await api(`/unit_trips?unit_id=eq.${units[1].id}&purpose=eq.pack&state=eq.active`)
await rpc('replace_trip', { p_trip: packTrip.id, p_version: packTrip.version, p_supplier_name: packSupplier, p_driver_name: '[TEST] Tài xế H',
  p_driver_phone: '0909000111', p_truck_plate: '51C-99999', p_trip_at: packTrip.trip_at, p_notes: null })
await p.goto(`${BASE}/bookings?q=${uniq}`)
await p.getByRole('columnheader', { name: 'Neo nhiều nhất' }).waitFor()
const row = p.locator('tr', { hasText: brx.booking_code })
const nrow = p.locator('tr', { hasText: normal.booking_code })
await row.getByTestId('max-anchor').getByText('2 ngày').waitFor()
if ((await nrow.getByTestId('max-anchor').innerText()) !== '—') fail('normal booking anchor cell')
await p.getByRole('button', { name: 'Excel Brotex lấy hàng' }).waitFor()
await p.getByRole('button', { name: 'Excel Brotex giao hàng' }).waitFor() // gate list (Dang 19/12), new format
if (await p.getByLabel('Brotex: trạng thái container').count()) fail('Brotex stage filter must be gone')
const labels = await p.locator('.toolbar > select').evaluateAll((s) => s.map((x) => x.getAttribute('aria-label')))
if (labels.join('|') !== 'Trạng thái|Loại vận chuyển|Khách hàng|Loại xe/cont|Nhà vận tải|Neo') fail(`filters ${labels}`)
if ((await p.locator('.toolbar > *').last().innerText()) !== 'Xoá lọc') fail('Xoá lọc should be last')
const only = async (label, value, yes, no) => {
  await p.getByLabel(label, { exact: true }).selectOption(value)
  await no.waitFor({ state: 'detached' })
  await yes.waitFor()
  await p.getByLabel(label, { exact: true }).selectOption('')
  await row.waitFor(); await nrow.waitFor()
}
await only('Neo', 'yes', row, nrow)
await only('Neo', 'no', nrow, row)
await only('Khách hàng', brxName, row, nrow)
await only('Khách hàng', normalName, nrow, row)
await only('Loại xe/cont', unitType, nrow, row) // type only on the vehicle, not on the booking
await only('Nhà vận tải', packSupplier, row, nrow) // supplier only on a Brotex packing trip
await p.getByLabel('Nhà vận tải', { exact: true }).selectOption(`[TEST] NVT ${uniq}`)
await row.waitFor(); await nrow.waitFor()
await p.getByLabel('Loại xe/cont', { exact: true }).selectOption(`[TEST] 40HC ${uniq}`)
await p.getByText('Không có booking khớp bộ lọc').waitFor()
await p.getByRole('button', { name: 'Xoá lọc' }).click()
await p.getByLabel('Tìm kiếm').fill(uniq)
await p.waitForURL(new RegExp(`q=${uniq}`))
await p.locator('.count', { hasText: /^2 booking/ }).waitFor()
ok('danh sách: nút "Xuất Excel Brotex" (mẫu đăng ký cổng), bỏ lọc Brotex cũ; lọc Khách hàng, Loại xe/cont (cả loại của từng xe), Nhà vận tải (cả NVT lần đóng Brotex), Neo có/không; kết hợp lọc; Xoá lọc ở cuối')

// ---------- 5. Excel: one sheet, one row per trip
await p.getByLabel('Khách hàng', { exact: true }).selectOption(brxName)
await nrow.waitFor({ state: 'detached' })
await p.getByLabel('Khách hàng', { exact: true }).selectOption('')
await nrow.waitFor()
const [download] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Xuất Excel', exact: true }).click()])
const file = `/tmp/${download.suggestedFilename()}`
await download.saveAs(file)
if (!/^BOOKING_NOI-BO_xuat-/.test(download.suggestedFilename())) fail(`file name ${download.suggestedFilename()}`)
const wb = new ExcelJS.Workbook()
await wb.xlsx.readFile(file)
if (wb.worksheets.map((w) => w.name).join('|') !== 'Tổng hợp') fail(`sheets ${wb.worksheets.map((w) => w.name)}`)
const xr = []; wb.worksheets[0].eachRow((r) => xr.push(r.values.slice(1).map((v) => v ?? '')))
const H19 = ['Mã booking', 'Ngày booking', 'Loại V/C', 'Khách hàng', 'Tuyến', 'SL x Loại', 'Nhà vận tải', 'Tài xế', 'Điện thoại',
  'Biển số xe', 'Số cont', 'Khu vực đóng hàng', 'Mục đích', 'Bắt đầu', 'Hoàn thành', 'Trạng thái', 'Số ngày neo', 'Kiểm hoá', 'Remark']
if (xr[0].join('|') !== H19.join('|')) fail(`header ${xr[0]}`)
const C = (n) => H19.indexOf(n)
const body = xr.slice(1)
if (body.length !== 5) fail(`expected 5 rows (2 cont × 2 + 1 xe), got ${body.length}`)
const brxRows = body.filter((r) => r[0] === brx.booking_code)
if (brxRows.map((r) => `${r[C('Số cont')]} ${r[C('Mục đích')]}`).join(', ')
  !== `BRXU${uniq}1 Đóng hàng, BRXU${uniq}1 Giao hàng, BRXU${uniq}2 Đóng hàng, BRXU${uniq}2 Giao hàng`) fail(`brotex rows ${brxRows.map((r) => r[C('Mục đích')])}`)
const act = await api(`/unit_trips?booking_id=eq.${brx.id}&state=eq.active&order=trip_no.desc`)
const last = (u, purpose) => act.find((t) => t.unit_id === u.id && t.purpose === purpose)
const [p1, d1, p2, d2] = brxRows
if (p1[C('Tài xế')] !== (last(units[0], 'pack').driver_name ?? '') || d1[C('Tài xế')] !== '[TEST] Tài xế D') fail(`cont 1 drivers ${p1[C('Tài xế')]} / ${d1[C('Tài xế')]}`)
if (p2[C('Tài xế')] !== '[TEST] Tài xế H' || p2[C('Nhà vận tải')] !== packSupplier || p2[C('Biển số xe')] !== '51C-99999') fail(`cont 2 pack row ${p2}`)
if (d2[C('Tài xế')] !== '[TEST] Tài xế G') fail('cont 2 delivery: cancelled trip written instead of the last one')
if (p1[C('Hoàn thành')] !== '17/12/2026 23:30' || d1[C('Hoàn thành')] !== '20/12/2026 00:30' || d1[C('Bắt đầu')] !== '19/12/2026 20:00') fail(`cont 1 times ${p1[C('Hoàn thành')]} ${d1[C('Bắt đầu')]} ${d1[C('Hoàn thành')]}`)
if (d1[C('Số ngày neo')] !== 2 || p1[C('Số ngày neo')] !== '' || d1[C('Trạng thái')] !== 'Đã giao' || d2[C('Trạng thái')] !== 'Chưa giao') fail(`cont 1 anchor/status ${d1[C('Số ngày neo')]} ${d1[C('Trạng thái')]} ${d2[C('Trạng thái')]}`)
const v2 = (await api(`/brotex_containers_v?unit_id=eq.${units[1].id}`))[0]
if (d2[C('Số ngày neo')] !== `${v2.anchor_days} (tạm tính)`) fail(`cont 2 anchor ${d2[C('Số ngày neo')]}`)
if (p1[C('Khu vực đóng hàng')] !== '[TEST] Kho 3, cửa 2' || p1[C('Kiểm hoá')] !== '✓' || p2[C('Kiểm hoá')] !== '') fail('packing area / inspection')
if (p1[C('Khách hàng')] !== brxName || d2[C('Tuyến')] !== '[TEST] KCN Phước Đông → [TEST] Cảng Cát Lái') fail('booking info must repeat on every row')
const n1 = body.find((r) => r[0] === normal.booking_code)
if (n1[C('Mục đích')] !== 'Giao hàng' || n1[C('SL x Loại')] !== `1 × ${unitType}` || n1[C('Kiểm hoá')] !== '✓' || n1[C('Nhà vận tải')] !== `[TEST] NVT ${uniq}`) fail(`normal row ${n1}`)
if (JSON.stringify(xr).match(/giá|lợi nhuận|profit|price/i)) fail('Excel contains prices')
ok(`Excel "${download.suggestedFilename()}": 1 sheet "Tổng hợp", 19 cột; Brotex 2 dòng/cont (Đóng/Giao, tài xế sau cùng, không ghi lần đã thay/huỷ), neo ở dòng giao; xe thường 1 dòng "Giao hàng"; giờ VN; không giá`)

// ---------- 5a. Excel Brotex THEO BOOKING (Dang 21/12): nút mở danh sách booking, mỗi file 1 booking
async function gateDownload(name) {
  const dl = p.waitForEvent('download')
  await p.getByRole('button', { name }).click()
  const pick = p.getByTestId('gate-pick')
  if (await pick.waitFor({ timeout: 3000 }).then(() => true, () => false)) await pick.getByRole('button', { name: new RegExp(brx.booking_code) }).click()
  return dl
}
const gd = await gateDownload('Excel Brotex lấy hàng')
const gfile = `/tmp/${gd.suggestedFilename()}`
await gd.saveAs(gfile)
if (!/^DS ĐÓNG \d+x\S+ \(BROTEX[^)]*\)( \d\d\.\d\d\.\d{4})?\.xlsx$/.test(gd.suggestedFilename())) fail(`gate file name ${gd.suggestedFilename()}`)
const gwb = new ExcelJS.Workbook()
await gwb.xlsx.readFile(gfile)
const gr = []; gwb.worksheets[0].eachRow({ includeEmpty: true }, (r) => gr.push(r.values.slice(1).map((v) => v ?? '')))
const gtext = gr.map((r) => r.join('|'))
if (!gtext[0].startsWith('BROTEX') || gtext[0].includes(' / ')) fail(`gate title ${gtext[0]}`)
if (gtext.filter((l) => l === 'STT|NGÀY ĐÓNG HÀNG|TÊN TÀI XẾ|SĐT|SỐ XE|SỐ CONT|LOẠI CONT').length !== 1) fail(`gate headers ${gtext.join(' / ')}`)
if (!gtext.some((l) => /\|\[TEST\] Tài xế H\|0909000111\|51C-99999\|BRXU/.test(l) && l.includes(`BRXU${uniq}2|`))) fail(`cont 2 gate row ${gtext.join(' / ')}`)
if (gtext.some((l) => /Tài xế D|Tài xế G/.test(l))) fail('delivery drivers must not be in the gate list')
if (gwb.worksheets[0].getCell('A1').font?.bold !== true || !gwb.worksheets[0].getCell('A2').border?.top) fail('gate list formatting')
const gd2 = await gateDownload('Excel Brotex giao hàng')
if (!/^DS GIAO /.test(gd2.suggestedFilename())) fail(`delivery file name ${gd2.suggestedFilename()}`)
await gd2.saveAs(`/tmp/${gd2.suggestedFilename()}`)
const dwb = new ExcelJS.Workbook()
await dwb.xlsx.readFile(`/tmp/${gd2.suggestedFilename()}`)
const dl = []; dwb.worksheets[0].eachRow((r) => dl.push(r.values.slice(1).map((v) => v ?? '').join('|')))
if (dwb.worksheets[0].name !== 'Giao hàng' || !dl.includes('STT|NGÀY GIAO HÀNG|TÊN TÀI XẾ|SĐT|SỐ XE|SỐ CONT|LOẠI CONT')) fail(`delivery sheet ${dl.join(' / ')}`)
if (!dl.some((l) => l.includes('[TEST] Tài xế D') && l.includes(`BRXU${uniq}1|`)) || !dl.some((l) => l.includes('[TEST] Tài xế G') && l.includes(`BRXU${uniq}2|`))) fail(`delivery rows ${dl.join(' / ')}`)
if (dl.some((l) => l.includes('Tài xế H'))) fail('pack driver in delivery list')
ok(`Excel Brotex theo booking: "${gd.suggestedFilename()}", tiêu đề "BROTEX - <khu>", cột Ngày đóng hàng + Loại cont; giao hàng = lần Giao hàng hiện tại`)

// ---------- 5b. Gói 2B: Tổng quan has 3 blocks; container 2 (packed, not delivered) is in "Cont đang neo"
await p.goto(`${BASE}/`)
await p.getByText(/^Việc gấp \(/).waitFor()
await p.getByText(/^Xe chạy hôm nay và ngày mai \(/).waitFor()
await p.getByTestId('anchored-cont').filter({ hasText: `BRXU${uniq}2` }).getByText(`Neo: ${v2.anchor_days} ngày (tạm tính)`).waitFor()
if (await p.getByTestId('anchored-cont').filter({ hasText: `BRXU${uniq}1` }).count()) fail('delivered container must not be in "Cont đang neo"')
if (await p.getByText('Cập nhật gần đây').count() || await p.getByText(/^Cần chú ý/).count()) fail('old dashboard blocks still shown')
if ((await p.locator('.kpi').count()) !== 3) fail('3 KPIs expected')
ok('Tổng quan: 3 khối (Việc gấp, Xe chạy hôm nay và ngày mai, Cont đang neo); cont đang neo hiện số ngày, cont đã giao không hiện; 3 ô số liệu')

// ---------- 6. Japan time zone, other widths, viewer and staff
const pj = await open(1366, OWNER, 'Asia/Tokyo')
await pj.goto(`${BASE}/bookings/${brx.id}`)
const j1 = card(pj, `BRXU${uniq}1`)
await j1.getByTestId('brx-anchor').waitFor()
if ((await j1.getByTestId('brx-packed').innerText()) !== '17/12/2026 23:30' || (await j1.getByTestId('brx-anchor').innerText()) !== 'Neo: 2 ngày')
  fail('Tokyo browser shows different times / anchor')
ok('trình duyệt đặt giờ Nhật (Asia/Tokyo): vẫn 17/12/2026 23:30 và "Neo: 2 ngày"')

for (const w of [360, 390, 768, 1366]) {
  const pg = await open(w)
  await pg.goto(`${BASE}/bookings/${brx.id}`)
  const cc = card(pg, `BRXU${uniq}2`)
  await cc.getByTestId('brx-stage').waitFor()
  if (w <= 760) {
    await cc.locator('select[aria-label="Trạng thái container"]').selectOption('waiting_co')
    await cc.getByTestId('brx-stage').getByText('Đang neo chờ CO').waitFor()
    await cc.locator('select[aria-label="Trạng thái container"]').selectOption('packed')
    await cc.getByTestId('brx-stage').getByText('Đã đóng hàng').waitFor()
  } else if (!(await cc.getByRole('button', { name: 'Đang neo chờ CO', exact: true }).isVisible())) fail(`${w}: stage buttons hidden`)
  const o = await overflow(pg)
  if (o > 0) fail(`${w}px: horizontal overflow ${o}px`)
  await pg.screenshot({ path: `${SHOTS}/detail-${w}.png`, fullPage: true })
  await pg.goto(`${BASE}/bookings?q=${uniq}`)
  await pg.locator(`text=${brx.booking_code} >> visible=true`).first().waitFor()
  if ((await overflow(pg)) > 0) fail(`${w}px list overflow`)
  if (w <= 760) await pg.locator('.only-mobile [data-testid=max-anchor]', { hasText: 'Neo nhiều nhất: 2 ngày' }).first().waitFor()
  else await pg.locator('tr', { hasText: brx.booking_code }).getByTestId('max-anchor').getByText('2 ngày').waitFor()
  await pg.screenshot({ path: `${SHOTS}/list-${w}.png` })
  await pg.context().close()
}
ok('360 / 390 / 768 / 1366 px: không tràn ngang; điện thoại chọn trạng thái bằng menu; danh sách có "Neo nhiều nhất"')

const pv = await open(390, VIEWER)
await pv.goto(`${BASE}/bookings/${brx.id}`)
await card(pv, `BRXU${uniq}1`).getByTestId('brx-anchor').waitFor()
if (await pv.getByRole('button', { name: /Điều xe (đóng|giao) hàng/ }).count() || await pv.getByRole('button', { name: 'Đổi tài xế' }).count()
    || await pv.getByLabel('Trạng thái container').count()) fail('viewer sees edit buttons')
let vBlocked = false
try { await rpc('add_trip', { p_unit: units[0].id, p_purpose: 'deliver', p_trip_at: new Date().toISOString(), p_supplier_name: null,
  p_driver_name: 'x', p_driver_phone: null, p_truck_plate: null }, VIEWER) } catch { vBlocked = true }
if (!vBlocked) fail('viewer add_trip must be refused')
const ps = await open(1366, STAFF)
await ps.goto(`${BASE}/bookings/${brx.id}`)
await card(ps, `BRXU${uniq}1`).getByRole('button', { name: 'Huỷ chuyến' }).first().click()
await dialog(ps).getByRole('button', { name: 'Huỷ chuyến' }).click()
await dialog(ps).waitFor({ state: 'detached' })
let delBlocked = false
try { await api(`/unit_trips?id=eq.${trips[0].id}`, { method: 'DELETE' }, STAFF) } catch { delBlocked = true }
const still = await api(`/unit_trips?id=eq.${trips[0].id}`)
if (!still.length) fail('trip deleted')
ok(`chỉ xem: thấy dữ liệu, không có nút sửa, API thêm lần điều xe bị chặn; nhân viên huỷ được; xoá lần điều xe qua API ${delBlocked ? 'bị chặn' : 'không xoá được dòng nào'}`)

await browser.close()
console.log(`\nBROTEX E2E PASS (${step} bước). Ảnh: ${SHOTS}/`)
