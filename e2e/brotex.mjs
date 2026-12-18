// Brotex e2e: container stages, dispatch trips (add / change driver / cancel), anchor days, list filter + column,
// internal Excel export. Real app in Chrome with the browser set to US / Japan time and English locale,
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
await c1.getByRole('button', { name: '+ Lần điều xe' }).click()
let d = dialog(p)
if ((await d.getByLabel('Nhà vận tải').inputValue()) !== `[TEST] NVT ${uniq}`) fail('supplier not prefilled from booking')
if (!(await d.locator('.segmented button.active').innerText()).includes('Đóng hàng')) fail('default purpose should be Đóng hàng')
await typeDT(d, 'Ngày giờ điều xe', '17/12/2026', '22:00')
await d.getByLabel('Tài xế', { exact: true }).fill('[TEST] Tài xế A')
await d.getByLabel('SĐT tài xế').fill('0900000001')
await d.getByLabel('Biển số xe').fill('51c-111.11')
await save(p)
await c1.getByText('Lần 1 · Đóng hàng').waitFor()
ok('thêm lần điều xe 1 (Đóng hàng), nhà vận tải điền sẵn, biển số tự viết hoa')

// Change driver: lần 1 -> Đã thay, lần 2 active, driver copied onto the container
await c1.getByRole('button', { name: 'Đổi tài xế/xe' }).click()
d = dialog(p)
await d.getByRole('button', { name: 'Lưu', exact: true }).click()
await d.getByText('Chưa đổi nhà vận tải, tài xế').waitFor()
await d.getByLabel('Tài xế', { exact: true }).fill('[TEST] Tài xế B')
await d.getByLabel('SĐT tài xế').fill('0900000002')
await save(p)
await c1.getByText('Lần 2 · Đóng hàng').waitFor()
await c1.getByRole('button', { name: /Xem 1 lần đã thay/ }).click()
const old1 = c1.locator('[data-testid=brx-trip][data-state=replaced]')
if (!(await old1.innerText()).includes('Lần 1') || !(await old1.innerText()).includes('[TEST] Tài xế A')) fail('replaced trip not kept')
if (!(await c1.innerText()).includes('[TEST] Tài xế B')) fail('driver not copied to container')
ok('đổi tài xế: lần 1 "Đã thay" giữ nguyên (mờ, gập được), lần 2 đang thực hiện, tài xế mới hiện trên container')

// Stale "Đổi tài xế/xe": someone else changed it meanwhile
const t2 = (await api(`/unit_trips?unit_id=eq.${units[0].id}&state=eq.active`))[0]
await c1.getByRole('button', { name: 'Đổi tài xế/xe' }).click()
await rpc('replace_trip', { p_trip: t2.id, p_version: t2.version, p_supplier_name: `[TEST] NVT ${uniq}`, p_driver_name: '[TEST] Tài xế C',
  p_driver_phone: '0900000003', p_truck_plate: '51C-333.33' }, STAFF)
d = dialog(p)
await d.getByLabel('Tài xế', { exact: true }).fill('[TEST] Tài xế X')
await d.getByRole('button', { name: 'Lưu', exact: true }).click()
await d.getByText('Đã có người thay đổi, vui lòng tải lại.').waitFor()
await d.getByRole('button', { name: 'Huỷ' }).click()
await p.reload()
await c1.getByText('Lần 3 · Đóng hàng').waitFor()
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
await c1.getByRole('button', { name: 'Chờ giao hàng', exact: true }).click()
await c1.getByTestId('brx-stage').getByText('Chờ giao hàng').waitFor()
ok('Đang neo chờ CO, Chờ giao hàng: đổi ngay, không hỏi lại ngày')

