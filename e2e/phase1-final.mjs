// Final Phase 1 checks (regression):
//  A. Phone layout: bottom nav (+ safe area) never covers the end of a page; keyboard open/close
//  B. Dispatch: every unit of a multi-unit booking is listed ("Xe n/3"), search by code / container / plate / driver,
//     supplier + unit status filters, cancelled bookings hidden — at 360, 390, 768, 1366
//  C. Per-unit status: updating one unit changes only that unit (other units + booking untouched)
//  D. Booking vs unit status: progress summary, explained mismatch, explicit "apply" button
//  E. Two devices: update on laptop is visible on phone; stale phone dialog is rejected without data loss
//  F. Audit log: nothing written on open/cancel/unchanged save; one row per changed field with who/when/old/new
// Usage: node e2e/phase1-final.mjs  (same setup as smoke.mjs; PostgREST on :3000)
import { chromium } from 'playwright'
import crypto from 'node:crypto'
import fs from 'node:fs'

const BASE = 'http://localhost:5173'
const API = process.env.API ?? 'http://localhost:3000'
const SECRET = process.env.JWT_SECRET ?? 'test-secret-test-secret-test-secret-123456'
const USER = { id: '11111111-1111-1111-1111-111111111111', email: 'dang@test.local' }
const SHOTS = process.env.SHOTS ?? 'e2e/screenshots/phase1-final'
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
const save = (p_booking, p_units = []) => api('/rpc/save_booking', { method: 'POST', body: JSON.stringify({ p_org: org, p_booking, p_units }) })
const units = (bookingId) => api(`/booking_units?booking_id=eq.${bookingId}&order=seq`)
const bookingRow = async (id) => (await api(`/bookings?id=eq.${id}`))[0]
const auditCount = async (id) => (await api(`/audit_logs?booking_id=eq.${id}&select=id`)).length
const patchUnit = async (u, patch) => (await api(`/booking_units?id=eq.${u.id}&version=eq.${u.version}`, { method: 'PATCH', body: JSON.stringify(patch) }))[0]

// ---------- Test data (new rows each run; existing data is never touched)
const [{ org_id: org }] = await api('/organization_members?select=org_id')
const vnToday = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
const vnTomorrow = new Date(Date.now() + 31 * 3600e3).toISOString().slice(0, 10)
const at = (day, hhmm) => new Date(`${day}T${hhmm}:00+07:00`).toISOString()
const uniq = Date.now().toString().slice(-5)
const SUP_M = `NVT Nhiều Xe ${uniq}`
const SUP_S = `NVT Một Xe ${uniq}`
const C = [1, 2, 3].map((i) => `MULU${uniq}${i}0`)
const P = [1, 2, 3].map((i) => `51C-${uniq.slice(0, 3)}.${uniq.slice(3)}${i}`)
const D = ['Nguyễn Văn An', 'Lê Thị Bình', `Phạm Quốc Cường ${uniq}`]
// Multi-unit booking: planned TOMORROW, unit 1 + 3 picked up today, unit 2 has no pickup time yet
const multi = await save({ transport_type: 'Export', customer_name: `Khách nhiều xe ${uniq}`, pickup_location: 'Kho Bình Dương',
  delivery_location: 'Cảng Cát Lái', transport_at: at(vnTomorrow, '07:00'), vehicle_type: '40HC', unit_count: 3, supplier_name: SUP_M, status: 'Confirmed' },
  [0, 1, 2].map((i) => ({ vehicle_type: '40HC', container_no: C[i], truck_plate: P[i], driver_name: D[i], driver_phone: `090000000${i}`,
    pickup_at: i === 1 ? null : at(vnToday, i ? '09:00' : '08:00'), status: 'Dispatched' })))
const single = await save({ transport_type: 'Domestic', customer_name: `Khách một xe ${uniq}`, pickup_location: 'Long An', delivery_location: 'Cần Thơ',
  transport_at: at(vnToday, '10:00'), vehicle_type: 'Xe tải 8T', unit_count: 1, supplier_name: SUP_S, status: 'Confirmed' },
  [{ vehicle_type: 'Xe tải 8T', truck_plate: `62C-${uniq}`, driver_name: `Tài xế đơn ${uniq}`, pickup_at: at(vnToday, '10:00'), status: 'New' }])
const cancelled = await save({ transport_type: 'Domestic', customer_name: `Khách huỷ ${uniq}`, transport_at: at(vnToday, '11:00'),
  supplier_name: SUP_S, status: 'Cancelled' }, [{ container_no: `CANU${uniq}00`, pickup_at: at(vnToday, '11:00'), status: 'Dispatched' }])

