// Gói 2 e2e (A: booking dates → automatic reminders; D: driver list + autofill + short phone booking form).
// Real app in Chrome (US time zone, English locale) against local PostgreSQL + PostgREST with migrations 0007 + 0008.
// All data is "[TEST]" and only in the local test DB. Usage: node e2e/goi2.mjs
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
const SHOTS = process.env.SHOTS ?? 'e2e/screenshots/goi2'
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
const H = 3600e3
const vnDate = (ms) => new Date(ms + 7 * H).toISOString().slice(0, 10)
const dmy = (ms) => vnDate(ms).split('-').reverse().join('/')
const at = (ms, hm) => new Date(`${vnDate(ms)}T${hm}:00+07:00`).toISOString()
const D3 = Date.now() + 3 * 24 * H, D5 = Date.now() + 5 * 24 * H, D7 = Date.now() + 7 * 24 * H, D4 = Date.now() + 4 * 24 * H
const custName = `[TEST] Khách Gói 2 ${uniq}`
const supName = `[TEST] NVT Gói 2 ${uniq}`
const drvName = `[TEST] Tài xế Gói 2 ${uniq}`

// ---------- 1. Gói 2A: booking form with the 3 dates → 3 automatic reminders
const p = await open(1366)
await p.goto(`${BASE}/bookings/new`)
await p.getByRole('heading', { name: 'Booking mới' }).waitFor()
await p.getByLabel(/^Loại vận chuyển/).selectOption('Export')
await p.getByRole('combobox', { name: /^Khách hàng/ }).fill(custName)
const dl = p.getByTestId('booking-deadlines')
await typeDT(dl, 'Giao hàng trước cut-off', dmy(D3), '17:00')
await typeDT(dl, 'Hạn trả rỗng', dmy(D5), '16:00')
await typeDT(dl, 'Hết hạn lệnh / miễn phí neo', dmy(D7), '23:00')
await p.getByRole('button', { name: 'Tạo booking' }).click()
await p.getByText('Đã lưu lên máy chủ.').waitFor()
const bookingId = p.url().split('/').pop()
const [bk] = await api(`/bookings?id=eq.${bookingId}`)
if (Date.parse(bk.cutoff_at) !== Date.parse(at(D3, '17:00')) || Date.parse(bk.order_expiry_at) !== Date.parse(at(D7, '23:00'))) fail('dates not saved')
const rem = await api(`/reminders?booking_id=eq.${bookingId}&status=eq.open&order=due_at`)
if (rem.map((r) => r.kind).join(',') !== 'cutoff,empty_return,free_time') fail(`auto reminders ${rem.map((r) => r.kind)}`)
if (rem.some((r) => Date.parse(r.due_at) - Date.parse(r.remind_at) !== 24 * H)) fail('remind 1 day before')
const rl = p.getByTestId('booking-reminders')
await rl.getByText(`Giao hàng trước cut-off · ${bk.booking_code}`).waitFor()
await rl.getByText(`Hết hạn lệnh / miễn phí neo · ${bk.booking_code}`).waitFor()
await p.getByText(`${dmy(D3)} 17:00`).first().waitFor()
ok(`booking ${bk.booking_code}: nhập 3 mốc (cut-off, trả rỗng, hết hạn lệnh) → tự tạo 3 nhắc việc, Deadline = mốc, nhắc trước 1 ngày; chi tiết booking hiện 3 mốc giờ VN`)