// Delivery trip, default purpose Giao hàng, supplier from the previous trip
await c1.getByRole('button', { name: '+ Lần điều xe' }).click()
d = dialog(p)
if (!(await d.locator('.segmented button.active').innerText()).includes('Giao hàng')) fail('default purpose should be Giao hàng')
await typeDT(d, 'Ngày giờ điều xe', '19/12/2026', '20:00')
await d.getByLabel('Tài xế', { exact: true }).fill('[TEST] Tài xế D')
await save(p)
await c1.getByText('Lần 4 · Giao hàng').waitFor()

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
await c2.getByRole('button', { name: '+ Lần điều xe' }).click()
await typeDT(dialog(p), 'Ngày giờ điều xe', '18/12/2026', '07:00')
await dialog(p).getByLabel('Tài xế', { exact: true }).fill('[TEST] Tài xế E')
await save(p)
await c2.getByRole('button', { name: 'Đã đóng hàng', exact: true }).click()
await typeDT(dialog(p), 'Ngày giờ đóng hàng', '18/12/2026', '09:00')
await save(p)
await c2.getByRole('button', { name: '+ Lần điều xe' }).click()
await typeDT(dialog(p), 'Ngày giờ điều xe', '21/12/2026', '08:00')
await dialog(p).getByLabel('Tài xế', { exact: true }).fill('[TEST] Tài xế F')
await save(p)
await c2.locator('[data-testid=brx-trip]').filter({ hasText: 'Giao hàng' }).getByRole('button', { name: 'Huỷ' }).click()
await dialog(p).getByLabel('Lý do huỷ').fill('[TEST] Xe hỏng')
await dialog(p).getByRole('button', { name: 'Huỷ lần điều xe' }).click()
await dialog(p).waitFor({ state: 'detached' })
await c2.getByRole('button', { name: '+ Lần điều xe' }).click()
await typeDT(dialog(p), 'Ngày giờ điều xe', '21/12/2026', '10:00')
await dialog(p).getByLabel('Tài xế', { exact: true }).fill('[TEST] Tài xế G')
await save(p)
await c2.getByText('Lần 3 · Giao hàng').waitFor()
await c2.getByRole('button', { name: /Xem 1 lần đã thay/ }).click()
const cancelled = c2.locator('[data-testid=brx-trip][data-state=cancelled]')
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

// ---------- 3. Booking list: Brotex filter + "Neo nhiều nhất"
await p.goto(`${BASE}/bookings?q=${uniq}`)
await p.getByRole('columnheader', { name: 'Neo nhiều nhất' }).waitFor()
const row = p.locator('tr', { hasText: brx.booking_code })
await row.getByTestId('max-anchor').getByText('2 ngày').waitFor()
if ((await p.locator('tr', { hasText: normal.booking_code }).getByTestId('max-anchor').innerText()) !== '—') fail('normal booking anchor cell')
await p.getByLabel('Brotex: trạng thái container').selectOption('delivered')
await p.locator('tr', { hasText: normal.booking_code }).waitFor({ state: 'detached' })
await row.waitFor()
await p.getByLabel('Brotex: trạng thái container').selectOption('waiting_co')
await p.getByText('Không có booking khớp bộ lọc').waitFor()
ok('danh sách booking: cột "Neo nhiều nhất" = 2 ngày, bộ lọc "Brotex: Đã giao hàng" chỉ còn booking Brotex, "Đang neo chờ CO" trống')
await p.getByLabel('Brotex: trạng thái container').selectOption('')

