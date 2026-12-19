// End-to-end smoke test for Phase 0/1 against local Postgres + PostgREST.
// Usage: node e2e/smoke.mjs   (expects the e2e dev server on :5173, see e2e/README.md)
import { chromium } from 'playwright'
import crypto from 'node:crypto'
import fs from 'node:fs'

const BASE = 'http://localhost:5173'
const SECRET = process.env.JWT_SECRET ?? 'test-secret-test-secret-test-secret-123456'
const USER = { id: '11111111-1111-1111-1111-111111111111', email: 'dang@test.local' }
const SHOTS = process.env.SHOTS ?? 'e2e/screenshots'
fs.mkdirSync(SHOTS, { recursive: true })

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
function jwt() {
  const exp = Math.floor(Date.now() / 1000) + 3600
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER.id, email: USER.email, role: 'authenticated', aud: 'authenticated', exp })}`
  return { token: `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`, exp }
}

async function device(browser, viewport, name) {
  const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 500, hasTouch: viewport.width < 500, locale: 'en-US', timezoneId: 'America/New_York' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.error(`[${name}] page error:`, e.message))
  const { token, exp } = jwt()
  const session = { access_token: token, refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: exp,
    user: { id: USER.id, email: USER.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } }
  await page.goto(BASE)
  await page.evaluate((s) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)), session)
  await page.goto(BASE)
  pages.push([name, page])
  return page
}

let step = 0
const ok = (m) => console.log(`✓ ${++step}. ${m}`)
const shot = (p, n) => p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true })

const pages = []
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' })
try {
  // ---- Phone: create a booking
  const phone = await device(browser, { width: 390, height: 844 }, 'phone')
  await phone.getByRole('heading', { name: 'Tổng quan' }).waitFor()
  await shot(phone, '01-phone-dashboard')
  ok('Phone: logged in, dashboard visible')

  await phone.getByRole('link', { name: /BOOKING MỚI/ }).click()
  await phone.getByRole('heading', { name: 'Booking mới' }).waitFor()
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
  const todayVn = today.split('-').reverse().join('/')
  await phone.getByLabel(/^Loại vận chuyển/).selectOption('Export')
  await phone.getByRole('combobox', { name: /^Khách hàng/ }).fill('Công ty Alpha')
  // Gói 2D: on a phone a new booking shows only the required fields; the rest is behind "Thêm chi tiết"
  if (await phone.getByRole('combobox', { name: 'Điểm lấy hàng', exact: true }).count()) throw new Error('phone form should hide optional fields')
  if (await phone.getByLabel(/^Trạng thái booking/).count()) throw new Error('phone form should hide the status')
  await shot(phone, '02a-phone-new-booking-required-only')
  await phone.getByRole('button', { name: /Thêm chi tiết/ }).click()
  await phone.getByRole('combobox', { name: 'Điểm lấy hàng', exact: true }).fill('Cảng Cát Lái')
  await phone.getByRole('combobox', { name: 'Điểm giao hàng', exact: true }).fill('KCN Sóng Thần')
  await phone.getByLabel('Ngày vận chuyển', { exact: true }).pressSequentially(todayVn.replaceAll('/', ''))
  await phone.getByLabel('Giờ lấy hàng', { exact: true }).pressSequentially('2300')
  await phone.getByRole('combobox', { name: 'Loại xe/container', exact: true }).first().fill('40HC')
  await phone.getByRole('combobox', { name: 'Nhà vận tải', exact: true }).fill('Vận tải Bình Minh')
  await phone.getByRole('button', { name: /Thêm xe \/ container/ }).click()
  await phone.getByLabel('Tài xế', { exact: true }).fill('Nguyễn Văn An')
  await phone.getByLabel('Số container', { exact: true }).fill('mscu1234567')
  await shot(phone, '02-phone-new-booking')
  await phone.getByRole('button', { name: 'Tạo booking' }).click()
  await phone.getByText('Đã lưu lên máy chủ.').waitFor()
  const code = (await phone.getByRole('heading', { level: 1 }).textContent()).match(/BK-\d{4}-\d{4}/)?.[0] ?? ''
  if (!/^BK-\d{4}-\d{4}$/.test(code)) throw new Error(`bad code ${code}`)
  const detailUrl = phone.url()
  await phone.getByText(`${todayVn} 23:00`).first().waitFor()  // DD/MM/YYYY HH:mm even with an en-US browser in New York
  await shot(phone, '03-phone-booking-saved')
  ok(`Phone: booking ${code} created with 1 unit (confirmation shown after server save)`)

  // ---- Laptop: same record, edit it
  const laptop = await device(browser, { width: 1366, height: 800 }, 'laptop')
  await laptop.goto(`${BASE}/bookings`)
  await laptop.getByRole('link', { name: code }).click()
  await laptop.getByText('Vận tải Bình Minh').first().waitFor()
  await laptop.getByText(/MSCU1234567/).first().waitFor()
  ok('Laptop: sees the booking created on phone (container number uppercased)')

  // Open the edit form on the phone first (to test conflict later)
  await phone.goto(`${detailUrl}/edit`)
  await phone.getByRole('heading', { name: /Sửa booking/ }).waitFor()

  await laptop.getByRole('link', { name: /Sửa/ }).click()
  await laptop.getByRole('combobox', { name: 'Nhà vận tải', exact: true }).fill('Vận tải Hoàng Gia')
  await laptop.getByLabel(/^Trạng thái/).first().selectOption('Confirmed')
  await laptop.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await laptop.getByText('Đã lưu lên máy chủ.').waitFor()
  await laptop.getByRole('cell', { name: 'Vận tải Hoàng Gia' }).first().waitFor()
  await shot(laptop, '04-laptop-detail-history')
  ok('Laptop: edited supplier and status; history shows old and new value')

  // ---- Phone: stale form must not overwrite
  // Notes are collapsed by default on phones; sections 1-3 are open
  if (await phone.getByLabel('Ghi chú nội bộ', { exact: true }).isVisible()) throw new Error('notes should be collapsed on phone')
  for (const n of ['Thông tin chung', 'Tuyến vận chuyển', 'Phương tiện và nhà vận tải'])
    if (!(await phone.locator('details.section', { hasText: n }).first().evaluate((d) => d.open))) throw new Error(`${n} should be open`)
  await phone.locator('details.section > summary', { hasText: 'Ghi chú' }).click()
  await phone.getByLabel('Ghi chú nội bộ', { exact: true }).fill('sửa từ điện thoại với dữ liệu cũ')
  await phone.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await phone.getByText(/vừa được|đã được người khác cập nhật/).first().waitFor()
  await shot(phone, '05-phone-conflict')
  ok('Phone: saving a stale form is rejected with a clear message (no silent overwrite)')

  // ---- Phone: reload shows the laptop's update
  phone.once('dialog', (d) => d.accept()) // not expected, but never block
  await phone.goto(detailUrl).catch(() => {})
  const leave = phone.getByRole('button', { name: 'Rời trang' })
  if (await leave.isVisible().catch(() => false)) await leave.click()
  await phone.goto(detailUrl)
  await phone.getByText('Vận tải Hoàng Gia').first().waitFor()
  ok('Phone: reload shows the record updated on laptop')

  // ---- Dispatch quick update
  await laptop.goto(`${BASE}/dispatch`)
  await laptop.getByRole('link', { name: code }).waitFor()
  await laptop.locator('.table-scroll tbody tr', { hasText: code }).getByRole('button', { name: 'Cập nhật' }).click()
  const dlg = laptop.getByRole('dialog')
  await dlg.getByLabel('Biển số xe', { exact: true }).fill('51c-999.99')
  await dlg.getByLabel(/^Trạng thái/).selectOption('Dispatched')
  await dlg.getByRole('button', { name: 'Lưu', exact: true }).click()
  await laptop.getByText('Đã lưu lên máy chủ.').waitFor()
  await laptop.getByText(/51C-999.99/).first().waitFor()
  await shot(laptop, '06-laptop-dispatch')
  ok('Laptop: dispatch quick update (plate, unit status) without reopening the booking')

  // ---- Master data got the new values
  await laptop.goto(`${BASE}/data`)
  await laptop.getByText('Công ty Alpha').first().waitFor()
  await laptop.getByRole('button', { name: 'Nhà vận tải' }).click()
  await laptop.getByText('Vận tải Hoàng Gia').first().waitFor()
  await shot(laptop, '07-laptop-master-data')
  ok('Master data contains the newly typed customer and supplier')

  // ---- History on phone includes dispatch change
  await phone.goto(detailUrl)
  await phone.getByText('51C-999.99').first().waitFor()
  await shot(phone, '08-phone-detail-history')
  ok('Phone: history and unit show the dispatch update')

  // ---- Phone: change booking status from the detail page
  await phone.getByRole('button', { name: 'Đổi trạng thái' }).click()
  await phone.getByRole('dialog').getByRole('button', { name: 'Đang vận chuyển' }).click()
  await phone.getByText('Đã cập nhật trạng thái: Đang vận chuyển.').waitFor()
  await phone.locator('.timeline').getByText('Trạng thái').first().waitFor()
  await shot(phone, '10-phone-status-timeline')
  ok('Phone: status changed via dialog; history shown as timeline on phone')

  // ---- Dashboard counts
  await laptop.goto(BASE)
  await laptop.getByText(/^Xe chạy hôm nay và ngày mai/).waitFor() // Gói 2B dashboard
  await shot(laptop, '09-laptop-dashboard')
  ok('Laptop: dashboard renders')

  console.log('\nALL E2E STEPS PASSED')
} catch (e) {
  for (const [n, p] of pages) await p.screenshot({ path: `${SHOTS}/FAIL-${n}.png`, fullPage: true }).catch(() => {})
  throw e
} finally {
  await browser.close()
}