// change the cut-off, clear the order expiry
await p.getByRole('link', { name: 'Sửa booking' }).click()
await typeDT(p.getByTestId('booking-deadlines'), 'Giao hàng trước cut-off', dmy(D4), '09:00')
await p.getByTestId('booking-deadlines').getByLabel('Hết hạn lệnh / miễn phí neo - ngày', { exact: true }).fill('')
await p.getByTestId('booking-deadlines').getByLabel('Hết hạn lệnh / miễn phí neo - giờ', { exact: true }).fill('')
await p.getByRole('button', { name: 'Lưu thay đổi' }).click()
await p.waitForURL((u) => !u.pathname.endsWith('/edit'))
await p.getByText('Đã lưu lên máy chủ.').waitFor()
const rem2 = await api(`/reminders?booking_id=eq.${bookingId}&order=due_at`)
const cut = rem2.filter((r) => r.kind === 'cutoff')
if (cut.length !== 1 || Date.parse(cut[0].due_at) !== Date.parse(at(D4, '09:00')) || cut[0].id !== rem[0].id) fail('cut-off reminder must move, not duplicate')
const expR = rem2.find((r) => r.kind === 'free_time')
if (expR.status !== 'cancelled' || expR.cancel_reason !== 'Đã xoá mốc ngày trong booking') fail('cleared date must cancel its reminder')
await p.locator('table.history').getByText('Giao hàng trước cut-off').first().waitFor()
// the automatic reminder: deadline is read-only in the reminder form (changed from the booking)
await p.goto(`${BASE}/reminders?r=${cut[0].id}`)
await dialog(p).getByRole('button', { name: 'Sửa' }).click()
await p.getByRole('dialog', { name: 'Sửa nhắc việc' }).getByTestId('auto-deadline').getByText(`${dmy(D4)} 09:00`).waitFor()
await p.getByRole('dialog', { name: 'Sửa nhắc việc' }).getByText('đổi ngày trong booking').waitFor()
await p.keyboard.press('Escape')
ok('đổi mốc cut-off → cùng nhắc việc dời theo (không tạo trùng); xoá hết hạn lệnh → nhắc việc huỷ có lý do; lịch sử booking ghi mốc; nhắc tự động sửa Deadline ở booking')

// ---------- 2. Gói 2D: driver list in Dữ liệu
await p.goto(`${BASE}/data`)
await p.getByRole('button', { name: 'Tài xế', exact: true }).click()
await p.getByRole('button', { name: 'Thêm tài xế' }).click()
let d = dialog(p)
await d.getByLabel(/^Tên tài xế/).fill(drvName)
await d.getByLabel('Điện thoại').fill('0909 222 333')
await d.getByLabel('Biển số xe').fill('51c-456.78')
await d.getByRole('combobox', { name: 'Nhà vận tải' }).fill(supName)
await save(p)
await p.getByTestId('driver-list').getByText(drvName).waitFor()
const [drv] = await api(`/drivers?name=eq.${encodeURIComponent(drvName)}`)
if (drv.truck_plate !== '51C-456.78' || drv.phone !== '0909 222 333' || drv.supplier_name !== supName) fail(`driver row ${JSON.stringify(drv)}`)
// duplicate name + phone refused with a clear message
await p.getByRole('button', { name: 'Thêm tài xế' }).click()
d = dialog(p)
await d.getByLabel(/^Tên tài xế/).fill(drvName)
await d.getByLabel('Điện thoại').fill('0909 222 333')
await d.getByRole('button', { name: 'Lưu', exact: true }).click()
await d.getByText('Đã có tài xế cùng tên và số điện thoại.').waitFor()
await d.getByRole('button', { name: 'Huỷ' }).click()
ok('Dữ liệu → Tài xế: thêm tài xế (tên, SĐT, biển số tự viết hoa, nhà vận tải); trùng tên + SĐT bị báo rõ')

// ---------- 2b. 0010: CCCD + ngày cấp, GPLX + ngày hết hạn; customer company + contact (Dang 19/12)
await p.getByTestId('driver-list').getByText(drvName).click()
d = dialog(p)
await d.getByLabel('Số CCCD').fill('079123456789')
await d.getByLabel('Ngày cấp CCCD', { exact: true }).pressSequentially('15/3/2021')
await d.getByLabel('Số GPLX').fill('fc123456')
await d.getByLabel('Ngày hết hạn GPLX', { exact: true }).pressSequentially('1/12/2026')
await save(p)
await p.getByTestId('license-expired').getByText('GPLX hết hạn 01/12/2026').waitFor()
const [drvP] = await api(`/drivers?id=eq.${drv.id}`)
if (drvP.id_number !== '079123456789' || drvP.id_issued_on !== '2021-03-15' || drvP.license_no !== 'FC123456' || drvP.license_expires_on !== '2026-12-01')
  fail(`driver papers ${JSON.stringify(drvP)}`)
