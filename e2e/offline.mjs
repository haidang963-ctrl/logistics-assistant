// Xem khi mất mạng, thử trên bản build thật: app và máy chủ dữ liệu KHÁC địa chỉ như trên Production.
// Cần PostgREST :3000 trên DB có sẵn shipment, và bản build: VITE_SUPABASE_URL=http://localhost:5299 VITE_SUPABASE_ANON_KEY=x npx vite build --outDir $DIST
import { chromium } from 'playwright'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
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
  const PAGES = [['/phi-cang', '572.000'], ['/kiem-dich', 'LO-NAY'], ['/calendar', 'HD'], ['/calendar?xem=tuan&nguoi=all'], ['/calendar?xem=ngay&nguoi=all', 'VIEC HOM NAY'],
    ['/reminders', 'VIEC HOM NAY'], ['/reports', 'KHÁCH NHẬP A'], ['/?q=ABCU1234567', 'KHÁCH NHẬP A'], ['/?customer=%5BTEST%5D%20BROTEX', 'BROTEX'], ['/?supplier=NVT%201', 'KHÁCH XUẤT B'], ['/?status=open'], ['/data'], ['/more']]
  const PHONE = [['/', 'VIEC HOM NAY'], ['/bookings'], ['/bookings?q=ABCU1234567', 'KHÁCH NHẬP A'], ['/phi-cang', '572.000'], ['/kiem-dich', 'LO-NAY'], ['/calendar'], ['/calendar?phan=lich'], ['/reminders', 'VIEC HOM NAY'], ['/reports', 'KHÁCH NHẬP A']]
  // Ô ngày của Kiểm dịch lúc chỉ xem là chữ, lúc sửa là ô nhập: bỏ ngày ở hai bên
  // Chữ của trang; bỏ phần cố ý khác khi mất mạng (dải báo, nhắc sao lưu, dòng "chỉ xem", số chuông, nút Thêm dòng, doanh thu / lãi)
  const textOf = async (pg, href) => {
    await pg.goto(BASE + href); await pg.locator('main').waitFor()
    let was = '', now = ''
    for (let i = 0, same = 0; i < 40 && same < 3; i++) {
      await pg.waitForTimeout(200); was = now
      now = await pg.evaluate(() => { const src = document.querySelector('main'), m = src.cloneNode(true), vals = [...src.querySelectorAll('input, select, textarea')].map((x) => x.type === 'checkbox' ? x.checked : x.value).join('|'); m.querySelectorAll('[data-testid=offline-banner], [data-testid=backup-remind], [data-testid=rep-off], .page-subtitle, .cal-bell, style, script').forEach((x) => x.remove())
        m.querySelectorAll('button').forEach((x) => x.textContent.includes('Thêm dòng') && x.remove())
        m.querySelectorAll('[data-testid=rep-kpis] > *, .ch-2 > *').forEach((x) => /^(Doanh thu|Lãi)/.test(x.textContent.trim()) && x.remove()); return `${m.textContent} ## ${vals}`.replace(/\s+/g, ' ').trim() })
      same = now && now === was && !/Đang tải/.test(now) ? same + 1 : 0
    }
    // Phí cảng: tên phí, người trả là ô chọn khi sửa → so mã shipment, số cont, số tiền, danh sách khách
    if (href.startsWith('/phi-cang')) return [...new Set(now.match(/HD\d+-\d+|[A-Z]{4}\d{7}|\d{1,3}(?:\.\d{3})+|\[TEST\] [^[\]]{4}/g))].sort().join(' ')
    return href.startsWith('/kiem-dich') ? now.replace(/\d\d\/\d\d\/\d{4}\|*/g, '').replace(/×/g, '') : now
  }
  const phoneView = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
  const wants = {}
  await Promise.all([['laptop', PAGES, { viewport: { width: 1440, height: 900 } }], ['phone', PHONE, phoneView]].map(async ([k, list, opt]) => {
    const c = await browser.newContext({ ...opt, serviceWorkers: 'block' }), pg = await c.newPage()
    await pg.goto(BASE); await pg.evaluate((s) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)), session)
    wants[k] = {}
    for (const [href, has] of list) { const x = wants[k][href] = await textOf(pg, href); if (has) must(x.includes(has), `có mạng, ${k} ${href} thiếu "${has}": ${x.slice(0, 300)}`) }
    await c.close()
  }))
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'allow' })
  page = await ctx.newPage(); page.setDefaultTimeout(15000)
  await page.goto(BASE)
  await page.evaluate((s) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)), session)
  await page.goto(BASE)
  await page.getByTestId('bk-row').first().waitFor()
  await page.waitForFunction(() => localStorage.getItem('la-offline-at-3'), null, { timeout: 30000 })
  const links = await page.locator('[data-testid=bk-row] a.cus').evaluateAll((l) => l.map((a) => a.getAttribute('href')))
  const bad = await page.evaluate(async () => (await (await caches.open('la-data')).keys()).map((k) => k.url).filter((u) => /unit_buy_prices|supplier_rates|customer_quotes|audit_logs/.test(u)))
  must(!bad.length, `giữ dữ liệu không được phép: ${bad}`)
  console.log(`✓ 1. có mạng: tải sẵn xong, ${links.length} shipment, không giữ giá mua / lịch sử`)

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
  await page.goto(`${BASE}/quotations`); await page.getByText('Quotations chỉ xem được khi có mạng').waitFor()
  must(!(await page.getByText('Bạn chưa được xem giá mua').count()), 'báo sai quyền xem giá')
  await page.goto(`${BASE}/kiem-dich`); await page.locator('main select').nth(1).selectOption(last.slice(0, 7)) // đổi tháng ngay trên trang
  await page.waitForFunction(() => /LO-TRUOC/.test(document.querySelector('main').textContent + [...document.querySelectorAll('main input')].map((x) => x.value)))
  const t0 = Date.now(); await page.goto(`${BASE}/dispatch?ngay=2020-01-01`); await page.waitForTimeout(300)
  await page.waitForFunction(() => !/Đang tải/.test(document.querySelector('main')?.textContent ?? 'Đang tải')); must(Date.now() - t0 < 5000, 'trang không có sẵn dữ liệu: quay quá lâu')
  await page.setViewportSize(phoneView.viewport)
  await compare('phone', PHONE)
  await page.setViewportSize({ width: 1440, height: 900 })
  must(!errs.length, `khác lúc có mạng:\n${errs.join('\n')}`)
  console.log(`✓ 3b. mất mạng, ${PAGES.length} trang laptop + ${PHONE.length} trang điện thoại chưa từng mở: giống hệt lúc có mạng; Quotations báo đúng`)

  await page.evaluate(() => { const k = 'sb-localhost-auth-token', s = JSON.parse(localStorage.getItem(k)); s.expires_at = 1000; localStorage.setItem(k, JSON.stringify(s)) })
  const t = Date.now()
  await page.goto(BASE); await page.getByTestId('bk-row').first().waitFor({ timeout: 60000 })
  must(Date.now() - t < 5000, `chờ quá lâu: ${Date.now() - t} ms`)
  must(await page.evaluate(() => JSON.parse(localStorage.getItem('sb-localhost-auth-token')).expires_at) === 1000, 'không được ghi đè giờ hết hạn thật')
  console.log(`✓ 4. phiên đăng nhập đã quá giờ (để máy qua đêm): vẫn xem được, chờ ${((Date.now() - t) / 1000).toFixed(1)} giây`)
  console.log('OFFLINE E2E PASSED')
} catch (e) { console.error('FAILED:', e.message); await page?.screenshot({ path: `${SHOTS}/offline-loi.png` }); process.exitCode = 1 } finally { stop(); await browser.close() }