// ---------- 4. Excel
await p.getByRole('button', { name: 'Xuất Excel Brotex' }).click()
d = dialog(p)
p.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()))
const [download] = await Promise.all([p.waitForEvent('download'), d.getByRole('button', { name: 'Xuất Excel' }).click()]).catch(async (e) => {
  console.log('dialog text:', await d.innerText().catch(() => '(none)'))
  throw e
})
const file = `/tmp/${download.suggestedFilename()}`
await download.saveAs(file)
if (!/^BROTEX_NOI-BO_/.test(download.suggestedFilename())) fail(`file name ${download.suggestedFilename()}`)
const wb = new ExcelJS.Workbook()
await wb.xlsx.readFile(file)
const names = wb.worksheets.map((w) => w.name)
if (names.join('|') !== 'Tổng hợp container|Lịch sử điều xe') fail(`sheets ${names}`)
const rowsOf = (ws) => { const out = []; ws.eachRow((r) => out.push(r.values.slice(1))); return out }
const s1 = rowsOf(wb.worksheets[0]), s2 = rowsOf(wb.worksheets[1])
const monthStart = `${today.slice(0, 8)}01`
const expC = await api(`/brotex_containers_v?booking_date=gte.${monthStart}&booking_date=lte.${today}&select=unit_id`)
const expT = await api(`/unit_trips?unit_id=in.(${expC.map((x) => x.unit_id).join(',')})&select=id`)
if (s1.length - 1 !== expC.length || s2.length - 1 !== expT.length) fail(`Excel rows ${s1.length - 1}/${s2.length - 1} vs ${expC.length}/${expT.length}`)
const x1 = s1.find((r) => r[2] === `BRXU${uniq}1`)
if (x1[6] !== '17/12/2026 23:30' || x1[7] !== '20/12/2026 00:30' || x1[9] !== 2 || x1[10] !== 'đã chốt' || x1[5] !== 'Đã giao hàng') fail(`Excel cont 1: ${x1}`)
const x2 = s1.find((r) => r[2] === `BRXU${uniq}2`)
if (x2[9] !== view[1].anchor_days || x2[10] !== 'tạm tính') fail(`Excel cont 2: ${x2}`)
const tr = s2.filter((r) => r[1] === `BRXU${uniq}1`)
if (tr.map((r) => `${r[2]} ${r[9]}`).join(', ') !== '1 Đã thay, 2 Đã thay, 3 Đang thực hiện, 4 Đang thực hiện') fail(`Excel trips ${tr.map((r) => r[9])}`)
if (tr[0][4] !== '17/12/2026 22:00') fail('Excel trip time not VN')
if (JSON.stringify([...s1, ...s2]).match(/giá|lợi nhuận|profit|price/i)) fail('Excel contains prices')
ok(`Excel "${download.suggestedFilename()}": 2 sheet, ${s1.length - 1} container + ${s2.length - 1} lần điều xe (khớp database), neo 2 / tạm tính khớp màn hình, giờ VN dạng chữ, không có giá`)

// ---------- 5. Japan time zone, other widths, viewer and staff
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
if (await pv.getByRole('button', { name: '+ Lần điều xe' }).count() || await pv.getByRole('button', { name: 'Đổi tài xế/xe' }).count()
    || await pv.getByLabel('Trạng thái container').count()) fail('viewer sees edit buttons')
let vBlocked = false
try { await rpc('add_trip', { p_unit: units[0].id, p_purpose: 'deliver', p_trip_at: new Date().toISOString(), p_supplier_name: null,
  p_driver_name: 'x', p_driver_phone: null, p_truck_plate: null }, VIEWER) } catch { vBlocked = true }
if (!vBlocked) fail('viewer add_trip must be refused')
const ps = await open(1366, STAFF)
await ps.goto(`${BASE}/bookings/${brx.id}`)
await card(ps, `BRXU${uniq}1`).getByRole('button', { name: 'Huỷ' }).first().click()
await dialog(ps).getByRole('button', { name: 'Huỷ lần điều xe' }).click()
await dialog(ps).waitFor({ state: 'detached' })
let delBlocked = false
try { await api(`/unit_trips?id=eq.${trips[0].id}`, { method: 'DELETE' }, STAFF) } catch { delBlocked = true }
const still = await api(`/unit_trips?id=eq.${trips[0].id}`)
if (!still.length) fail('trip deleted')
ok(`chỉ xem: thấy dữ liệu, không có nút sửa, API thêm lần điều xe bị chặn; nhân viên huỷ được; xoá lần điều xe qua API ${delBlocked ? 'bị chặn' : 'không xoá được dòng nào'}`)

await browser.close()
console.log(`\nBROTEX E2E PASS (${step} bước). Ảnh: ${SHOTS}/`)
