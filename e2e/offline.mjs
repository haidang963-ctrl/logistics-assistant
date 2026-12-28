// Xem khi mất mạng, thử trên bản build thật: app và máy chủ dữ liệu KHÁC địa chỉ như trên Production.
// Cần PostgREST :3000 trên DB có sẵn shipment, và bản build: VITE_SUPABASE_URL=http://localhost:5299 VITE_SUPABASE_ANON_KEY=x npx vite build --outDir $DIST
import { chromium } from 'playwright'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import ExcelJS from 'exceljs'
import path from 'node:path'

const DIST = process.env.DIST, SHOTS = process.env.SHOTS ?? 'e2e/screenshots', BASE = 'http://localhost:4188'
const SECRET = process.env.JWT_SECRET ?? 'test-secret-test-secret-test-secret-123456'
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const sub = '11111111-1111-1111-1111-111111111111', email = 'dang@test.local', exp = Math.floor(Date.now() / 1000) + 7200
const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, email, role: 'authenticated', aud: 'authenticated', exp })}`
const session = { access_token: `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`, refresh_token: 'x', token_type: 'bearer', expires_in: 7200, expires_at: exp,
  user: { id: sub, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } }
const must = (c, m) => { if (!c) throw new Error(m) }
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }

const site = http.createServer((q, r) => {
  let f = path.join(DIST, path.normalize(new URL(q.url, BASE).pathname))
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html')
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(r)
}).listen(4188)
const db = http.createServer((q, r) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }
  if (q.method === 'OPTIONS') { r.writeHead(204, cors); return r.end() }
  if (!q.url.startsWith('/rest/v1/')) { r.writeHead(404, cors); return r.end('{}') }
  const h = { ...q.headers }; delete h.origin
  q.pipe(http.request({ port: 3000, path: q.url.slice(8), method: q.method, headers: h }, (x) => { r.writeHead(x.statusCode, { ...x.headers, ...cors }); x.pipe(r) }).on('error', () => r.destroy()))
}).listen(5299)
const stop = () => { for (const s of [site, db]) { s.close(); s.closeAllConnections() } }

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' })
let page
try {
  // 0. Dữ liệu cho mọi trang, rồi chụp chữ của từng trang lúc CÓ mạng (máy khác, để máy thử chưa từng mở các trang này)
  const api = async (p, b, method = b ? 'POST' : 'GET') => {
    const r = await fetch(`http://localhost:3000/${p}`, { method, headers: { authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json', prefer: 'return=representation' }, body: b && JSON.stringify(b) })
    const x = await r.text(); if (!r.ok) throw new Error(`${p}: ${x}`); return x ? JSON.parse(x) : null
  }
  const [{ org_id }] = await api('organization_members?select=org_id&limit=1')
  const vn = (d) => new Date(Date.now() + 7 * 36e5 + d * 864e5).toISOString().slice(0, 10), month = vn(0).slice(0, 7)
  const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 2, 15)).toISOString().slice(0, 10)
  if (!(await api('quarantine_lots?select=id')).length) {
    await api('customers', { org_id, name: '[TEST] BEAUTY' })
    for (const [filed_on, lot_code] of [[vn(0), 'LO-NAY'], [last, 'LO-TRUOC']]) await api('quarantine_lots', { org_id, customer_name: '[TEST] BEAUTY', filed_on, lot_code, lot_count: 1, fee_kd: 100000 })
    const at = `${vn(0)}T16:00:00+07:00`
    await api('reminders', { org_id, title: '[TEST] VIEC HOM NAY', kind: 'cutoff', due_at: at, remind_at: at, assigned_to: sub })
  }
  // Giá mua, báo giá, giá theo xe, chuyến Brotex (Dang 28/12: xem được giá khi mất mạng)
  if (!(await api('supplier_rates?select=id')).length) {
    await api('rpc/save_supplier_rate', { p_org: org_id, p_group: null, p_expected_version: null, p_rate: { supplier_name: 'NVT 1', route_from: 'CẢNG CÁT LÁI', route_to: 'KCN PHƯỚC ĐÔNG', vehicle_type: 'Cont 20', base_price: 3812345 } })
    const q = await api('rpc/save_customer_quote', { p_org: org_id, p_id: null, p_expected_version: null, p_quote: { customer_name: '[TEST] KHÁCH NHẬP A' }, p_lines: [{ route_from: 'CẢNG CÁT LÁI', route_to: 'KCN PHƯỚC ĐÔNG', vehicle_type: 'Cont 20', price: 4567890 }] })
    await api('rpc/set_customer_quote_status', { p_id: q.id, p_expected_version: q.version, p_status: 'sent' })
    for (const u of await api('booking_units?select=id,container_no&container_no=eq.ABCU1234567')) {
      await api(`booking_units?id=eq.${u.id}`, { sell_price: 4567890 }, 'PATCH')
      await api('rpc/set_unit_buy_price', { p_unit: u.id, p_trip: null, p_price: 3812345 })
    }
    const [x] = await api('booking_units?select=id,booking_id&container_no=eq.TEST0000001')
    const [brx] = await api(`customers?select=id&name=eq.${encodeURIComponent('[TEST] BROTEX')}`)
    await api(`bookings?id=eq.${x.booking_id}`, { customer_id: brx.id }, 'PATCH')
    await api('rpc/add_trip', { p_unit: x.id, p_purpose: 'pack', p_trip_at: `${vn(0)}T10:00:00+07:00`, p_supplier_name: 'NVT 2', p_driver_name: 'Tài Xế Một', p_driver_phone: '0900000001', p_truck_plate: '50H-000.01', p_notes: null })
  }
  const [{ id: quoteId }] = await api('customer_quotes?select=id')
  const PAGES = [['/quotations', '3.812.345'], ['/quotations?phan=khach', 'KHÁCH NHẬP A'], [`/print/quote/${quoteId}`, '4.567.890'], ['/phi-cang', '572.000'], ['/kiem-dich', 'LO-NAY'], ['/calendar', 'HD'], ['/calendar?xem=tuan&nguoi=all'], ['/calendar?xem=ngay&nguoi=all', 'VIEC HOM NAY'],
    ['/reminders', 'VIEC HOM NAY'], ['/reports', 'KHÁCH NHẬP A'], ['/?q=ABCU1234567', 'KHÁCH NHẬP A'], ['/?customer=%5BTEST%5D%20BROTEX', 'BROTEX'], ['/?supplier=NVT%201', 'KHÁCH XUẤT B'], ['/?status=open'], ['/data'], ['/more']]
  const PHONE = [['/', 'VIEC HOM NAY'], ['/bookings'], ['/bookings?q=ABCU1234567', 'KHÁCH NHẬP A'], ['/phi-cang', '572.000'], ['/kiem-dich', 'LO-NAY'], ['/calendar'], ['/calendar?phan=lich'], ['/reminders', 'VIEC HOM NAY'], ['/reports', 'KHÁCH NHẬP A']]
  // Ô ngày của Kiểm dịch lúc chỉ xem là chữ, lúc sửa là ô nhập: bỏ ngày ở hai bên
  // Chữ của trang; bỏ phần cố ý khác khi mất mạng (dải báo, nhắc sao lưu, dòng "chỉ xem", số chuông, nút Thêm dòng)
  const textOf = async (pg, href) => {
    await pg.goto(BASE + href); await pg.locator('main, .print-page').first().waitFor()
    let was = '', now = ''
    for (let i = 0, same = 0; i < 40 && same < 3; i++) {
      await pg.waitForTimeout(200); was = now
      now = await pg.evaluate(() => { const src = document.querySelector('main, .print-page'), m = src.cloneNode(true), vals = [...src.querySelectorAll('input, select, textarea')].map((x) => x.type === 'checkbox' ? x.checked : x.value).join('|'); m.querySelectorAll('[data-testid=offline-banner], [data-testid=backup-remind], .page-subtitle, .cal-bell, style, script').forEach((x) => x.remove())
        m.querySelectorAll('button').forEach((x) => x.textContent.includes('Thêm dòng') && x.remove())
        return `${m.textContent} ## ${vals}`.replace(/\s+/g, ' ').trim() })
      same = now && now === was && !/Đang tải/.test(now) ? same + 1 : 0
    }
    // Phí cảng: tên phí, người trả là ô chọn khi sửa → so mã shipment, số cont, số tiền, danh sách khách
    if (href.startsWith('/phi-cang')) return [...new Set(now.match(/HD\d+-\d+|[A-Z]{4}\d{7}|\d{1,3}(?:\.\d{3})+|\[TEST\] [^[\]]{4}/g))].sort().join(' ')
    return href.startsWith('/kiem-dich') ? now.replace(/\d\d\/\d\d\/\d{4}\|*/g, '').replace(/×/g, '') : now
  }
  // Bấm từng nút Excel, đọc lại file: lúc mất mạng phải giống từng ô lúc có mạng
  const XLS = [['Shipment', '/', 'button[title^="Chỉ các shipment"]'], ['Shipment lọc khách', '/?customer=%5BTEST%5D%20BROTEX', 'button[title^="Chỉ các shipment"]'], ['Brotex pickup', '/', 'button:has-text("Brotex pickup")'],
    ['Port fees', '/phi-cang', 'button:has-text("Xuất Excel")'], ['Quarantine', '/kiem-dich', 'button:has-text("Xuất Excel")'], ['Reports', '/reports', 'button:has-text("Xuất Excel")'],
    ['Giá nhà vận tải', '/quotations', 'button[title^="Các giá đang lọc"]'], ['Danh sách báo giá', '/quotations?phan=khach', 'button[title^="Các phiếu đang lọc"]'], ['Phiếu báo giá', '/quotations?phan=khach', 'button:has-text("Xuất Excel")', '[data-testid=quote-table] tbody tr']]
  const excels = async (pg) => {
    const out = {}
    for (const [name, href, btn, first] of XLS) {
      await textOf(pg, href)
      if (first) await pg.locator(first).first().click()
      const [d] = await Promise.all([pg.waitForEvent('download').catch(() => { throw new Error(`${name}: không tải được file Excel`) }), pg.locator(btn).first().click()])
      const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(await d.path())
      out[name] = JSON.stringify([d.suggestedFilename(), ...wb.worksheets.map((w) => [w.name, w.getSheetValues()])])
      must(/TEST|3812345/.test(out[name]), `${name}: file không có dữ liệu`)
    }
    return out
  }
  const phoneView = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
  const wants = {}
  await Promise.all([['laptop', PAGES, { viewport: { width: 1440, height: 900 } }], ['phone', PHONE, phoneView]].map(async ([k, list, opt]) => {
    const c = await browser.newContext({ ...opt, serviceWorkers: 'block' }), pg = await c.newPage()
    await pg.goto(BASE); await pg.evaluate((s) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)), session)
    wants[k] = {}
    for (const [href, has] of list) { const x = wants[k][href] = await textOf(pg, href); if (has) must(x.includes(has), `có mạng, ${k} ${href} thiếu "${has}": ${x.slice(0, 300)}`) }
    if (k === 'laptop') wants.excel = await excels(pg)
    await c.close()
  }))
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'allow' })
  page = await ctx.newPage(); page.setDefaultTimeout(15000)
  await page.goto(BASE)
  await page.evaluate((s) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)), session)
  await page.goto(BASE)
  await page.getByTestId('bk-row').first().waitFor()
  await page.waitForFunction(() => localStorage.getItem('la-offline-at-4'), null, { timeout: 30000 })
  const links = await page.locator('[data-testid=bk-row] a.cus').evaluateAll((l) => l.map((a) => a.getAttribute('href')))
  const bad = await page.evaluate(async () => (await (await caches.open('la-data')).keys()).map((k) => k.url).filter((u) => /buy_price_viewers|audit_logs|export_history/.test(u)))
  must(!bad.length, `giữ dữ liệu không được phép: ${bad}`)
  console.log(`✓ 1. có mạng: tải sẵn xong, ${links.length} shipment, không giữ lịch sử thay đổi`)

  stop(); await ctx.setOffline(true)
  const see = async (href) => {
    await page.locator(`a.cus[href="${href}"]`).click()
    await page.getByTestId('open-booking').getByRole('tab', { name: /Xe \/ cont/ }).waitFor()
    must(!(await page.getByText('Không kết nối được máy chủ').count()), `lỗi khi mở ${href}`)
    await page.goBack()
  }
  await page.getByTestId('offline-banner').waitFor()
  for (const h of links) await see(h) // chưa từng mở lúc có mạng
  console.log('✓ 2. mất mạng khi đang mở app: mở được mọi shipment')

  await page.reload(); await page.getByTestId('bk-row').first().waitFor()
  must(await page.locator('a.cus').count() === links.length, 'danh sách thiếu dòng')
  await page.getByTestId('bk-row').first().getByText('Chưa điều xe').first().waitFor() // cột tóm tắt, tiến độ cũng có
  await see(links[0]); await page.locator(`a.cus[href="${links[0]}"]`).click(); await page.getByTestId('open-booking').waitFor()
  await page.screenshot({ path: `${SHOTS}/offline.png` })
  console.log('✓ 3. tắt mở lại app lúc mất mạng: vẫn xem được')

  const errs = []
  const compare = async (k, list) => {
    for (const [href] of list) {
      const got = await textOf(page, href), want = wants[k][href]
      await page.screenshot({ path: `${SHOTS}/off-${k}-${href.replace(/\W+/g, '_')}.png` })
      if (got !== want) { let i = 0; while (got[i] === want[i]) i++; errs.push(`${k} ${href}\n   có mạng:  …${want.slice(Math.max(0, i - 40), i + 120)}\n   mất mạng: …${got.slice(Math.max(0, i - 40), i + 120)}`) }
    }
  }
  await compare('laptop', PAGES)
  const got = await excels(page)
  for (const k in got) must(got[k] === wants.excel[k], `Excel ${k} khác lúc có mạng:\n${wants.excel[k].slice(0, 900)}\n${got[k].slice(0, 900)}`)
  const inA = await page.goto(`${BASE}/?q=ABCU1234567`).then(() => page.locator('a.cus').first().getAttribute('href'))
  await page.goto(BASE + inA); await page.getByTestId('open-booking').getByRole('tab', { name: /Chi phí/ }).click()
  await page.waitForFunction(() => /Lãi cước xe/.test(document.querySelector('[data-testid=open-booking]').textContent) && /3\.812\.345/.test([...document.querySelectorAll('[data-testid=open-booking] input')].map((x) => x.value).join(' ') + document.querySelector('[data-testid=open-booking]').textContent))
  await page.goto(`${BASE}/backup`); await page.screenshot({ path: `${SHOTS}/off-backup.png` })
  await page.goto(`${BASE}/kiem-dich`); await page.locator('main select').nth(1).selectOption(last.slice(0, 7)) // đổi tháng ngay trên trang
  await page.waitForFunction(() => /LO-TRUOC/.test(document.querySelector('main').textContent + [...document.querySelectorAll('main input')].map((x) => x.value)))
  const t0 = Date.now(); await page.goto(`${BASE}/dispatch?ngay=2020-01-01`); await page.waitForTimeout(300)
  await page.waitForFunction(() => !/Đang tải/.test(document.querySelector('main')?.textContent ?? 'Đang tải')); must(Date.now() - t0 < 5000, 'trang không có sẵn dữ liệu: quay quá lâu')
  await page.setViewportSize(phoneView.viewport)
  await compare('phone', PHONE)
  await page.setViewportSize({ width: 1440, height: 900 })
  must(!errs.length, `khác lúc có mạng:\n${errs.join('\n')}`)
  console.log(`✓ 3b. mất mạng, ${PAGES.length} trang laptop + ${PHONE.length} trang điện thoại chưa từng mở: giống hệt lúc có mạng, cả giá mua / báo giá / lãi; ${XLS.length} nút Excel ra file giống từng ô`)

  await page.evaluate(() => { const k = 'sb-localhost-auth-token', s = JSON.parse(localStorage.getItem(k)); s.expires_at = 1000; localStorage.setItem(k, JSON.stringify(s)) })
  const t = Date.now()
  await page.goto(BASE); await page.getByTestId('bk-row').first().waitFor({ timeout: 60000 })
  must(Date.now() - t < 5000, `chờ quá lâu: ${Date.now() - t} ms`)
  must(await page.evaluate(() => JSON.parse(localStorage.getItem('sb-localhost-auth-token')).expires_at) === 1000, 'không được ghi đè giờ hết hạn thật')
  console.log(`✓ 4. phiên đăng nhập đã quá giờ (để máy qua đêm): vẫn xem được, chờ ${((Date.now() - t) / 1000).toFixed(1)} giây`)
  console.log('OFFLINE E2E PASSED')
} catch (e) { console.error('FAILED:', e.message); await page?.screenshot({ path: `${SHOTS}/offline-loi.png` }); process.exitCode = 1 } finally { stop(); await browser.close() }