await p.getByTestId('driver-list').getByText(drvName).click()
d = dialog(p)
if ((await d.getByLabel('Ngày cấp CCCD', { exact: true }).inputValue()) !== '15/03/2021') fail('CCCD date reload')
await d.getByRole('button', { name: 'Huỷ' }).click()
const contactCust = `[TEST] KH LIÊN HỆ ${Date.now() % 100000}`
await p.getByRole('button', { name: 'Khách hàng', exact: true }).click()
await p.getByRole('button', { name: 'Thêm', exact: true }).click()
d = dialog(p)
await d.getByLabel(/^Tên gọi/).fill(contactCust)
await d.getByLabel('Tên công ty').fill('[TEST] CÔNG TY TNHH LIÊN HỆ')
await d.getByLabel('Người liên hệ', { exact: true }).fill('Chị Lan')
await d.getByLabel('SĐT người liên hệ').fill('0912 000 111')
await save(p)
await p.getByText('[TEST] CÔNG TY TNHH LIÊN HỆ · Chị Lan 0912 000 111').waitFor()
const [cust] = await api(`/customers?name=eq.${encodeURIComponent(contactCust)}`)
if (cust.company_name !== '[TEST] CÔNG TY TNHH LIÊN HỆ' || cust.contact_name !== 'Chị Lan' || cust.contact_phone !== '0912 000 111') fail(`customer contact ${JSON.stringify(cust)}`)
ok('Tài xế: Số CCCD + ngày cấp, Số GPLX (viết hoa) + ngày hết hạn, GPLX quá hạn báo đỏ; Khách hàng: tên công ty, người liên hệ + SĐT')

// ---------- 3. Picking the driver fills phone + plate: booking form, quick edit, Brotex box
await p.goto(`${BASE}/bookings/${bookingId}/edit`)
await p.getByRole('button', { name: /Thêm xe \/ container/ }).click()
await p.getByLabel('Tài xế', { exact: true }).last().fill(drvName)
if ((await p.getByLabel('SĐT tài xế').last().inputValue()) !== '0909 222 333' || (await p.getByLabel('Biển số xe').last().inputValue()) !== '51C-456.78') fail('booking form autofill')
// Khu vực đóng hàng next to Điểm lấy hàng (booking, 0009) + Kiểm hoá per xe/cont in the booking form (Dang 19/12)
await p.getByLabel('Khu vực đóng hàng', { exact: true }).fill('[TEST] Khu B')
await p.getByLabel('Kiểm hoá').last().check()
await p.getByRole('button', { name: 'Lưu thay đổi' }).click()
await p.waitForURL((u) => !u.pathname.endsWith('/edit'))
await p.getByText('Đã lưu lên máy chủ.').waitFor()
await p.getByTestId('inspection-tag').waitFor()
if ((await p.getByTestId('booking-packing-area').innerText()).trim() !== '- [TEST] Khu B') fail('detail booking packing area')
const [u1] = await api(`/booking_units?booking_id=eq.${bookingId}`)
if (u1.driver_name !== drvName || u1.driver_phone !== '0909 222 333' || u1.truck_plate !== '51C-456.78') fail('unit saved from picked driver')
if (u1.inspection !== true) fail(`form inspection ${u1.inspection}`)
const [bk1] = await api(`/bookings?id=eq.${bookingId}&select=packing_area`)
if (bk1.packing_area !== '[TEST] Khu B') fail(`booking packing_area ${bk1.packing_area}`)
// Edit again: values loaded into the form; clear + untick saves back
await p.goto(`${BASE}/bookings/${bookingId}/edit`)
if ((await p.getByLabel('Khu vực đóng hàng', { exact: true }).inputValue()) !== '[TEST] Khu B' || !(await p.getByLabel('Kiểm hoá').last().isChecked())) fail('form reload packing/inspection')
await p.getByLabel('Khu vực đóng hàng', { exact: true }).fill('')
await p.getByLabel('Kiểm hoá').last().uncheck()
await p.getByRole('button', { name: 'Lưu thay đổi' }).click()
await p.waitForURL((u) => !u.pathname.endsWith('/edit'))
await p.getByText('Đã lưu lên máy chủ.').waitFor()
const [u1b] = await api(`/booking_units?id=eq.${u1.id}`)
const [bk1b] = await api(`/bookings?id=eq.${bookingId}&select=packing_area`)
if (bk1b.packing_area !== null || u1b.inspection !== false) fail('form clear packing/inspection')
await api(`/booking_units?id=eq.${u1.id}`, { method: 'PATCH', body: JSON.stringify({ driver_name: null, driver_phone: null, truck_plate: null }) })
await p.reload()
await p.getByRole('button', { name: 'Cập nhật xe 1' }).click()
d = dialog(p)
await d.getByLabel('Tài xế', { exact: true }).fill(drvName)
if ((await d.getByLabel('SĐT tài xế').inputValue()) !== '0909 222 333' || (await d.getByLabel('Biển số xe').inputValue()) !== '51C-456.78') fail('quick edit autofill')
await save(p)
ok('chọn tài xế từ danh sách → tự điền SĐT + biển số ở form booking và ô cập nhật nhanh; form booking: Khu vực đóng hàng cạnh Điểm lấy hàng + Kiểm hoá từng xe, lưu / sửa / bỏ đúng')

