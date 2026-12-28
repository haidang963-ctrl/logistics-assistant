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
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'allow' })
  page = await ctx.newPage(); page.setDefaultTimeout(15000)
  await page.goto(BASE)
  await page.evaluate((s) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)), session)
  await page.goto(BASE)
  await page.getByTestId('bk-row').first().waitFor()
  await page.waitForFunction(() => localStorage.getItem('la-offline-at-2'), null, { timeout: 30000 })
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

  await page.evaluate(() => { const k = 'sb-localhost-auth-token', s = JSON.parse(localStorage.getItem(k)); s.expires_at = 1000; localStorage.setItem(k, JSON.stringify(s)) })
  const t = Date.now()
  await page.goto(BASE); await page.getByTestId('bk-row').first().waitFor({ timeout: 60000 })
  must(Date.now() - t < 5000, `chờ quá lâu: ${Date.now() - t} ms`)
  must(await page.evaluate(() => JSON.parse(localStorage.getItem('sb-localhost-auth-token')).expires_at) === 1000, 'không được ghi đè giờ hết hạn thật')
  console.log(`✓ 4. phiên đăng nhập đã quá giờ (để máy qua đêm): vẫn xem được, chờ ${((Date.now() - t) / 1000).toFixed(1)} giây`)
  console.log('OFFLINE E2E PASSED')
} catch (e) { console.error('FAILED:', e.message); await page?.screenshot({ path: `${SHOTS}/offline-loi.png` }); process.exitCode = 1 } finally { stop(); await browser.close() }
