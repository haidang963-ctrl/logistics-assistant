// E2E màn hình booking laptop (Dang duyệt 22/12/2026, migration 0021). Cần dev server :5173 + PostgREST :3000 trên DB test MỚI, xem e2e/README.md.
import { chromium } from 'playwright'
import crypto from 'node:crypto'
import fs from 'node:fs'

const BASE = 'http://localhost:5173'
const SECRET = process.env.JWT_SECRET ?? 'test-secret-test-secret-test-secret-123456'
const SHOTS = process.env.SHOTS ?? 'e2e/screenshots'
fs.mkdirSync(SHOTS, { recursive: true })
const OWNER = ['11111111-1111-1111-1111-111111111111', 'dang@test.local'], VIEWER = ['33333333-3333-3333-3333-333333333333', 'viewer@test.local']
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
const vn = (d, h) => { const x = new Date(Date.now() + 7 * 3600e3 + d * 864e5).toISOString(); return `${x.slice(8, 10)}/${x.slice(5, 7)}/${x.slice(0, 4)} ${h}` }

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' })
let page
try {
  const [{ org_id }] = await api('organization_members?select=org_id&limit=1')
  await api('customers', { method: 'POST', body: JSON.stringify({ org_id, name: '[TEST] BROTEX', flow: 'brotex_cotton' }) })
  await api('drivers', { method: 'POST', body: JSON.stringify({ org_id, name: 'Tài Xế Một', phone: '0900000001', truck_plate: '50H-000.01' }) })
  page = await open(browser, OWNER, { width: 1440, height: 900 })
  const shot = (n) => page.screenshot({ path: `${SHOTS}/board-${n}.png` })
  const noOverflow = async (w) => must(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `trang tràn ngang: ${w}`)
  const toast = (t) => page.getByText(t).first().waitFor()
  const op = page.getByTestId('open-booking')
  await page.getByRole('link', { name: 'New Booking' }).waitFor()
  must(!(await page.locator('.sidebar nav a', { hasText: /^Booking$/ }).count()), 'sidebar còn mục Booking')

  // ---- 1. New Booking nhập khẩu, 2 xe
  await page.getByRole('link', { name: 'New Booking' }).click()
  const nb = page.getByTestId('new-booking')
  await nb.getByRole('button', { name: 'Lưu booking' }).click()
  await nb.getByText('Cần nhập tên khách hàng.').waitFor()
  await nb.getByLabel('Tên khách hàng').fill('[TEST] KHÁCH NHẬP A')
  await nb.getByLabel('Từ: điểm lấy hàng').fill('CẢNG CÁT LÁI')
  await nb.getByLabel('Đến: điểm giao hàng').fill('KCN PHƯỚC ĐÔNG')
  await nb.getByLabel('Loại hình', { exact: true }).selectOption('Import')
  await nb.getByLabel('Nhà vận tải').fill('NVT 1')
  await nb.getByLabel('Ghi chú', { exact: true }).fill('Xe 2 neo 1 đêm')
  const n1 = nb.getByTestId('unit-1')
  await n1.getByLabel('Loại xe 1').fill('Cont 20')
  await n1.getByLabel('Số container 1').fill('abcu1234567')
  await n1.getByLabel('Pickup dự kiến xe 1').pressSequentially(vn(1, '08:00').replace(/\D/g, ''))
  must(await n1.getByLabel('Pickup dự kiến xe 1').inputValue() === vn(1, '08:00'), 'gõ số liền không tự chèn dấu')
  await n1.getByLabel('Giao dự kiến xe 1').fill(vn(1, '15:00'))
  await n1.getByLabel('Hạn trả rỗng xe 1').fill(vn(5, '17:00'))
  await n1.getByLabel('Tài xế xe 1', { exact: true }).fill('Tài Xế Một')
  must(await n1.getByLabel('SĐT tài xế xe 1').inputValue() === '0900000001', 'chọn tài xế không tự điền SĐT')
  await nb.getByRole('button', { name: 'Thêm xe' }).click()
  const n2 = nb.getByTestId('unit-2')
  must(await n2.getByLabel('Loại xe 2').inputValue() === 'Cont 20', 'xe mới không chép loại xe')
  await n2.getByLabel('Hạn trả rỗng xe 2').fill(vn(7, '17:00'))
  await n2.getByLabel('Pickup dự kiến xe 2').fill('99/99')
  await nb.getByRole('button', { name: 'Lưu booking' }).click()
  await nb.getByText('Có ô ngày giờ chưa đúng').waitFor()
  await n2.getByLabel('Pickup dự kiến xe 2').fill(vn(2, '08:00'))
  await n2.getByLabel('Giao dự kiến xe 2').fill(vn(2, '15:00'))
  await shot('new')
  await nb.getByRole('button', { name: 'Lưu booking' }).click()
  await op.waitFor()
  const id = page.url().split('/').pop()
  let us = await api(`booking_units?booking_id=eq.${id}&order=seq`)
  must(us.length === 2 && us[0].container_no === 'ABCU1234567' && us[0].truck_plate === '50H-000.01', 'xe lưu sai')
  must(us[0].empty_return_at !== us[1].empty_return_at && us[1].empty_return_at, 'hạn trả rỗng riêng từng xe')
  must((await api(`reminders?booking_id=eq.${id}&status=eq.open&source=in.(booking_empty_return,unit_empty_return)`)).length === 2, 'nhắc việc trả rỗng: 1 chung + 1 riêng xe 2')
  ok('New Booking nhập khẩu 2 xe: kiểm ô thiếu / ngày sai, tài xế tự điền, hạn riêng từng xe có nhắc việc riêng')

  // ---- 2. Ngày dự kiến gom theo xe
  const dates = op.getByTestId('head-dates')
  must(/1 xe: .*08:00/.test((await dates.innerText()).replace(/\n/g, ' ')) && (await dates.locator('div').count()) === 2, `gom ngày sai: ${await dates.innerText()}`)
  await noOverflow('mở booking')
  await shot('import')
  ok('Ngày dự kiến ở đầu booking tự gom từ các xe')

  // ---- 3. Tiến độ
  const u1 = op.getByTestId('unit-1')
  await u1.getByRole('button', { name: /Đang giao hàng/ }).click()
  await page.waitForFunction(() => document.querySelector('[data-testid="unit-1"] [aria-current=step]')?.textContent.includes('Đang giao'))
  must((await u1.getByLabel('Pickup thực tế xe 1').inputValue()).length === 16, 'bấm mốc không ghi giờ thực tế')
  await u1.getByRole('button', { name: /Chờ lấy hàng/ }).click()
  await page.getByText('Giờ pickup thực tế đã ghi sẽ bị xoá').waitFor()
  await page.getByRole('button', { name: 'Lùi lại' }).click()
  await page.waitForFunction(() => document.querySelector('[data-testid="unit-1"] [aria-current=step]')?.textContent.includes('Chờ lấy'))
  await u1.getByLabel('Kiểm hoá').check()
  await u1.getByRole('button', { name: /Chờ kiểm hoá/ }).waitFor()
  await u1.getByLabel('Pickup thực tế xe 1').fill(vn(-1, '08:30'))
  await u1.getByLabel('Giao thực tế xe 1').fill(vn(-1, '07:00'))
  await u1.getByRole('button', { name: 'Lưu xe 1' }).click()
  await op.getByText('Giờ giao thực tế không được trước').waitFor()
  await u1.getByLabel('Giao thực tế xe 1').fill('')
  await u1.getByRole('button', { name: 'Lưu xe 1' }).click()
  await toast('Đã lưu xe 1.')
  us = await api(`booking_units?booking_id=eq.${id}&order=seq`)
  must(us[0].inspection && us[0].packed_at && us[0].cont_stage === 'waiting_inspection', `lưu giờ thực tế: ${us[0].cont_stage}`)
  ok('Bấm mốc tự ghi giờ, lùi hỏi lại, sửa tay giờ thực tế, tick Kiểm hoá thêm mốc')

  // ---- 4. Sửa booking + khu vực đóng hàng, cùng lúc với một thẻ xe đang sửa dở
  await op.getByTestId('unit-2').getByLabel('Số seal 2').fill('sl9')
  await op.getByRole('button', { name: 'Sửa booking' }).click()
  await op.getByRole('button', { name: 'Khu vực đóng hàng' }).click()
  await op.getByLabel('Khu C').check(); await op.getByLabel('Khu A').check(); await op.getByLabel('Khu khác').fill('Kho 3')
  await page.keyboard.press('Escape')
  await op.getByRole('button', { name: 'Lưu booking' }).click()
  await toast(/Đã lưu BK/)
  await op.getByText('[TEST] KHÁCH NHẬP A - Khu A, C, Kho 3').waitFor()
  us = await api(`booking_units?booking_id=eq.${id}&order=seq`)
  must(us[1].seal_no === 'SL9' && us[0].inspection && us[0].packed_at, 'Lưu booking phải lưu cả thẻ xe đang sửa và giữ xe khác')
  ok('Sửa booking tại chỗ, chọn nhiều khu vực, lưu luôn thẻ xe đang sửa')

  // ---- 5. Thêm xe 3, 4: nút + cạnh tên xe cuối, thanh trượt
  await op.getByRole('button', { name: 'Thêm xe' }).click()
  await op.getByTestId('unit-3').getByRole('button', { name: 'Lưu xe 3' }).click()
  await toast('Đã thêm xe 3.')
  await op.getByRole('button', { name: 'Thêm xe' }).click()
  await page.waitForTimeout(700)
  const strip = await op.getByTestId('unit-strip').evaluate((e) => ({ over: e.scrollWidth > e.clientWidth + 20, end: e.scrollLeft + e.clientWidth >= e.scrollWidth - 3 }))
  must(strip.over && strip.end, 'thẻ xe 4 phải tự trượt vào')
  const [a, c] = [await op.locator('.cong').boundingBox(), await op.getByTestId('unit-4').locator('.lb').boundingBox()]
  must(a.x > c.x + c.width && a.x - c.x - c.width < 16, 'nút + phải nằm cạnh tên xe cuối')
  await op.getByTestId('unit-4').getByRole('button', { name: 'Lưu xe 4' }).click()
  await toast('Đã thêm xe 4.')
  await noOverflow('4 xe')
  await shot('4-xe')
  await op.getByTestId('unit-4').getByRole('button', { name: 'Huỷ xe' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Huỷ xe' }).click()
  await op.getByTestId('unit-4').getByText('Đã huỷ xe').waitFor()
  await op.getByText('3 × Cont 20', { exact: false }).first().waitFor()
  await op.getByTestId('unit-4').getByRole('button', { name: 'Mở lại xe' }).click()
  await op.getByTestId('unit-4').getByText('Đã huỷ xe').waitFor({ state: 'detached' })
  ok('Thêm xe thứ 4 tự trượt, nút + cạnh xe cuối; huỷ xe và mở lại')

  // ---- 6. Chưa lưu thì hỏi
  await op.getByTestId('unit-1').getByLabel('Số seal 1').fill('XX')
  await op.getByRole('button', { name: 'Thu lại' }).click()
  await page.getByRole('button', { name: 'Ở lại' }).click()
  must(await op.getByTestId('unit-1').getByLabel('Số seal 1').inputValue() === 'XX', 'Ở lại phải giữ chữ đang gõ')
  await op.getByRole('button', { name: 'Thu lại' }).click()
  await page.getByRole('button', { name: 'Bỏ thay đổi' }).click()
  await op.waitFor({ state: 'detached' })
  ok('Thu lại khi chưa lưu: hỏi trước')

  // ---- 6b. Tên khách: bấm mở, bấm lần nữa thu; tiêu đề cột đứng yên khi cuộn
  await page.getByRole('link', { name: /KHÁCH NHẬP A/ }).click()
  await op.waitFor()
  const hdTop = () => page.locator('.hd').evaluate((e) => e.getBoundingClientRect().top)
  await page.evaluate(() => window.scrollTo(0, 160)); await page.waitForTimeout(100)
  const t1 = await hdTop()
  await page.evaluate(() => window.scrollTo(0, 110)); await page.waitForTimeout(100)
  must(await page.evaluate(() => window.scrollY) > 100 && t1 === await hdTop() && t1 > 40 && t1 < 80, `tiêu đề cột phải đứng yên: ${t1}`)
  await shot('cuon')
  await page.evaluate(() => window.scrollTo(0, 0))
  await op.getByRole('button', { name: /KHÁCH NHẬP A/ }).click()
  await op.waitFor({ state: 'detached' })
  const side = page.locator('.sidebar')
  const [lg, bl, hm] = [await side.locator('.brand-mark img').boundingBox(), await side.locator('.bell').boundingBox(), await side.locator('nav a').first().boundingBox()]
  must(lg && lg.y < hm.y && bl.y > hm.y, 'logo ở đầu, chuông dưới Tổng quan')
  await side.locator('.bell').click(); await page.getByRole('dialog').getByRole('heading', { name: 'Thông báo' }).waitFor(); await page.getByRole('dialog').getByRole('button', { name: 'Đóng' }).first().click()
  const fits = async (w) => {
    await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(120)
    must(await page.evaluate(() => document.querySelector('.row .chev').getBoundingClientRect().right <= document.querySelector('.box').getBoundingClientRect().right), `cột tràn khỏi bảng ở ${w}px`)
  }
  for (const w of [1920, 1536, 1440, 1366, 1335, 1280, 1070, 900]) await fits(w)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: 'Mở rộng menu' }).click()
  for (const w of [1920, 1536, 1500, 1366, 1250, 1120, 1440]) await fits(w)
  const [tb, nw] = [await page.locator('.sr').boundingBox(), await page.getByRole('link', { name: 'New Booking' }).boundingBox()]
  must(tb.y === nw.y, 'thanh trên phải một dòng khi mở rộng menu')
  await shot('menu-rong')
  await page.getByRole('button', { name: 'Thu gọn menu' }).click()
  ok('Tên khách bấm mở / thu; tiêu đề cột đứng yên; logo ở đầu, chuông mở được')

  // ---- 7. Chi phí
  await page.getByTestId('bk-row').first().click()
  await op.waitFor()
  await op.getByRole('tab', { name: /Chi phí/ }).click()
  await op.getByRole('button', { name: 'Thêm khoản phí' }).click()
  const f1 = op.getByTestId('fee-row').nth(0)
  await f1.getByLabel('Loại phí').selectOption('lift')
  await f1.getByLabel('Số tiền').fill('500000'); await page.keyboard.press('Tab')
  await op.getByRole('button', { name: 'Thêm khoản phí' }).click()
  const f2 = op.getByTestId('fee-row').nth(1)
  await f2.getByLabel('Loại phí').selectOption('cont_deposit')
  await f2.getByLabel('Cược').waitFor()
  await f2.getByLabel('Số tiền').fill('2000000'); await page.keyboard.press('Tab')
  await op.locator('.sum').getByText('2.500.000').waitFor()
  await op.locator('.sum').getByText('2.000.000').waitFor()
  await op.getByLabel('Giá bán xe 1').fill('3500000'); await page.keyboard.press('Tab')
  await op.getByLabel('Giá mua xe 1').fill('3000000'); await page.keyboard.press('Tab')
  await op.locator('.cuoc').getByText('500.000', { exact: true }).waitFor()
  await shot('chi-phi')
  ok('Chi phí: phí nâng hạ, cược cont Đang giữ, tổng; giá bán / mua / lãi')

  // ---- 8. Nhắc việc, Khác
  await op.getByRole('tab', { name: /Nhắc việc/ }).click()
  await op.locator('.nv').getByText('Hạn trả rỗng').first().waitFor()
  const before = await op.locator('.nv tbody tr').count()
  await op.locator('.nv input[type=checkbox]').first().click()
  await page.waitForFunction((n) => document.querySelectorAll('.nv tbody tr').length < n, before)
  await shot('nhac-viec')
  await op.getByRole('tab', { name: 'Khác' }).click()
  await op.getByLabel('Ghi chú nội bộ').fill('nội bộ thử')
  await op.locator('.khac').getByRole('button', { name: 'Lưu', exact: true }).click()
  await toast('Đã lưu.')
  await op.locator('.khac table').getByText('nội bộ thử').waitFor()
  await shot('khac')
  await op.getByRole('button', { name: 'Huỷ booking' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Huỷ booking' }).click()
  await op.getByRole('button', { name: 'Mở lại booking' }).click()
  await op.getByRole('button', { name: 'Huỷ booking' }).waitFor()
  await op.getByLabel('Ghi chú', { exact: true }).fill('Ghi chú mới')
  await page.keyboard.press('Control+Enter')
  await toast('Đã lưu ghi chú.')
  ok('Nhắc việc tick xong; Khác: ghi chú nội bộ, lịch sử, huỷ / mở lại booking; Ghi chú tự lưu khi rời ô')

  // ---- 9. Brotex: 2 tài xế, neo chờ CO
  await op.getByRole('button', { name: 'Thu lại' }).click()
  await page.getByRole('link', { name: 'New Booking' }).click()
  await nb.getByLabel('Tên khách hàng').fill('[TEST] BROTEX')
  await nb.getByLabel('Loại hình', { exact: true }).selectOption('Export')
  await nb.getByText('Khách Brotex: chọn loại hình Nội địa').waitFor()
  await nb.getByLabel('Loại hình', { exact: true }).selectOption('Domestic')
  must(await n1.getByLabel('Xin CO').isChecked(), 'Brotex mặc định Xin CO')
  must(!(await n1.getByLabel(/Hạn|cắt máng/).count()), 'Brotex không có hạn')
  await n1.getByLabel('Loại xe 1').fill('Cont 40HC')
  await n1.getByLabel('Tài xế đóng hàng xe 1', { exact: true }).fill('Tài Xế Một')
  await n1.getByLabel('Tài xế kéo giao xe 1', { exact: true }).fill('Tài Xế Hai')
  await n1.getByLabel('SĐT tài xế kéo giao xe 1').fill('0900000002')
  await nb.getByRole('button', { name: 'Lưu booking' }).click()
  await nb.getByText('cần ngày giờ đóng dự kiến').waitFor()
  await n1.getByLabel('Đóng dự kiến xe 1').fill(vn(-3, '08:00')); await n1.getByLabel('Giao dự kiến xe 1').fill(vn(1, '08:00'))
  await nb.getByRole('button', { name: 'Lưu booking' }).click()
  await op.waitFor()
  const bx = page.url().split('/').pop()
  let trips = await api(`unit_trips?booking_id=eq.${bx}&order=purpose`)
  must(trips.length === 2 && trips.some((t) => t.purpose === 'deliver' && t.driver_name === 'Tài Xế Hai'), 'lần điều xe Brotex')
  must((await api('drivers?name=eq.Tài Xế Hai')).length === 1, 'tài xế mới phải vào danh sách')
  must(await u1.getByLabel('Tài xế đóng hàng xe 1', { exact: true }).inputValue() === 'Tài Xế Một', 'hiện đúng tài xế đóng hàng')
  await u1.getByLabel('Đóng thực tế xe 1').fill(vn(-3, '10:00'))
  await u1.getByLabel('Tài xế kéo giao xe 1', { exact: true }).fill('Tài Xế Một')
  await u1.getByRole('button', { name: 'Lưu xe 1' }).click()
  await toast('Đã lưu xe 1.')
  await u1.getByRole('button', { name: /Neo chờ CO/ }).click()
  await u1.getByText(/Neo \d ngày/).waitFor()
  trips = await api(`unit_trips?booking_id=eq.${bx}`)
  must(trips.length === 3 && trips.filter((t) => t.state === 'active').length === 2, 'đổi tài xế = lần cũ Đã thay + lần mới')
  await shot('brotex')
  ok('Brotex: cảnh báo loại hình, 2 tài xế thành lần điều xe, đổi tài xế, neo chờ CO có số ngày')

  // ---- 10. Đã giao: giữ chỗ khi đang mở, thu lại thì xuống nhóm Đã giao
  await u1.getByRole('button', { name: /Đã giao hàng/ }).click()
  await page.waitForFunction(() => document.querySelector('[data-testid="open-booking"] .st3')?.textContent === 'Đã giao')
  const order = () => page.locator('.box > *').evaluateAll((l) => l.map((e) => e.classList.contains('grp') ? e.textContent : e.classList.contains('op') ? 'OPEN' : e.classList.contains('row') ? 'row' : '').filter(Boolean))
  must((await order())[1] === 'OPEN', `booking đang mở phải giữ chỗ: ${await order()}`)
  await op.getByRole('button', { name: 'Thu lại' }).click()
  await page.locator('.row.done', { hasText: '[TEST] BROTEX' }).waitFor()
  await shot('bang')
  ok('Giao xong giữ chỗ khi đang mở, thu lại thì mờ và xuống nhóm Đã giao')

  // ---- 11. Loại hình Khác + xuất khẩu
  await page.getByRole('link', { name: 'New Booking' }).click()
  await nb.getByLabel('Tên khách hàng').fill('[TEST] KHÁC')
  await nb.getByLabel('Loại hình', { exact: true }).selectOption('Other')
  await nb.getByLabel('Loại hình khác').fill('Chuyển kho')
  await nb.getByRole('button', { name: 'Lưu booking' }).click()
  await op.getByText('Chuyển kho').waitFor()
  await op.getByRole('button', { name: 'Sửa booking' }).click()
  await op.getByLabel('Loại hình', { exact: true }).selectOption('Export')
  await op.getByLabel('Giờ cắt máng xe 1').fill(vn(3, '12:00'))
  await op.getByRole('button', { name: 'Lưu booking' }).click()
  await toast(/Đã lưu BK/)
  must((await api(`bookings?id=eq.${page.url().split('/').pop()}`))[0].cutoff_at, 'giờ cắt máng lên booking')
  await op.getByText('Xuất khẩu').waitFor()
  ok('Loại hình Khác gõ tay; đổi sang Xuất khẩu, giờ cắt máng')

  // ---- 12. Tìm kiếm, Excel, mở thẳng bằng địa chỉ
  await op.getByRole('button', { name: 'Thu lại' }).click()
  await page.getByLabel('Tìm theo').selectOption('customer')
  await page.getByLabel('Khách hàng', { exact: true }).selectOption('[TEST] KHÁCH NHẬP A')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=bk-row]').length === 1)
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Xuất Excel' }).click()])
  must(/\.xlsx$/.test(dl.suggestedFilename()), 'file Excel')
  await page.getByText('Đã xuất 1 booking').waitFor()
  await page.getByLabel('Tìm theo').selectOption('all')
  await page.getByLabel('Tìm kiếm').fill('abcu123')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=bk-row]').length === 1)
  await page.goto(`${BASE}/bookings/${bx}?q=abcu123`)
  await op.getByText('[TEST] BROTEX').first().waitFor()
  await page.goto(`${BASE}/bookings/${id}/edit`)
  await op.getByRole('button', { name: 'Lưu booking' }).waitFor()
  ok('Lọc theo khách, Excel chỉ booking đang lọc, tìm số cont, mở booking ngoài bộ lọc bằng địa chỉ')

  // ---- 13. Màn hình khác cỡ + chỉ xem
  for (const w of [1366, 1100, 900]) { await page.setViewportSize({ width: w, height: 768 }); await page.waitForTimeout(150); await noOverflow(`${w}px`) }
  await shot('900')
  const v = await open(browser, VIEWER, { width: 1366, height: 768 })
  await v.getByTestId('bk-row').first().click()
  await v.getByTestId('open-booking').waitFor()
  must(!(await v.getByRole('button', { name: /Sửa booking|Lưu xe|Thêm xe|Huỷ/ }).count()) && !(await v.getByRole('link', { name: 'New Booking' }).count()), 'người chỉ xem không được có nút sửa')
  must(await v.getByLabel('Số container 1').isDisabled(), 'ô phải khoá')
  ok('Không tràn ngang ở 1366 / 1100 / 900; người chỉ xem không sửa được')

  // ---- 14. Điện thoại giữ như cũ
  const m = await open(browser, OWNER, { width: 390, height: 844 })
  await m.getByRole('heading', { name: 'Tổng quan' }).waitFor()
  must(!(await m.locator('.bb').count()), 'điện thoại không dùng bảng laptop')
  await m.locator('.bottom-nav').getByRole('link', { name: 'Booking' }).click()
  await m.locator('.pg-card').first().waitFor()
  await m.goto(`${BASE}/bookings/${id}`)
  await m.getByText('[TEST] KHÁCH NHẬP A').first().waitFor()
  await m.screenshot({ path: `${SHOTS}/board-phone.png` })
  ok('Điện thoại vẫn các trang cũ')
  must(!errors.length, `lỗi JS: ${errors.join(' | ')}`)
  console.log('ALL LAPTOP BOARD E2E PASSED')
} catch (e) {
  await page?.screenshot({ path: `${SHOTS}/board-FAIL.png` }).catch(() => {})
  console.error('FAILED:', e.message.slice(0, 900), errors.join(' | '))
  process.exitCode = 1
} finally { await browser.close() }