// Brotex container box
const brxName = `[TEST] BROTEX Gói 2 ${uniq}`
const brx = await rpc('save_booking', { p_org: org, p_booking: { transport_type: 'Domestic', customer_name: brxName, vehicle_type: '40HC', unit_count: 1, status: 'Confirmed' },
  p_units: [{ vehicle_type: '40HC', container_no: `GOIU${uniq}1` }], p_new_master: [{ kind: 'customer', name: brxName }] })
sql(`update public.customers set flow = 'brotex_cotton' where org_id = '${org}' and name = '${brxName}';`)
await p.goto(`${BASE}/bookings/${brx.id}`)
const pk = p.getByTestId('brx-box-pack')
await pk.getByRole('button', { name: 'Điều xe đóng hàng' }).click()
await pk.locator('form').getByLabel('Tài xế', { exact: true }).fill(drvName)
if ((await pk.locator('form').getByLabel('SĐT tài xế').inputValue()) !== '0909 222 333' || (await pk.locator('form').getByLabel('Nhà vận tải').inputValue()) !== supName) fail('Brotex box autofill')
await pk.locator('form').getByRole('button', { name: 'Lưu', exact: true }).click()
await pk.getByTestId('brx-driver').getByText('51C-456.78').waitFor()
ok('ô Đóng hàng (Brotex): chọn tài xế → tự điền SĐT, biển số, nhà vận tải của tài xế')

// ---------- 4. Phone: new booking shows only the required fields
const ph = await open(390)
await ph.goto(`${BASE}/bookings/new`)
await ph.getByRole('heading', { name: 'Booking mới' }).waitFor()
for (const l of ['Điểm lấy hàng', 'Nhà vận tải']) if (await ph.getByRole('combobox', { name: l, exact: true }).count()) fail(`phone shows ${l}`)
if (await ph.getByTestId('booking-deadlines').count()) fail('phone shows dates before "Thêm chi tiết"')
if ((await overflow(ph)) > 0) fail('390 overflow')
await ph.screenshot({ path: `${SHOTS}/390-booking-required.png`, fullPage: true })
await ph.getByRole('combobox', { name: /^Khách hàng/ }).fill(custName)
await ph.getByRole('button', { name: /Thêm chi tiết/ }).click()
await ph.getByTestId('booking-deadlines').waitFor()
await ph.screenshot({ path: `${SHOTS}/390-booking-more.png`, fullPage: true })
await ph.getByRole('button', { name: 'Tạo booking' }).click()
await ph.getByText('Đã lưu lên máy chủ.').waitFor()
// editing on the phone shows everything at once
await ph.getByRole('link', { name: 'Sửa booking' }).click()
await ph.getByTestId('booking-deadlines').waitFor()
await ph.goto(`${BASE}/data`)
await ph.getByRole('button', { name: 'Tài xế', exact: true }).click()
await ph.getByTestId('driver-list').getByText(drvName).waitFor()
if ((await overflow(ph)) > 0) fail('390 data overflow')
await ph.screenshot({ path: `${SHOTS}/390-drivers.png`, fullPage: true })
ok('điện thoại 390: booking mới chỉ hiện ô bắt buộc (ngày, loại vận chuyển, khách hàng), ô phụ trong "Thêm chi tiết"; sửa booking hiện đủ; danh sách tài xế không tràn')

// ---------- 5. Viewer: sees drivers, cannot add
const pv = await open(1366, VIEWER)
await pv.goto(`${BASE}/data`)
await pv.getByRole('button', { name: 'Tài xế', exact: true }).click()
await pv.getByTestId('driver-list').getByText(drvName).waitFor()
if (await pv.getByRole('button', { name: 'Thêm tài xế' }).count()) fail('viewer can add drivers')
let blocked = false
try { await api('/drivers', { method: 'POST', body: JSON.stringify({ org_id: org, name: 'x' }) }, VIEWER) } catch { blocked = true }
if (!blocked) fail('viewer insert must be refused')
ok('chỉ xem: thấy danh sách tài xế, không có nút thêm; API thêm bị chặn')

await browser.close()
console.log(`\nGÓI 2 E2E PASS (${step} bước). Ảnh: ${SHOTS}/`)
