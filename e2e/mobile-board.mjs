// E2E booking trên điện thoại 390×844 + lịch chọn ngày laptop (Dang duyệt 23/12/2026). Cần dev server :5173 + PostgREST :3000 trên DB test MỚI, xem e2e/README.md.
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
const dmy = (d) => vn(d, '').trim()
const one = async (q) => (await api(q))[0]
try {
  const [{ org_id }] = await api('organization_members?select=org_id&limit=1')
  await api('customers', { method: 'POST', body: JSON.stringify({ org_id, name: '[TEST] BROTEX', flow: 'brotex_cotton' }) })
  await api('drivers', { method: 'POST', body: JSON.stringify({ org_id, name: 'Tài Xế Một', phone: '0900000001', truck_plate: '50H-000.01' }) })
  page = await open(browser, OWNER, { width: 390, height: 844 })
  const shot = (n) => page.screenshot({ path: `${SHOTS}/mobile-${n}.png` })
  const noOverflow = async (w) => must(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `trang tràn ngang: ${w}`)
  const nb = page.getByTestId('new-booking'), op = page.getByTestId('open-booking')
  const pick = async (name, d, time) => {
    await page.getByLabel(name, { exact: true }).filter({ visible: true }).click()
    const dlg = page.getByRole('dialog')
    if (dmy(d).slice(3) !== dmy(0).slice(3)) await dlg.getByLabel('Tháng sau').click()
    await dlg.getByLabel(dmy(d), { exact: true }).click()
    if (time) await dlg.getByLabel('Giờ', { exact: true }).fill(time)
    await dlg.getByRole('button', { name: 'Xong' }).click()
  }

  // ---- 1. Thứ tự ô New Booking
  await page.goto(BASE + '/bookings/new')
  await nb.waitFor()
  const ys = []
  for (const l of [nb.getByLabel('Tên khách hàng'), nb.getByLabel('Từ: điểm lấy hàng'), nb.getByText('Khu vực đóng hàng'), nb.getByLabel('Loại hình', { exact: true }), nb.getByLabel('Nhà vận tải'), nb.getByLabel('Ghi chú', { exact: true }), nb.getByTestId('unit-1')]) ys.push((await l.first().boundingBox()).y)
  must(ys.every((y, i) => !i || y > ys[i - 1]), `sai thứ tự ô: ${ys}`)
  must(await nb.getByLabel('Loại hình', { exact: true }).locator('option', { hasText: 'Khác' }).isEnabled(), 'thiếu loại hình Khác')
  ok('New Booking đúng thứ tự: Tên khách, Từ/Đến, Khu vực, Loại hình, Nhà vận tải, Ghi chú, Xe')

  // ---- 2. Thiếu tên khách: lỗi hiện trong màn hình
  await nb.getByRole('button', { name: 'Lưu shipment' }).click()
  const box = await nb.getByText('Cần nhập tên khách hàng.').boundingBox()
  must(box && box.y > 0 && box.y + box.height < 844, 'lỗi nằm ngoài màn hình')
  ok('lỗi hiện ngay trên thanh Lưu')

  // ---- 3. Nhập khẩu 1 xe, có hạn trả rỗng; chọn ngày bằng lịch
  await nb.getByLabel('Tên khách hàng').fill('[TEST] KHÁCH NHẬP M')
  await nb.getByLabel('Từ: điểm lấy hàng').fill('CẢNG CÁT LÁI')
  await nb.getByLabel('Đến: điểm giao hàng').fill('KCN PHƯỚC ĐÔNG')
  await nb.locator('.chon button', { hasText: /^A$/ }).click()
  await nb.locator('.chon button', { hasText: /^C$/ }).click()
  await nb.getByLabel('Loại hình', { exact: true }).selectOption('Import')
  await nb.getByLabel('Loại xe 1').fill('Cont 20')
  await nb.getByLabel('Số container 1').fill('abcu1234567')
  await nb.getByLabel('Tài xế xe 1', { exact: true }).fill('Tài Xế Một')
  await pick('Pickup dự kiến xe 1', 1, '0800')
  await pick('Giao dự kiến xe 1', 1, '15:00')
  await pick('Hạn trả rỗng xe 1', 5)
  must((await nb.getByLabel('Hạn trả rỗng xe 1').innerText()) === vn(5, '17:00'), 'ô hạn không tự điền 17:00')
  await noOverflow('new'); await shot('new')
  await nb.getByRole('button', { name: 'Lưu shipment' }).click()
  await op.waitFor()
  const id = page.url().split('/').pop()
  const u1 = await one(`booking_units?select=*&booking_id=eq.${id}`)
  must(Date.parse(u1.pickup_at) === Date.parse(`${dmy(1).split('/').reverse().join('-')}T08:00:00+07:00`), `giờ lưu sai: ${u1.pickup_at}`)
  must((await one(`bookings?select=packing_area&id=eq.${id}`)).packing_area === 'Khu A, C', 'khu vực lưu sai')
  ok('tạo booking nhập khẩu, chọn ngày bằng lịch, lưu đúng giờ VN')

  // ---- 4. Thêm xe vào booking có hạn: chép hạn
  await op.getByRole('button', { name: 'Thêm xe' }).click()
  await page.getByText('Xe 2 / 2').waitFor()
  await op.getByLabel('Loại xe 2').fill('Cont 20')
  await op.getByLabel('Số container 2').fill('ABCU7654321')
  await op.getByRole('button', { name: /^Lưu xe 2/ }).click()
  let us
  for (let i = 0; i < 30; i++) { us = await api(`booking_units?select=*&booking_id=eq.${id}&order=seq`); if (us.length === 2) break; await page.waitForTimeout(200) }
  must(us.length === 2 && us[1].empty_return_at && Date.parse(us[1].empty_return_at) === Date.parse(us[0].empty_return_at), 'xe thêm sau thiếu hạn trả rỗng')
  ok('thêm xe từ điện thoại: hạn trả rỗng chép theo xe trước')

  // ---- 5. Trang riêng của xe: nút Back của máy, chữ đang gõ còn nguyên
  await page.goto(`${BASE}/bookings/${id}`)
  await op.getByLabel('Mở xe 1', { exact: true }).click()
  must(new URL(page.url()).searchParams.get('xe') === '1', 'xe đang mở không nằm trên địa chỉ')
  await op.getByLabel('Số seal 1').fill('SEAL-M')
  await page.goBack()
  await op.getByTestId('unit-row-1').getByText('chưa lưu').waitFor()
  await op.getByLabel('Mở xe 1', { exact: true }).click()
  must(await op.getByLabel('Số seal 1').inputValue() === 'SEAL-M', 'mất chữ đang gõ')
  await shot('xe')
  await op.getByRole('button', { name: /^Lưu xe 1/ }).click()
  for (let i = 0; i < 30; i++) { us = await api(`booking_units?select=*&booking_id=eq.${id}&order=seq`); if (us[0].seal_no) break; await page.waitForTimeout(200) }
  must(us[0].seal_no === 'SEAL-M', 'không lưu được seal')
  ok('mở xe, Back, mở lại: chữ còn, nhãn "chưa lưu", lưu được')

  // ---- 6. Bấm bước tiến độ
  await op.getByRole('button', { name: /Đã giao hàng/ }).filter({ visible: true }).click()
  await page.waitForTimeout(400)
  const save = op.getByRole('button', { name: /^Lưu xe 1/ })
  if (await save.isEnabled()) await save.click()
  for (let i = 0; i < 30; i++) { us = await api(`booking_units?select=*&booking_id=eq.${id}&order=seq`); if (us[0].cont_stage === 'delivered') break; await page.waitForTimeout(200) }
  must(us[0].cont_stage === 'delivered' && us[0].delivered_at, `tiến độ không lưu: ${us[0].cont_stage}`)
  must(us[1].cont_stage !== 'delivered', 'xe 2 bị đổi theo')
  ok('bấm "Đã giao hàng": chỉ xe đó đổi, có giờ thực tế')

  // ---- 6b. Thanh dưới, More, Calendar
  const keep = page.url()
  must((await page.locator('.bottom-nav').locator('a').allInnerTexts()).map((x) => x.trim()).join('|') === 'Home|Shipments|Calendar|Quarantine|Port fees|More', 'thanh dưới')
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 })
    must(await page.locator('.bottom-nav a').evaluateAll((as) => as.every((a) => a.lastElementChild.getBoundingClientRect().width <= a.getBoundingClientRect().width - 2)), `chữ thanh dưới chật ở ${width}`)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.bottom-nav a', { hasText: 'More' }).click()
  await page.getByRole('link', { name: 'Reports' }).click(); await page.getByTestId('rep-kpis').waitFor()
  await page.locator('.bottom-nav a', { hasText: 'Calendar' }).click()
  await page.getByTestId('todo').locator('li').first().waitFor()
  await page.getByRole('button', { name: 'Lịch tháng' }).click(); await page.getByTestId('cal-month').waitFor()
  await page.goto(keep); await op.waitFor()
  if (await op.getByLabel('Số seal 1').count() === 0) await op.getByLabel('Mở xe 1', { exact: true }).click()
  ok('More mở Reports; Calendar có Việc cần làm / Lịch tháng')

  // ---- 7. Rời trang khi chưa lưu
  await op.getByLabel('Số seal 1').fill('KHAC')
  await op.getByLabel('Số seal 1').blur() // đang gõ thì thanh dưới ẩn (bàn phím mở)
  await page.locator('.bottom-nav a', { hasText: 'Shipments' }).click()
  await page.getByText('Chưa lưu thay đổi').waitFor()
  await page.getByRole('button', { name: 'Bỏ thay đổi' }).last().click()
  await page.waitForURL(/\/bookings\/?$/)
  await page.getByText('[TEST] KHÁCH NHẬP M').first().waitFor()
  await noOverflow('danh sách'); await shot('ds')
  ok('rời trang khi chưa lưu thì hỏi lại')

  // ---- 7b. Ô Current chỉ đếm shipment đang chạy, bấm vào ra đúng số đó
  const [src] = await api(`bookings?select=org_id,transport_type,booking_date&id=eq.${id}`)
  const [xong] = await api('bookings', { method: 'POST', body: JSON.stringify({ ...src, customer_name: '[TEST] ĐÃ GIAO', status: 'Delivered' }) })
  const run = (await api('bookings?select=status')).filter((b) => !['Delivered', 'Completed', 'Cancelled'].includes(b.status)).length
  await page.goto(`${BASE}/`)
  const tile = page.getByTestId('tile-list'); await tile.waitFor()
  const n = Number(await tile.locator('.ov-count').textContent().catch(() => 0)) || 0
  must(run > 0 && n === run, `Current ${n}, đang chạy ${run}`)
  await tile.click(); await page.waitForURL(/status=open/)
  await page.getByText(`${n} shipment đang chạy`).waitFor()
  must(await page.locator('.pg-card.k-dg').count() === 0, 'danh sách Current có shipment đã giao')
  // Ghi chú hiện ngay trên thẻ, nằm dưới ngày giao
  await api(`bookings?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ special_instructions: 'Tạm hoãn lịch đóng, chờ chốt hợp đồng với khách rồi mới điều xe' }) })
  await page.reload()
  const gc = page.locator('.pg-card .gc').first(); await gc.waitFor()
  must(await gc.evaluate((n) => n.getBoundingClientRect().top >= n.previousElementSibling.getBoundingClientRect().bottom && n.scrollHeight <= n.clientHeight + 1), 'ghi chú trên thẻ bị cắt hoặc đè chữ')
  await noOverflow('ghi chú trên thẻ'); await shot('ghi-chu')
  await api(`bookings?id=eq.${xong.id}`, { method: 'DELETE' })
  ok('ô Current chỉ đếm shipment đang chạy')

  // ---- 8. Chi phí, Việc, Khác
  await page.goto(`${BASE}/bookings/${id}`)
  for (const t of [/^Chi phí/, /^Việc/, /^Khác/]) { await op.locator('.fold button').filter({ hasText: t }).click(); await page.waitForTimeout(250); await noOverflow(String(t)) }
  await op.locator('.fold button').filter({ hasText: /^Chi phí/ }).click()
  await op.getByRole('button', { name: /Thêm khoản/ }).first().click()
  await page.getByRole('dialog').waitFor(); await shot('phi')
  must((await api(`port_fees?select=id&booking_id=eq.${id}`)).length === 1, 'không thêm được khoản phí')
  const fd = page.getByRole('dialog')
  await fd.getByLabel('Loại phí').fill('Phí cân'); await fd.getByLabel('Loại phí').blur()
  await fd.getByLabel('Số tiền').fill('100000'); await fd.getByLabel('Số tiền').blur()
  await fd.getByLabel('Ai trả').tap(); await shot('ai-tra'); await page.getByRole('option', { name: 'Gõ tên người khác…' }).tap(); await fd.getByLabel('Ai trả').fill('Tài xế Hùng'); await fd.getByLabel('Ai trả').blur()
  await page.locator('.pf-card').getByText('Tài xế Hùng').waitFor(); await noOverflow('người trả'); await shot('phi-nguoi-tra')
  ok('bốn thẻ không tràn; thêm khoản phí mở bảng nhập ngay')

  // ---- 9. Brotex từ điện thoại: có bước Neo chờ CO
  await page.goto(BASE + '/bookings/new')
  await nb.getByLabel('Tên khách hàng').fill('[TEST] BROTEX')
  await nb.getByLabel('Loại xe 1').fill('Cont 40HC')
  await nb.getByRole('button', { name: 'Lưu shipment' }).click()
  await op.waitFor()
  const bx = await one(`booking_units?select=need_co&booking_id=eq.${page.url().split('/').pop()}`)
  must(bx.need_co === true, 'Brotex tạo từ điện thoại mất Neo chờ CO')
  ok('Brotex tạo từ điện thoại có Neo chờ CO')

  // ---- 9b. Xoá xe đã huỷ, nhân bản
  await page.goto(`${BASE}/bookings/${id}`); await op.getByTestId('unit-row-1').waitFor()
  const n0 = await op.locator('[data-testid^=unit-row-]').count()
  await op.getByRole('button', { name: 'Thêm xe' }).click()
  const last = op.getByTestId(`unit-${n0 + 1}`)
  await last.getByRole('button', { name: `Lưu xe ${n0 + 1}` }).click()
  await last.getByRole('button', { name: 'Huỷ xe' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Huỷ xe' }).click()
  await last.getByRole('button', { name: 'Xoá xe' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Xoá xe' }).click()
  await page.getByText(`Đã xoá xe ${n0 + 1}.`).waitFor(); await op.getByTestId('unit-row-1').waitFor()
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid^=unit-row-]').length === n, n0)
  await page.screenshot({ path: `${process.env.SHOTS ?? 'e2e/screenshots'}/m-dau.png` })
  await op.getByTestId('copy-booking').click()
  must(await nb.getByLabel('Tên khách hàng').inputValue(), 'nhân bản trên điện thoại: có tên khách')
  must(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nhân bản tràn ngang')
  ok('điện thoại: xoá xe đã huỷ về lại danh sách xe; nhân bản điền sẵn')

  // ---- 10. Chỉ xem
  const v = await open(browser, VIEWER, { width: 390, height: 844 })
  await v.goto(`${BASE}/bookings/${id}`)
  await v.getByTestId('unit-row-1').waitFor()
  must(!(await v.getByRole('button', { name: /^(Sửa|Thêm xe)$/ }).count()), 'người chỉ xem thấy nút sửa')
  await v.goto(BASE + '/bookings/new')
  await v.getByText('Tài khoản chỉ xem').waitFor()
  ok('tài khoản chỉ xem không có nút sửa / thêm')

  // ---- 11. Lịch trên laptop
  page = await open(browser, OWNER, { width: 1440, height: 900 })
  await page.getByRole('link', { name: 'New shipment' }).click()
  const lb = page.getByTestId('new-booking')
  const p1 = lb.getByLabel('Đóng dự kiến xe 1'), cal = page.locator('.lich-noi')
  await p1.click(); await cal.waitFor()
  const a = await p1.boundingBox(), c = await cal.boundingBox()
  must(Math.abs(c.x - a.x) < 3 && (c.y >= a.y + a.height || c.y + c.height <= a.y), 'lịch không nằm sát ô')
  await page.screenshot({ path: `${SHOTS}/laptop-lich.png` })
  await cal.getByLabel(dmy(0), { exact: true }).click()
  must(!(await cal.count()), 'chọn ngày xong lịch không đóng')
  await page.keyboard.type('0930')
  must(await p1.inputValue() === vn(0, '09:30'), `gõ giờ sau khi chọn ngày: ${await p1.inputValue()}`)
  await p1.click(); await cal.waitFor()
  await cal.getByLabel(dmy(1), { exact: true }).click()
  must(await p1.inputValue() === vn(1, '09:30'), 'đổi ngày làm mất giờ cũ')
  await p1.click(); await cal.waitFor(); await page.keyboard.press('Escape')
  must(!(await cal.count()), 'Esc không đóng lịch')
  await p1.click(); await cal.waitFor(); await lb.getByLabel('Tên khách hàng').click()
  must(!(await cal.count()), 'bấm ra ngoài không đóng lịch')
  await p1.click(); await p1.fill(vn(2, '10:00'))
  must(await cal.locator('[aria-pressed="true"]').getAttribute('aria-label') === dmy(2), 'gõ tay lịch không nhảy theo')
  ok('lịch laptop: mở dưới ô, chọn ngày rồi gõ giờ, giữ giờ cũ, Esc / bấm ngoài đóng, gõ tay được')
  must(!errors.length, `lỗi JS: ${errors.join(' | ')}`)
  console.log('ĐẠT')
} catch (e) {
  console.error('✗', e.message)
  await page?.screenshot({ path: `${SHOTS}/mobile-loi.png` }).catch(() => {})
  process.exitCode = 1
} finally { await browser.close() }
