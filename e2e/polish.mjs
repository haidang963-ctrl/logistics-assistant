// Regression tests for the "final UI polish" round:
//  A. Dates are DD/MM/YYYY and times 24h HH:mm in Vietnam time, even in an en-US browser in New York
//  B. Invalid typed dates block saving
//  C. Mobile keyboard: bottom nav hides, save bar stays visible and never covers the focused field
//  D. Mobile history shows 5 newest entries + "Xem toàn bộ lịch sử"
//  E. Mobile dispatch cards: field order, wrapping, search and filters
// Usage: node e2e/polish.mjs  (same setup as smoke.mjs; PostgREST on :3000)
import { chromium } from 'playwright'
import crypto from 'node:crypto'
import fs from 'node:fs'

const BASE = 'http://localhost:5173'
const API = process.env.API ?? 'http://localhost:3000'
const SECRET = process.env.JWT_SECRET ?? 'test-secret-test-secret-test-secret-123456'
const USER = { id: '11111111-1111-1111-1111-111111111111', email: 'dang@test.local' }
const SHOTS = process.env.SHOTS ?? 'e2e/screenshots/polish'
fs.mkdirSync(SHOTS, { recursive: true })

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 3600
const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER.id, email: USER.email, role: 'authenticated', aud: 'authenticated', exp })}`
const token = `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`
const session = { access_token: token, refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: exp,
  user: { id: USER.id, email: USER.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } }

async function api(path, opts = {}) {
  const r = await fetch(`${API}${path}`, { ...opts, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
    Prefer: 'return=representation', ...(opts.headers ?? {}) } })
  const j = await r.json()
  if (!r.ok) throw new Error(`${path}: ${JSON.stringify(j)}`)
  return j
}

// ---------- Test data (through the same API and permissions the app uses)
const [{ org_id: org }] = await api('/organization_members?select=org_id')
const vnToday = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
const todayVn = vnToday.split('-').reverse().join('/')
const at = (hhmm) => new Date(`${vnToday}T${hhmm}:00+07:00`).toISOString()
const uniq = Date.now().toString().slice(-5)
const container = `POLU${uniq}00`
const plate = `51D-${uniq.slice(0, 3)}.${uniq.slice(3)}`
const b1 = await api('/rpc/save_booking', { method: 'POST', body: JSON.stringify({ p_org: org,
  p_booking: { transport_type: 'Import', customer_name: 'Công ty TNHH Thương mại Dịch vụ Xuất Nhập Khẩu Hoàng Long Phát',
    pickup_location: 'Cảng Quốc tế Cái Mép (CMIT), Bà Rịa - Vũng Tàu', delivery_location: 'Kho Ngoại quan Tân Cảng Long Bình, Đồng Nai',
    transport_at: at('06:30'), vehicle_type: '40HC', supplier_name: 'Công ty Vận tải Đường bộ Miền Nam Polish', status: 'Pending' },
  p_units: [{ vehicle_type: '40HC', container_no: container, truck_plate: plate, driver_name: 'Trần Thị Bích Ngọc', driver_phone: '0909123456', pickup_at: at('06:30') }] }) })
let cur = (await api(`/bookings?id=eq.${b1.id}&select=id,version`))[0]
for (const s of ['Confirmed', 'Dispatched', 'In Transit', 'Delivered', 'Completed', 'In Transit']) {
  cur = (await api(`/bookings?id=eq.${b1.id}&version=eq.${cur.version}`, { method: 'PATCH', body: JSON.stringify({ status: s }) }))[0]
}
await api('/rpc/save_booking', { method: 'POST', body: JSON.stringify({ p_org: org,
  p_booking: { transport_type: 'Domestic', customer_name: 'Công ty Beta Polish', pickup_location: 'Bình Dương', delivery_location: 'Hà Nội',
    transport_at: at('14:05'), vehicle_type: 'Xe tải 15T', supplier_name: 'Vận tải Khác', status: 'New' } }) })

let step = 0
const ok = (m) => console.log(`✓ ${++step}. ${m}`)
const fail = (m) => { throw new Error(m) }

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' })
async function open(width, height = 844) {
  const mobile = width < 500
  // US browser language and US timezone on purpose: output must still be Vietnamese format and VN time
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: 'en-US', timezoneId: 'America/New_York' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => fail(`page error: ${e.message}`))
  await page.goto(BASE)
  await page.evaluate((s) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)), session)
  return page
}
const dateIssues = (page) => page.evaluate(() => {
  const text = document.body.innerText
  const out = []
  const ampm = text.match(/\d{1,2}:\d{2}\s?(AM|PM|SA|CH)\b/)
  if (ampm) out.push(`12-hour clock text found: ${ampm[0]}`)
  for (const m of text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) {
    if (m[1].length !== 2 || m[2].length !== 2) out.push(`not zero-padded: ${m[0]}`)
    if (+m[2] > 12) out.push(`month > 12 (US order?): ${m[0]}`)
  }
  const native = [...document.querySelectorAll('input[type=date],input[type=time],input[type=datetime-local]')]
    .filter((i) => !i.classList.contains('dt-native'))
  if (native.length) out.push(`${native.length} native date/time inputs (follow browser locale)`)
  return out
})

try {
  // ---------- A. Date format on every screen, 360 / 390 / 1366
  for (const w of [360, 390, 1366]) {
    const page = await open(w)
    for (const path of ['/', '/bookings', `/bookings/${b1.id}`, `/bookings/${b1.id}/edit`, '/bookings/new', '/dispatch']) {
      await page.goto(`${BASE}${path}`)
      await page.waitForLoadState('networkidle')
      const issues = await dateIssues(page)
      if (issues.length) fail(`${w}px ${path}: ${issues.join('; ')}`)
    }
    await page.goto(`${BASE}/bookings/${b1.id}`)
    await page.getByText(`${todayVn} 06:30`).first().waitFor()
    await page.goto(`${BASE}/bookings/${b1.id}/edit`)
    await page.waitForFunction(() => document.querySelector('input[readonly]')?.value.startsWith('BK-'))
    if ((await page.getByLabel('Ngày vận chuyển', { exact: true }).inputValue()) !== todayVn) fail('edit date not DD/MM/YYYY')
    const t = await page.locator('details.section', { hasText: 'Tuyến vận chuyển' }).getByLabel('Giờ lấy hàng', { exact: true }).inputValue()
    if (t !== '06:30') fail(`edit time not HH:mm: "${t}"`)
    await page.context().close()
  }
  ok('Dates DD/MM/YYYY, times 24h HH:mm in Vietnam time on all screens at 360/390/1366 (browser set to en-US, New York)')

  // ---------- B. Invalid date blocks saving
  {
    const page = await open(390)
    await page.goto(`${BASE}/bookings/new`)
    const d = page.getByLabel('Ngày booking *', { exact: true })
    await d.fill('')
    await d.pressSequentially('31022026')
    await page.getByRole('combobox', { name: /^Khách hàng/ }).fill('Test ngày sai')
    await page.getByRole('button', { name: 'Tạo booking' }).click()
    await page.waitForTimeout(500)
    if (!page.url().endsWith('/bookings/new')) fail('invalid date was saved')
    if (!(await page.locator('.dt-input.invalid').count())) fail('invalid date not highlighted')
    await d.fill('')
    await d.pressSequentially('1/2/2026')
    await d.blur()
    if ((await d.inputValue()) !== '01/02/2026') fail(`typed 1/2/2026 became ${await d.inputValue()}`)
    await page.context().close()
  }
  ok('Typing 31/02/2026 is rejected (save blocked); "1/2/2026" is read as 1 February, shown as 01/02/2026')

  // ---------- C. Mobile keyboard and sticky save bar
  for (const w of [360, 390]) {
    const page = await open(w)
    await page.goto(`${BASE}/bookings/${b1.id}/edit`)
    await page.waitForFunction(() => document.querySelector('input[readonly]')?.value.startsWith('BK-'))
    const check = async (label) => {
      const r = await page.evaluate(() => {
        const el = document.activeElement
        const bar = document.querySelector('.save-bar').getBoundingClientRect()
        const btn = document.querySelector('.save-bar .btn-primary')
        const b = btn.getBoundingClientRect()
        const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
        const f = el.getBoundingClientRect()
        const nav = document.querySelector('.bottom-nav')
        return { kb: document.body.classList.contains('kb-open'), navHidden: getComputedStyle(nav).display === 'none',
          btnVisible: b.top >= 0 && b.bottom <= window.innerHeight && (hit === btn || btn.contains(hit)),
          fieldClear: f.bottom <= bar.top + 1 && f.top >= 0 }
      })
      if (!r.kb || !r.navHidden) fail(`${w}px ${label}: bottom nav not hidden while typing`)
      if (!r.btnVisible) fail(`${w}px ${label}: save button not visible/tappable while typing`)
      if (!r.fieldClear) fail(`${w}px ${label}: focused field covered by save bar`)
    }
    // Keyboard open = focus + viewport shrinks (Android resizes; iOS shrinks the visual viewport)
    await page.setViewportSize({ width: w, height: 430 })
    for (const label of ['Nhà vận tải', 'Số lượng', 'Điểm giao hàng']) {
      await page.getByLabel(label, { exact: true }).first().focus()
      await page.waitForTimeout(450)
      await check(label)
    }
    await page.getByLabel('Số container', { exact: true }).first().focus()
    await page.waitForTimeout(450)
    await check('Số container')
    await page.screenshot({ path: `${SHOTS}/${w}-keyboard-open.png` })
    await page.locator('h1').first().click()
    await page.setViewportSize({ width: w, height: 844 })
    await page.waitForTimeout(300)
    const navBack = await page.evaluate(() => getComputedStyle(document.querySelector('.bottom-nav')).display !== 'none' && !document.body.classList.contains('kb-open'))
    if (!navBack) fail(`${w}px: bottom nav did not come back after closing keyboard`)
    await page.context().close()
  }
  ok('Keyboard open (360/390): bottom nav hides, save button stays visible, focused field never covered; nav returns after')

  // ---------- D. History on phone: 5 newest + "Xem toàn bộ lịch sử"
  {
    const page = await open(390)
    await page.goto(`${BASE}/bookings/${b1.id}`)
    const tl = page.locator('.timeline li')
    await tl.first().waitFor()
    if ((await tl.count()) !== 5) fail(`expected 5 timeline entries, got ${await tl.count()}`)
    const more = page.getByRole('button', { name: /Xem toàn bộ lịch sử \((\d+)\)/ })
    const total = +(await more.textContent()).match(/\((\d+)\)/)[1]
    if (total <= 5) fail('history should have more than 5 entries')
    await page.screenshot({ path: `${SHOTS}/390-history-collapsed.png`, fullPage: true })
    await more.click()
    if ((await tl.count()) !== total) fail(`expanded ${await tl.count()} of ${total}`)
    if (!(await tl.first().textContent()).includes('Trạng thái')) fail('newest entry should be first')
    await page.getByRole('button', { name: 'Thu gọn lịch sử' }).click()
    if ((await tl.count()) !== 5) fail('collapse failed')
    await page.context().close()
    const desk = await open(1366, 800)
    await desk.goto(`${BASE}/bookings/${b1.id}`)
    await desk.locator('table.history tbody tr').first().waitFor()
    if ((await desk.locator('table.history tbody tr').count()) !== total) fail('desktop table should show full history')
    await desk.context().close()
    ok(`History: phone shows 5 newest, "Xem toàn bộ lịch sử (${total})" expands to all ${total}; laptop table shows all ${total}`)
  }

  // ---------- E. Mobile dispatch cards
  for (const w of [360, 390]) {
    const page = await open(w)
    await page.goto(`${BASE}/dispatch`)
    const card = page.locator('.dispatch-cards .list-item', { hasText: container })
    await card.waitFor()
    const order = await card.evaluate((li, c) => {
      const t = li.innerText
      const idx = [/BK-\d{4}-\d{4}/, /Hoàng Long Phát/, /\d{2}\/\d{2}\/\d{4} 06:30/, /Cái Mép/, new RegExp(c[0]), new RegExp(c[1].replace('.', '\\.')), /Bích Ngọc/, /Cập nhật/]
        .map((re) => t.search(re))
      const clipped = [...li.querySelectorAll('*')].some((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow === 'hidden')
      return { idx, clipped }
    }, [container, plate])
    if (order.idx.some((i) => i < 0)) fail(`${w}px card missing fields: ${order.idx}`)
    if (order.idx.some((v, i) => i && v < order.idx[i - 1])) fail(`${w}px card order wrong: ${order.idx}`)
    if (order.clipped) fail(`${w}px card text is clipped`)
    await page.screenshot({ path: `${SHOTS}/${w}-dispatch.png`, fullPage: true })

    const search = page.getByPlaceholder(/Tìm booking, container/)
    const cards = page.locator('.dispatch-cards .list-item')
    await search.fill(container.toLowerCase())
    if ((await cards.count()) !== 1) fail(`search by container: ${await cards.count()} cards`)
    await search.fill(plate)
    if ((await cards.count()) !== 1) fail('search by plate failed')
    await search.fill('')
    await page.getByLabel('Nhà vận tải').selectOption('Vận tải Khác')
    if (!(await cards.count())) fail('supplier filter: no cards')
    for (let i = 0; i < (await cards.count()); i++)
      if (!(await cards.nth(i).textContent()).includes('Vận tải Khác')) fail('supplier filter failed')
    await page.getByLabel('Nhà vận tải').selectOption('')
    await page.getByLabel('Trạng thái').selectOption('New')
    const n = await cards.count()
    for (let i = 0; i < n; i++) if (!(await cards.nth(i).textContent()).includes('Mới')) fail('status filter failed')
    await page.context().close()
  }
  ok('Dispatch cards (360/390): ID+status, customer, time, route, container+plate, driver, action in order, no clipping; search/filters work')

  console.log('\nALL POLISH CHECKS PASSED')
} finally {
  await browser.close()
}
