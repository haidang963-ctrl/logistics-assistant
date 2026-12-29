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

  const post = (table, body) => api(table, { method: 'POST', body: JSON.stringify({ org_id, ...body }) })
  const [old] = await post('bookings', { customer_name: '[TEST] KHÁCH CŨ', booking_date: today, unit_count: 1, status: 'New', transport_type: 'Domestic', pickup_location: '[TEST] KHO CŨ', delivery_location: '[TEST] KHO CŨ 2', vehicle_type: '[TEST] XE CŨ' })
  await post('booking_units', { booking_id: old.id, seq: 1, status: 'New', driver_name: '[TEST] Tài Cũ', driver_phone: '0900000009', truck_plate: '50H-009' })
  await post('port_fees', { booking_id: old.id, fee_kind: 'lift', amount: 1000, payer: 'us', place: '[TEST] CẢNG CŨ', paid_on: today })

  const page = await open(browser, OWNER, { width: 1366, height: 768 })
  const count = async (t) => { await page.locator('.toolbar .count', { hasText: new RegExp(`^${t}$`) }).waitFor() }
  const texts = (l) => page.getByLabel(l, { exact: true }).locator('option:not([value^="@"])').allTextContents()
  const excel = async () => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Excel', exact: true }).click()])
    const f = `${SHOTS}/${d.suggestedFilename()}`
    await d.saveAs(f)
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f)
    const rows = []; wb.worksheets[0].eachRow((r) => rows.push(r.values.slice(1)))
    return { name: d.suggestedFilename(), rows, text: JSON.stringify(rows) }
  }
  await page.goto(`${BASE}/quotations`)
  await count('5 giá') // vào thẳng bảng giá, không còn thẻ Tra giá
  must(!(await page.getByRole('button', { name: 'Tra giá', exact: true }).count()), 'còn thẻ Tra giá')
  must((await texts('Lọc loại xe')).join() === 'Mọi loại xe,Cont 40,Tải 2T,Tải 5T,Tải 10T', `loại xe: ${await texts('Lọc loại xe')}`)
  must((await texts('Lọc tuyến')).length === 4, `tuyến gộp tên viết khác: ${await texts('Lọc tuyến')}`)
  await page.screenshot({ path: `${SHOTS}/q1-nvt.png` })
  for (const width of [1100, 1280, 1366, 1920]) { // phần đầu gọn: bảng bắt đầu sớm, không tràn ngang
    await page.setViewportSize({ width, height: 768 })
    const h = await page.evaluate(() => document.querySelector('[data-testid=rate-table]').getBoundingClientRect().top - document.querySelector('.qt-page').getBoundingClientRect().top)
    await page.screenshot({ path: `${SHOTS}/q-w${width}.png` })
    must(h <= (width < 1260 ? 135 : 100), `phần đầu cao ${h}px ở ${width}`)
    must(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `tràn ngang ở ${width}`)
    console.log(`  ${width}: phần đầu ${h}px`)
  }
  await page.setViewportSize({ width: 1366, height: 768 })
  const col = () => page.getByTestId('rate-table').locator('tbody tr td:nth-child(3)').allTextContents()
  const sortBy = async (p, label, text) => { await p.getByRole('button', { name: new RegExp(`^${label}( |$)`) }).first().click(); await p.getByRole('menu').getByRole(text === 'Bỏ sắp xếp' ? 'menuitem' : 'menuitemradio', { name: text }).click() }
  const lx = page.getByLabel('Lọc loại xe')
  await lx.selectOption('@xuoi'); must((await col()).join() === 'Cont 40,Tải 2T,Tải 5T,Tải 10T,Tải 10T', `xếp A→Z: ${await col()}`)
  must(await lx.inputValue() === '', 'chọn xếp không đổi ô lọc')
  await lx.selectOption('@nguoc'); must((await col()).join() === 'Tải 10T,Tải 10T,Tải 5T,Tải 2T,Cont 40', `xếp Z→A: ${await col()}`)
  must(!(await page.locator('th button').count()), 'tiêu đề cột chỉ là chữ')
  for (const w of [1100, 1280, 1366, 1920]) { await page.setViewportSize({ width: w, height: 768 }); must(await page.locator('.qt-bar').evaluate((e) => e.scrollWidth <= e.clientWidth + 1), `thanh lọc tràn ở ${w}`); await page.screenshot({ path: `${SHOTS}/q1b-${w}.png` }) }
  await page.setViewportSize({ width: 1366, height: 768 })
  ok('ô lọc có Sắp xếp A → Z / Z → A, giữ giá trị đang lọc')
  await page.getByLabel('Xếp theo đơn giá').selectOption('thap')
  must(/^1,500,000/.test((await page.getByTestId('rate-table').locator('tbody tr td:nth-child(4)').allTextContents())[0]), 'rẻ nhất lên đầu')
  ok('bấm Đơn giá: rẻ nhất lên đầu')
  await page.getByRole('button', { name: 'Thêm giá NVT' }).click()
  const hints = () => page.getByRole('dialog').getByLabel('Điểm lấy hàng', { exact: true }).evaluate((i) => [...document.getElementById(i.dataset.combo).options].map((o) => o.value))
  await page.waitForFunction(() => [...document.querySelectorAll('[role=dialog] datalist option')].some((o) => o.value === 'KHO QUẬN 7'))
  const seen = await hints()
  must(['KCN PHƯỚC ĐÔNG', 'KCN TÂN ĐỨC', 'KHO QUẬN 7'].every((x) => seen.includes(x)) && seen.filter((x) => /c[aả]ng c[aá]t l[aá]i/i.test(x)).length === 1, `gợi ý: ${seen}`)
  // Ô đã có dữ liệu: bấm vào vẫn hiện TẤT CẢ mục, đánh dấu mục đang chọn; gõ thì lọc bỏ dấu; phím mũi tên + Enter; Esc chỉ đóng danh sách
  const box = page.getByRole('dialog').getByLabel('Điểm lấy hàng', { exact: true }), pop = page.getByRole('listbox', { name: 'Gợi ý' })
  await box.click(); const total = await pop.getByRole('option').count(); must(total === seen.length, `hiện ${total}/${seen.length}`)
  await pop.getByRole('option', { name: 'KCN PHƯỚC ĐÔNG', exact: true }).click(); await pop.waitFor({ state: 'detached' })
  must(await box.inputValue() === 'KCN PHƯỚC ĐÔNG', 'chọn vào ô')
  await box.click(); must(await pop.getByRole('option').count() === total, 'ô đã có dữ liệu phải hiện đủ')
  must(await pop.locator('[aria-selected=true]').innerText() === 'KCN PHƯỚC ĐÔNG', 'đánh dấu mục đang chọn')
  await page.screenshot({ path: `${SHOTS}/q5-goi-y.png` })
  await page.keyboard.press('Escape'); await pop.waitFor({ state: 'detached' }); must(await box.isVisible(), 'Esc chỉ đóng danh sách')
  await box.fill('quan 7'); must(await pop.getByRole('option').count() === 1, 'lọc bỏ dấu')
  await box.press('ArrowDown'); await box.press('Enter'); must(await box.inputValue() === 'KHO QUẬN 7', 'chọn bằng phím')
  ok('ô gợi ý: đã có dữ liệu vẫn hiện đủ mục, gõ để lọc, chọn bằng chuột / phím')
  await page.getByRole('dialog').getByRole('button', { name: 'Huỷ', exact: true }).click()
  ok('Thêm giá: gợi ý cả địa điểm đã dùng dù chưa có trong Danh mục')
  await page.getByLabel('Lọc tuyến').selectOption({ label: 'KCN PHƯỚC ĐÔNG → CẢNG CÁT LÁI' }); await count('3 giá')
  await page.getByLabel('Lọc loại xe').selectOption({ label: 'Tải 10T' }); await count('2 giá')
  must(!(await texts('Lọc loại xe')).includes('Cont 40'), 'ô loại xe chỉ còn loại có ở tuyến')
  await page.screenshot({ path: `${SHOTS}/q2-nvt-loc.png` })
  await page.getByLabel('Nhà vận tải', { exact: true }).selectOption('[TEST] NVT B'); await count('1 giá')
  ok('giá NVT: lọc nhà vận tải + tuyến + loại xe cùng lúc')
  const a = await excel()
  must(/^GIA-NVT_NOI-BO_/.test(a.name) && a.rows.at(-1)[0] === '[TEST] NVT B' && a.rows.at(-1)[8] === 2900000 && !a.text.includes('5000000'), a.text)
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

  // Mọi ô gợi ý: tên đã dùng trong shipment / phí nhưng chưa có trong Danh mục
  const opts = (p, label) => p.getByLabel(label, { exact: true }).first().evaluate((i) => [...document.getElementById(i.dataset.combo).options].map((o) => o.value))
  const wants = { 'Tên khách hàng': '[TEST] KHÁCH CŨ', 'Từ: điểm lấy hàng': '[TEST] KHO CŨ', 'Đến: điểm giao hàng': 'KHO QUẬN 7', 'Nhà vận tải': '[TEST] NVT A' }
  const hintsOk = async (p, where) => {
    await p.waitForFunction(() => [...document.querySelectorAll('datalist option')].some((o) => o.value === '[TEST] KHO CŨ'))
    for (const [l, v] of Object.entries(wants)) must((await opts(p, l)).includes(v), `${where}: ô ${l} thiếu ${v}`)
    const all = await p.evaluate(() => [...document.querySelectorAll('datalist option')].map((o) => o.value))
    for (const v of ['[TEST] XE CŨ', '[TEST] Tài Cũ']) must(all.includes(v), `${where}: thiếu ${v}`)
  }
  await post('bookings', { customer_name: 'ĐẠI [TEST]', booking_date: today, unit_count: 1, status: 'New', transport_type: 'Domestic', pickup_location: 'A', transport_at: `${today}T02:00:00Z` })
  await post('bookings', { customer_name: 'AN [TEST]', booking_date: today, unit_count: 1, status: 'New', transport_type: 'Domestic', pickup_location: 'Z', transport_at: `${today}T01:00:00Z` })
  await page.goto(BASE); await page.getByTestId('bk-row').nth(2).waitFor()
  const cus = async () => (await page.getByTestId('bk-row').locator('.cus').allTextContents()).join()
  for (const [l, o, want] of [['Khách · Tuyến', 'A → Z', '[TEST] KHÁCH CŨ,AN [TEST],ĐẠI [TEST]'], ['Khách · Tuyến', 'Z → A', 'ĐẠI [TEST],AN [TEST],[TEST] KHÁCH CŨ'],
    ['Ngày đóng hàng', 'Sớm → Muộn', 'AN [TEST],ĐẠI [TEST],[TEST] KHÁCH CŨ'], ['Ngày đóng hàng', 'Muộn → Sớm', 'ĐẠI [TEST],AN [TEST],[TEST] KHÁCH CŨ'], ['Ngày đóng hàng', 'Bỏ sắp xếp', 'AN [TEST],ĐẠI [TEST],[TEST] KHÁCH CŨ']]) {
    await sortBy(page, l, o); for (let i = 0; i < 20 && (await cus()) !== want; i++) await page.waitForTimeout(50)
    must((await cus()) === want, `${l} ${o}: ${await cus()}`)
  }
  const kt = page.getByRole('button', { name: /^Khách · Tuyến/ })
  await sortBy(page, 'Khách · Tuyến', 'A → Z'); await kt.click(); await page.screenshot({ path: `${SHOTS}/q8-khach-tuyen.png` })
  await page.getByRole('menuitemradio', { name: '[TEST] KHO CŨ → [TEST] KHO CŨ 2' }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=bk-row]').length === 1); must((await cus()) === '[TEST] KHÁCH CŨ', 'lọc đúng tuyến')
  await page.screenshot({ path: `${SHOTS}/q8b-loc-tuyen.png` })
  must(await page.locator('.hd-sorts').evaluate((e) => e.scrollWidth <= e.clientWidth + 1), 'tiêu đề không chồng chữ')
  await kt.click(); await page.getByRole('menuitemradio', { name: 'Mọi tuyến' }).click(); await page.getByTestId('bk-row').nth(2).waitFor()
  await sortBy(page, 'Ngày đóng hàng', 'Sớm → Muộn'); await page.getByRole('button', { name: /^Ngày đóng hàng/ }).click(); await page.screenshot({ path: `${SHOTS}/q7-ship-sort.png` }); await page.keyboard.press('Escape')
  await page.getByTestId('bk-row').first().click(); await page.locator('.op').waitFor(); await page.goBack()
  must((await page.getByRole('button', { name: /^Ngày đóng hàng/ }).innerText()).includes('Sớm→Muộn'), 'mở shipment rồi quay lại vẫn giữ cách xếp')
  ok('Shipments: nút Khách · Tuyến xếp + chọn tuyến, xếp theo ngày đóng hàng; giữ khi mở rồi thu shipment')
  await page.goto(`${BASE}/bookings/new`); await hintsOk(page, 'laptop')
  await page.goto(`${BASE}/phi-cang`)
  await page.waitForFunction(() => [...document.querySelectorAll('select[aria-label="Nơi thu"] option')].some((o) => o.value === '[TEST] CẢNG CŨ'))
  ok('laptop: shipment mới và Port fees gợi ý đủ khách, địa điểm, nhà vận tải, loại xe, tài xế, nơi thu')

  // Kích thước + CBM (0025): nhập chuẩn ở Data, giá tự hiện, sửa riêng trong form, Excel có cột
  await page.goto(`${BASE}/data`)
  await page.getByRole('button', { name: /Loại xe/ }).first().click()
  await page.getByRole('button', { name: /^Thêm/ }).first().click()
  const dlg = page.getByRole('dialog')
  await dlg.locator('.form-grid input').first().fill('Tải 5T')
  await dlg.getByLabel('Dài (m)').fill('6,2'); await dlg.getByLabel('Rộng (m)').fill('2,1')
  await dlg.getByRole('button', { name: 'Lưu' }).click(); await dlg.getByText(/nhập đủ Dài, Rộng, Cao/).waitFor()
  await dlg.getByLabel('Cao (m)').fill('2.2'); must((await dlg.getByTestId('cbm').innerText()) === '28.6 CBM', 'CBM tự tính')
  await page.screenshot({ path: `${SHOTS}/c1-data.png` })
  await dlg.getByRole('button', { name: 'Lưu' }).click(); await page.getByText('28.6 CBM · 6.2 x 2.1 x 2.2 m').first().waitFor()
  await page.goto(`${BASE}/quotations`)
  const r5 = page.locator('tr', { hasText: 'Tải 5T' }).first()
  await r5.getByTestId('rate-cbm').waitFor()
  must((await r5.getByTestId('rate-cbm').innerText()) === '28.6 CBM · 6.2 x 2.1 x 2.2 m', 'giá cũ tự hiện CBM')
  for (const w of [1366, 1440]) { await page.setViewportSize({ width: w, height: 768 }); console.log(`  bảng giá ${w}: tràn ${await page.locator('.table').first().evaluate((e) => e.parentElement.scrollWidth - e.parentElement.clientWidth)}px`) }
  await page.screenshot({ path: `${SHOTS}/c2-list.png` })
  await r5.click(); await page.getByRole('button', { name: /Cập nhật giá/ }).click()
  await dlg.getByLabel('Dài (m)').waitFor(); must((await dlg.getByLabel('Dài (m)').inputValue()) === '6.2', 'form tự điền kích thước')
  await dlg.getByLabel('Dài (m)').fill('6,1'); await dlg.getByText(/Khác chuẩn của loại xe/).waitFor()
  // tiền: phẩy hàng nghìn, tròn đồng; gõ từng phím
  const gia = dlg.getByLabel('Đơn giá', { exact: true })
  await gia.fill(''); await gia.pressSequentially('735012'); must((await gia.inputValue()) === '735,012', `đơn giá gõ: ${await gia.inputValue()}`)
  await page.screenshot({ path: `${SHOTS}/c3-form.png` })
  await dlg.locator('button[type=submit], .btn-primary').last().click()
  await page.locator('[data-testid=rate-cbm]', { hasText: '6.1 x 2.1 x 2.2 m' }).first().waitFor()
  await page.getByText('735,012').first().waitFor()
  const cx = await excel(); const row = cx.rows.find((r) => r[3] === 'Tải 5T')
  must(cx.rows[2].slice(4, 8).join() === 'Dài (m),Rộng (m),Cao (m),CBM' && row.slice(4, 9).join() === '6.1,2.1,2.2,28.2,735012', `Excel kích thước: ${row}`)
  ok('kích thước: chuẩn ở Data, giá tự hiện CBM, sửa riêng một giá, Excel có Dài/Rộng/Cao/CBM')

  // Phí cảng: gõ kiểu cũ dùng chấm vẫn hiểu là hàng nghìn
  await page.goto(`${BASE}/phi-cang`)
  const tien = page.getByLabel('Số tiền').first()
  await tien.click(); await tien.fill('1.250.000'); await tien.press('Enter'); await page.waitForTimeout(600)
  await page.reload(); await page.waitForFunction(() => [...document.querySelectorAll('input[aria-label="Số tiền"]')].some((i) => i.value === '1,250,000'))
  await page.screenshot({ path: `${SHOTS}/c7-phi.png` })
  ok('tiền: 735,012 và 1,250,000 gõ, lưu, tải lại đúng')

  // Dấu sao (0026)
  await page.goto(BASE); await page.getByTestId('bk-row').first().waitFor()
  const star = page.getByTestId('bk-row').first().locator('.sao')
  must((await star.getAttribute('aria-pressed')) === 'false', 'sao mặc định nhạt')
  await Promise.all([page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok()), star.click()])
  must(new URL(page.url()).pathname === '/', 'bấm sao không mở shipment')
  await page.reload(); await page.locator('.sao.on').first().waitFor()
  for (const w of [1200, 1366, 1440]) { await page.setViewportSize({ width: w, height: 768 }); must(await page.locator('.code').evaluateAll((l) => l.every((c) => c.closest('.row').getBoundingClientRect().height < 90 && c.getBoundingClientRect().right <= c.parentElement.nextElementSibling.getBoundingClientRect().left)), `${w}: dòng cao quá / mã đè tên khách`) }
  await page.screenshot({ path: `${SHOTS}/c4-sao.png` })
  ok('dấu sao: bấm thành vàng cam, không mở shipment, tải lại vẫn còn')

  const m = await open(browser, OWNER, { width: 390, height: 844 })
  await m.goto(`${BASE}/quotations`)
  await m.getByLabel('Lọc tuyến').waitFor()
  must(!(await m.getByRole('button', { name: 'Excel', exact: true }).isVisible()), 'điện thoại không có nút Excel ở trang này')
  must(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'tràn ngang')
  await m.screenshot({ path: `${SHOTS}/q4-dt.png` })
  ok('điện thoại: có ô lọc, không tràn ngang')
  await m.goto(`${BASE}/bookings/new`); await hintsOk(m, 'điện thoại')
  await m.getByLabel('Từ: điểm lấy hàng').tap(); await m.getByRole('option', { name: 'KHO QUẬN 7', exact: true }).tap()
  await m.getByLabel('Từ: điểm lấy hàng').tap(); must(await m.getByRole('option').count() > 3, 'điện thoại: hiện đủ mục')
  await m.screenshot({ path: `${SHOTS}/q6-dt-goi-y.png` })
  ok('điện thoại: shipment mới gợi ý đủ')
  await m.goto(`${BASE}/bookings`); await m.locator('.sao.on').first().waitFor()
  await Promise.all([m.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok()), m.locator('.sao.on').first().tap()])
  await m.locator('.sao.on').waitFor({ state: 'detached' }); must(new URL(m.url()).pathname === '/bookings', 'điện thoại: bấm sao không mở shipment')
  await m.locator('.sao').first().tap(); await m.locator('.sao.on').waitFor(); await m.waitForTimeout(500); await m.screenshot({ path: `${SHOTS}/c5-dt-sao.png` })
  await m.goto(`${BASE}/quotations`); await m.getByRole('button', { name: /Thêm giá NVT/ }).tap(); await m.getByTestId('dims').scrollIntoViewIfNeeded(); await m.waitForTimeout(500); await m.screenshot({ path: `${SHOTS}/c6-dt-form.png` })
  must(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'form giá tràn ngang')
  ok('điện thoại: bấm sao và ô kích thước')
  must(!errors.length, errors.join('\n'))
  console.log('QUOTATIONS E2E PASSED')
} finally { await browser.close() }