let step = 0
const ok = (m) => console.log(`✓ ${++step}. ${m}`)
const fail = (m) => { throw new Error(m) }

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' })
async function open(width, height = 844) {
  const mobile = width < 500
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: 'en-US', timezoneId: 'America/New_York' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => fail(`page error: ${e.message}`))
  await page.goto(BASE)
  await page.evaluate((s) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)), session)
  return page
}
const phone = (w) => w <= 760

try {
  // ---------- A. Phone layout and bottom nav
  for (const w of [360, 390]) {
    const page = await open(w, 700)
    for (const path of ['/', '/bookings', `/bookings/${multi.id}`, '/dispatch', '/data']) {
      await page.goto(BASE + path)
      await page.locator('.content h1').first().waitFor()
      await page.waitForTimeout(250)
      const r = await page.evaluate(async () => {
        window.scrollTo(0, document.documentElement.scrollHeight)
        await new Promise((res) => setTimeout(res, 150))
        const nav = document.querySelector('.bottom-nav').getBoundingClientRect()
        const content = document.querySelector('.content')
        const last = [...content.querySelectorAll('*')].filter((el) => el.getClientRects().length && el.offsetParent)
          .reduce((m, el) => Math.max(m, el.getBoundingClientRect().bottom), 0)
        const pad = parseFloat(getComputedStyle(content).paddingBottom)
        return { navTop: nav.top, navH: nav.height, last, pad, overflow: document.documentElement.scrollWidth > window.innerWidth }
      })
      if (r.last > r.navTop - 8) fail(`${w}px ${path}: page end (${r.last}) hidden behind bottom nav (${r.navTop})`)
      if (r.pad < r.navH + 16) fail(`${w}px ${path}: content padding-bottom ${r.pad} < nav ${r.navH}`)
      if (r.overflow) fail(`${w}px ${path}: horizontal overflow`)
    }
    // Same rule must include the iPhone home-indicator inset: check the CSS uses env(safe-area-inset-bottom)
    const css = await page.evaluate(() => [...document.styleSheets].flatMap((s) => [...s.cssRules].map((r) => r.cssText)).join('\n'))
    if (!/\.content[^}]*padding[^}]*safe-area-inset-bottom/.test(css)) fail('content padding does not include safe-area-inset-bottom')
    if (!/\.bottom-nav[^}]*safe-area-inset-bottom/.test(css)) fail('bottom nav does not include safe-area-inset-bottom')
    await page.goto(`${BASE}/bookings/${multi.id}`)
    await page.locator('.unit-card').first().waitFor()
    await page.screenshot({ path: `${SHOTS}/${w}-detail-multi.png`, fullPage: true })

    // Keyboard open in the per-unit dialog: nav hidden, dialog above the keyboard; keyboard closed: nav back
    await page.getByRole('button', { name: 'Cập nhật xe 1' }).click()
    const dlg = page.getByRole('dialog')
    await dlg.getByLabel('Tài xế', { exact: true }).focus()
    await page.setViewportSize({ width: w, height: 400 })
    await page.waitForTimeout(400)
    const kb = await page.evaluate(() => {
      const d = document.querySelector('.dialog').getBoundingClientRect()
      const f = document.activeElement.getBoundingClientRect()
      return { kbOpen: document.body.classList.contains('kb-open'), navShown: getComputedStyle(document.querySelector('.bottom-nav')).display !== 'none',
        dialogBottom: d.bottom, fieldBottom: f.bottom, fieldTop: f.top, vh: window.innerHeight }
    })
    if (!kb.kbOpen || kb.navShown) fail(`${w}px: bottom nav should hide while typing`)
    if (kb.dialogBottom > kb.vh + 1 || kb.fieldBottom > kb.vh || kb.fieldTop < 0) fail(`${w}px: focused field not visible above keyboard ${JSON.stringify(kb)}`)
    await page.screenshot({ path: `${SHOTS}/${w}-keyboard-dialog.png` })
    await dlg.getByRole('button', { name: 'Huỷ' }).click()
    await page.setViewportSize({ width: w, height: 700 })
    await page.waitForTimeout(300)
    const after = await page.evaluate(() => ({ kbOpen: document.body.classList.contains('kb-open'),
      nav: getComputedStyle(document.querySelector('.bottom-nav')).display }))
    if (after.kbOpen || after.nav === 'none') fail(`${w}px: bottom nav did not come back after keyboard closed`)
    await page.context().close()
  }
  ok('Phone 360/390: end of Tổng quan, Booking, Chi tiết, Điều xe, Dữ liệu is above the bottom nav; padding = nav + safe-area; keyboard open/close in dialog OK')

  // ---------- B. Dispatch at every width
  for (const w of [360, 390, 768, 1366]) {
    const page = await open(w, phone(w) ? 844 : 900)
    await page.goto(`${BASE}/dispatch`)
    const rows = page.locator(phone(w) ? '.dispatch-cards .list-item' : '.table-scroll tbody tr')
    const search = page.getByRole('searchbox', { name: 'Tìm kiếm' })
    await rows.first().waitFor()
    const expect = async (q, n, what) => {
      await search.fill(q)
      await page.waitForTimeout(50)
      const got = await rows.count()
      if (got !== n) fail(`${w}px search ${what} "${q}": ${got} rows, expected ${n}`)
    }
    await expect(multi.booking_code, 3, 'booking code')
    for (let i = 0; i < 3; i++) {
      const t = await rows.filter({ hasText: C[i] }).first().textContent()
      if (!t.includes(`Xe ${i + 1}/3`)) fail(`${w}px: unit ${i + 1} should be labelled "Xe ${i + 1}/3"`)
    }
    await expect(C[1].toLowerCase(), 1, 'container (unit without pickup time)')
    await expect(P[2], 1, 'plate')
    await expect(D[2], 1, 'driver')
    await expect(`Tài xế đơn ${uniq}`, 1, 'driver (single)')
    await expect(`CANU${uniq}`, 0, 'cancelled booking')
    await search.fill(uniq)
    await page.getByRole('combobox', { name: 'Nhà vận tải' }).selectOption(SUP_M)
    if ((await rows.count()) !== 3) fail(`${w}px supplier filter: ${await rows.count()} rows`)
    await page.getByRole('combobox', { name: 'Nhà vận tải' }).selectOption(SUP_S)
    if ((await rows.count()) !== 1) fail(`${w}px supplier filter (single): ${await rows.count()} rows`)
    await page.getByRole('combobox', { name: 'Nhà vận tải' }).selectOption('')
    await page.getByRole('combobox', { name: 'Trạng thái xe' }).selectOption('New')
    if ((await rows.count()) !== 1 || !(await rows.first().textContent()).includes(`Tài xế đơn ${uniq}`)) fail(`${w}px unit status filter New`)
    await page.getByRole('combobox', { name: 'Trạng thái xe' }).selectOption('Dispatched')
    if ((await rows.count()) !== 3) fail(`${w}px unit status filter Dispatched: ${await rows.count()}`)
    await page.getByRole('combobox', { name: 'Trạng thái xe' }).selectOption('')
    await search.fill(multi.booking_code)
    if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail(`${w}px dispatch overflows`)
    await page.screenshot({ path: `${SHOTS}/${w}-dispatch-multi.png`, fullPage: true })
    await page.context().close()
  }
  ok('Dispatch 360/390/768/1366: 3/3 units of the multi booking (incl. unit without time), "Xe n/3", search code/container/plate/driver, supplier + unit-status filters, cancelled booking hidden')

  // ---------- C + F. Per-unit status from the phone, audit only on real saves
  const before = await units(multi.id)
  const bBefore = await bookingRow(multi.id)
  let logs0 = await auditCount(multi.id)
  {
    const page = await open(390)
    await page.goto(`${BASE}/bookings/${multi.id}/edit`)
    await page.getByRole('button', { name: 'Lưu thay đổi' }).waitFor()
    await page.locator('.bottom-nav a[href="/bookings"]').click() // leave the form without saving
    await page.waitForURL(/\/bookings$/)
    await page.goto(`${BASE}/bookings/${multi.id}/edit`)
    await page.getByRole('button', { name: 'Lưu thay đổi' }).click() // nothing changed
    await page.waitForURL(new RegExp(`/bookings/${multi.id}$`))
    await page.getByRole('button', { name: 'Cập nhật xe 2' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Huỷ' }).click()
    await page.getByRole('button', { name: 'Cập nhật xe 2' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Lưu' }).click() // unchanged
    await page.getByText('Không có thay đổi.').waitFor()
    if ((await auditCount(multi.id)) !== logs0) fail('audit rows written by open / cancel / unchanged save')
    if ((await bookingRow(multi.id)).version !== bBefore.version) fail('unchanged booking save bumped the version')
    if ((await units(multi.id)).some((u, i) => u.version !== before[i].version)) fail('unchanged unit save bumped a version')
    ok('Audit: opening the edit form, leaving it, saving without changes, opening/cancelling/saving an unchanged unit dialog write nothing (no history, no version change)')

    const t0 = Date.now()
    await page.getByRole('button', { name: 'Cập nhật xe 2' }).click()
    const dlg = page.getByRole('dialog')
    await dlg.getByLabel(/^Trạng thái xe/).selectOption('Delivered')
    await dlg.getByRole('button', { name: 'Lưu' }).click()
    await page.getByText('Đã lưu lên máy chủ.').waitFor()
    await page.locator('.unit-card').nth(1).getByText('Đã giao').waitFor()
    const after = await units(multi.id)
    for (const i of [0, 2]) {
      const { version: _a, updated_at: _b, ...x } = after[i]
      const { version: _c, updated_at: _d, ...y } = before[i]
      if (JSON.stringify(x) !== JSON.stringify(y) || after[i].version !== before[i].version) fail(`unit ${i + 1} changed when unit 2 was updated`)
    }
    if (after[1].status !== 'Delivered' || after[1].driver_name !== D[1] || after[1].container_no !== C[1]) fail('unit 2 lost data')
    const bAfter = await bookingRow(multi.id)
    if (bAfter.status !== 'Confirmed' || bAfter.version !== bBefore.version) fail('booking changed when one unit was updated')
    const newLogs = await api(`/audit_logs?booking_id=eq.${multi.id}&id=gt.0&order=id.desc&limit=${(await auditCount(multi.id)) - logs0}`)
    if (newLogs.length !== 1) fail(`expected 1 audit row, got ${newLogs.length}: ${JSON.stringify(newLogs.map((l) => l.field))}`)
    const l = newLogs[0]
    if (l.field !== 'status' || l.old_value !== 'Dispatched' || l.new_value !== 'Delivered' || l.changed_by !== USER.id ||
      l.record_id !== after[1].id || Math.abs(Date.parse(l.changed_at) - t0) > 60e3) fail(`audit row wrong: ${JSON.stringify(l)}`)
    logs0 += 1
    const tl = page.locator('.timeline li').first()
    const txt = await tl.textContent()
    if (!['Xe/Cont #2', 'Trạng thái', 'Đã điều xe', 'Đã giao'].every((x) => txt.includes(x))) fail(`history entry: ${txt}`)
    const progress = await page.getByTestId('unit-progress').textContent()
    if (!progress.includes('1/3 xe đã giao')) fail(`progress: ${progress}`)
    await page.screenshot({ path: `${SHOTS}/390-unit-status.png`, fullPage: true })
    await page.context().close()
  }
  ok('Per-unit status (390px): unit 2 → Đã giao; units 1 and 3 and the booking unchanged (same version); progress "1/3 xe đã giao"')
  ok('Audit: exactly one row — field status, old Dispatched, new Delivered, by the signed-in user, at save time; shown in the phone timeline')

  // ---------- D. Booking vs unit status explanation
  {
    let us = await units(multi.id)
    for (const u of us) if (u.status !== 'Delivered') await patchUnit(u, { status: 'Delivered' })
    const page = await open(1366, 900)
    await page.goto(`${BASE}/bookings/${multi.id}`)
    const note = page.getByTestId('status-note')
    await note.waitFor()
    if (!(await note.textContent()).includes('Tất cả xe đã giao')) fail('missing "all delivered" note')
    const unitsBefore = await units(multi.id)
    await note.getByRole('button', { name: 'Đặt booking: Đã giao' }).click()
    await page.getByText('Đã cập nhật trạng thái: Đã giao.').waitFor()
    await note.waitFor({ state: 'detached' })
    if ((await bookingRow(multi.id)).status !== 'Delivered') fail('apply button did not set booking status')
    if ((await units(multi.id)).some((u, i) => u.version !== unitsBefore[i].version)) fail('booking status change touched units')

    us = await units(multi.id)
    await patchUnit(us[2], { status: 'In Transit' })
    const b = await bookingRow(multi.id)
    await api(`/bookings?id=eq.${multi.id}&version=eq.${b.version}`, { method: 'PATCH', body: JSON.stringify({ status: 'Completed' }) })
    await page.reload()
    await note.waitFor()
    if (!(await note.textContent()).includes('còn 1 xe chưa giao') || !(await note.getAttribute('class')).includes('warn')) fail('missing warning for completed booking with undelivered unit')
    await page.screenshot({ path: `${SHOTS}/1366-status-warning.png`, fullPage: true })
    await page.goto(`${BASE}/bookings?q=${encodeURIComponent(multi.booking_code)}`)
    await page.getByText('cần kiểm tra').first().waitFor()
    await page.context().close()
  }
  ok('Booking vs unit status: "Tất cả xe đã giao" note + explicit apply button (units untouched); Completed booking with a unit on the road shows a warning on detail and list')

  // ---------- E. Two devices
  {
    const laptop = await open(1366, 900)
    const mobile = await open(360)
    await mobile.goto(`${BASE}/bookings/${single.id}`)
    await mobile.getByRole('button', { name: 'Cập nhật xe 1' }).click() // phone opens the dialog first (now stale)
    await laptop.goto(`${BASE}/dispatch`)
    await laptop.getByRole('searchbox', { name: 'Tìm kiếm' }).fill(single.booking_code)
    await laptop.locator('.table-scroll tbody tr').first().getByRole('button', { name: 'Cập nhật' }).click()
    const ld = laptop.getByRole('dialog')
    await ld.getByLabel('Tài xế', { exact: true }).fill(`Tài xế laptop ${uniq}`)
    await ld.getByLabel(/^Trạng thái xe/).selectOption('In Transit')
    await ld.getByRole('button', { name: 'Lưu' }).click()
    await laptop.getByText('Đã lưu lên máy chủ.').waitFor()

    const md = mobile.getByRole('dialog')
    await md.getByLabel('Số seal', { exact: true }).fill('SEALPHONE')
    await md.getByRole('button', { name: 'Lưu' }).click()
    await md.getByText(/vừa được người khác cập nhật/).waitFor()
    const [u] = await units(single.id)
    if (u.driver_name !== `Tài xế laptop ${uniq}` || u.status !== 'In Transit' || u.seal_no) fail('stale phone save overwrote laptop data')
    await md.getByRole('button', { name: 'Huỷ' }).click()
    await mobile.reload()
    await mobile.locator('.unit-card').getByText(`Tài xế laptop ${uniq}`).waitFor()
    await mobile.locator('.unit-card').getByText('Đang vận chuyển').waitFor()
    await mobile.screenshot({ path: `${SHOTS}/360-sync.png`, fullPage: true })
    await laptop.context().close()
    await mobile.context().close()
  }
  ok('Two devices: laptop dispatch update appears on the phone after reload; stale phone dialog is rejected and the laptop data is kept')

  // ---------- G. Per-unit status through the full booking form (tablet width)
  {
    const page = await open(768, 1000)
    const before = await units(multi.id)
    const bBefore = await bookingRow(multi.id)
    const logs = await auditCount(multi.id)
    await page.goto(`${BASE}/bookings/${multi.id}/edit`)
    const third = page.locator('details.unit-edit').nth(2)
    await third.locator('summary .unit-title').click()
    await third.getByLabel(/^Trạng thái xe/).selectOption('Delivered')
    await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
    await page.waitForURL(new RegExp(`/bookings/${multi.id}$`))
    await page.getByText('Đã lưu lên máy chủ.').waitFor()
    const after = await units(multi.id)
    if (after[2].status !== 'Delivered') fail('form: unit 3 status not saved')
    for (const i of [0, 1]) if (after[i].version !== before[i].version || after[i].status !== before[i].status) fail(`form: unit ${i + 1} changed`)
    const b = await bookingRow(multi.id)
    if (b.status !== bBefore.status) fail('form: booking status changed with a unit')
    const added = await api(`/audit_logs?booking_id=eq.${multi.id}&order=id.desc&limit=${(await auditCount(multi.id)) - logs}`)
    const fields = added.map((l) => `${l.table_name}.${l.field}`).filter((f) => f !== 'bookings.null' && !f.endsWith('_id')) // *_id = hidden master-data links
    if (JSON.stringify(fields) !== '["booking_units.status"]') fail(`form save wrote unexpected history: ${JSON.stringify(fields)}`)
    await page.screenshot({ path: `${SHOTS}/768-detail-after-form.png`, fullPage: true })
    await page.context().close()
  }
  ok('Booking form (768px): changing unit 3 status saves only that unit; history gets exactly 1 row (booking_units.status); other units + booking status unchanged')

  console.log('\nALL PHASE 1 FINAL CHECKS PASSED')
} finally {
  await browser.close()
}
