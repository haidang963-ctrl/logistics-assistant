// Phase 2A e2e: Nhắc việc + hộp thông báo trong ứng dụng.
// Real app in Chrome (browser forced to en-US / New York) against local PostgreSQL + PostgREST with migration 0003.
// All data created here is marked "[TEST]" and lives only in the local test database.
// Usage: node e2e/reminders.mjs   (needs e2e/seed-users.sql applied to the test DB; done automatically below)
import { chromium } from 'playwright'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { execSync } from 'node:child_process'

const BASE = 'http://localhost:5173'
const API = process.env.API ?? 'http://localhost:3000'
const SECRET = process.env.JWT_SECRET ?? 'test-secret-test-secret-test-secret-123456'
const OWNER = { id: '11111111-1111-1111-1111-111111111111', email: 'dang@test.local' }
const STAFF = { id: '22222222-2222-2222-2222-222222222222', email: 'staff@test.local' }
const VIEWER = { id: '33333333-3333-3333-3333-333333333333', email: 'viewer@test.local' }
const SHOTS = process.env.SHOTS ?? 'e2e/screenshots/reminders'
fs.mkdirSync(SHOTS, { recursive: true })
try {
  execSync(`sudo -u postgres psql -X -q -d ${process.env.PGDB ?? 'la_e2e'} -f e2e/seed-users.sql`, { stdio: 'ignore' })
} catch { /* users may already exist / psql not reachable: tests below will tell */ }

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
  if (!r.ok) throw Object.assign(new Error(`${path}: ${t}`), { status: r.status })
  return j
}
const reminder = async (id) => (await api(`/reminders?id=eq.${id}`))[0]
const byTitle = async (t) => (await api(`/reminders?title=eq.${encodeURIComponent(t)}`))[0]
const notifs = async (rid, user = OWNER) => api(`/notifications?reminder_id=eq.${rid}`, {}, user)
const unread = async (user = OWNER) => (await api('/notifications?read_at=is.null&select=id', {}, user)).length

// ---------- Test data
const [{ org_id: org }] = await api('/organization_members?select=org_id&user_id=eq.' + OWNER.id)
const uniq = Date.now().toString().slice(-5)
const vnDate = (ms) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10)
const vnText = (ms) => { const [y, m, d] = vnDate(ms).split('-'); return `${d}/${m}/${y}` }
const H = 3600e3
const at = (day, hhmm) => new Date(`${day}T${hhmm}:00+07:00`).toISOString()
const today = vnDate(Date.now()), tomorrow = vnDate(Date.now() + 24 * H)
const booking = await api('/rpc/save_booking', { method: 'POST', body: JSON.stringify({ p_org: org,
  p_booking: { transport_type: 'Export', customer_name: `[TEST] Khách nhắc việc ${uniq}`, transport_at: at(tomorrow, '07:00'),
    vehicle_type: '40HC', unit_count: 3, status: 'Confirmed' },
  p_units: [1, 2, 3].map((i) => ({ vehicle_type: '40HC', container_no: `TSTU${uniq}${i}0`, pickup_at: at(tomorrow, `0${i + 5}:00`) })),
  p_new_master: [{ kind: 'customer', name: `[TEST] Khách nhắc việc ${uniq}` }] }) })
const units = await api(`/booking_units?booking_id=eq.${booking.id}&order=seq`)
const [cust] = await api(`/customers?name=eq.${encodeURIComponent(`[TEST] Khách nhắc việc ${uniq}`)}`)

let step = 0
const ok = (m) => console.log(`✓ ${++step}. ${m}`)
const fail = (m) => { throw new Error(m) }

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' })
async function open(width, user = OWNER, height = 844) {
  const mobile = width < 500
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: 'en-US', timezoneId: 'America/New_York' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => fail(`page error: ${e.message}`))
  await page.goto(BASE)
  await page.evaluate((s) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)), sessionFor(user))
  return page
}
const phoneW = (w) => w <= 760
async function fillDeadline(scope, ms) {
  const t = new Date(ms + 7 * H).toISOString().slice(11, 16).replace(':', '')
  await scope.getByLabel('Deadline - ngày', { exact: true }).fill('')
  await scope.getByLabel('Deadline - ngày', { exact: true }).pressSequentially(vnText(ms).replaceAll('/', ''))
  await scope.getByLabel('Deadline - giờ', { exact: true }).fill('')
  await scope.getByLabel('Deadline - giờ', { exact: true }).pressSequentially(t)
}
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
const dateIssues = (page) => page.evaluate(() => {
  const t = document.body.innerText
  const bad = t.match(/\d{1,2}:\d{2}\s?(AM|PM)\b/) || [...t.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)].find((m) => m[1].length !== 2 || m[2].length !== 2 || +m[2] > 12)
  return bad ? bad[0] : null
})
const tabCount = async (page, label) => Number((await page.getByRole('tab', { name: new RegExp(`^${label}`) }).locator('.r-tab-count').textContent()).trim())

try {
  // ---------- 1. Phone: standalone reminder from the "+" button
  const T1 = `[TEST] Gọi xác nhận chứng từ ${uniq}`
  {
    const page = await open(390)
    await page.goto(`${BASE}/reminders`)
    await page.getByRole('button', { name: 'Nhắc việc mới' }).click()
    const dlg = page.getByRole('dialog')
    // Gói 2A: only 4 types, "nhắc trước" fixed (1 ngày + 2 giờ)
    const kinds = await dlg.getByRole('radio').evaluateAll((b) => b.map((x) => x.textContent).filter((t) => !['Thấp', 'Bình thường', 'Cao'].includes(t)))
    if (kinds.join('|') !== 'Đặt xe|Giao hàng trước cut-off|Hạn trả rỗng|Hết hạn lệnh / hết miễn phí neo') fail(`kinds: ${kinds}`)
    if (await dlg.getByText('Nhắc trước', { exact: true }).count()) fail('"Nhắc trước" must not be a choice any more')
    await dlg.getByRole('radio', { name: 'Đặt xe' }).click()
    await fillDeadline(dlg, Date.now() + 3 * H)
    await dlg.getByLabel('Tiêu đề *').fill(T1)
    await dlg.getByLabel('Nội dung').fill('Ghi chú thử')
    const preview = await dlg.getByTestId('remind-preview').textContent()
    if (!/Sẽ nhắc lúc \d{2}\/\d{2}\/\d{4} \d{2}:\d{2} \(trước 1 ngày\) và \d{2}\/\d{2}\/\d{4} \d{2}:\d{2} \(trước 2 giờ\)/.test(preview)) fail(`preview: ${preview}`)
    await page.screenshot({ path: `${SHOTS}/390-form.png` })
    await dlg.getByRole('button', { name: 'Tạo nhắc việc' }).click()
    await page.getByText('Đã tạo nhắc việc.').last().waitFor()
    const r = await byTitle(T1)
    if (!r || r.booking_id || r.created_by !== OWNER.id || r.assigned_to !== OWNER.id || r.status !== 'open' || r.kind !== 'book_truck')
      fail(`standalone row wrong: ${JSON.stringify(r)}`)
    if (Date.parse(r.due_at) - Date.parse(r.remind_at) !== 24 * H || r.remind_before_min !== 1440) fail('remind_at should be deadline − 1 day')
    await page.getByRole('tab', { name: /^Hôm nay/ }).click() // other runs may have left overdue items (the default tab then)
    await page.locator('.r-card', { hasText: T1 }).waitFor()
    await page.context().close()
  }
  ok('Phone 390: standalone reminder created from "+" (4 loại, deadline typed DD/MM/YYYY + 24h, nhắc trước cố định 1 ngày + 2 giờ, preview) → saved after server confirm')

  // ---------- 2. Laptop: from the booking page, and one for a specific unit
  const T2 = `Giao hàng trước cut-off · ${booking.booking_code}`
  {
    const page = await open(1366, OWNER, 900)
    await page.goto(`${BASE}/bookings/${booking.id}`)
    await page.getByRole('button', { name: 'Thêm nhắc việc' }).click()
    let dlg = page.getByRole('dialog')
    await dlg.getByRole('radio', { name: 'Giao hàng trước cut-off' }).click()
    await page.waitForFunction(() => document.querySelector('#reminder-form input[list]')?.value.startsWith('BK-'))
    if ((await dlg.getByLabel('Tiêu đề *').inputValue()) !== T2) fail('auto title from type + booking')
    await fillDeadline(dlg, Date.parse(at(tomorrow, '10:00')))
    await dlg.getByRole('radio', { name: 'Cao' }).click()
    await dlg.getByRole('button', { name: 'Tạo nhắc việc' }).click()
    await page.getByText('Đã tạo nhắc việc.').last().waitFor()
    await page.getByTestId('booking-reminders').getByText(T2).waitFor()
    const r2 = await byTitle(T2)
    if (r2.booking_id !== booking.id || r2.customer_id !== cust.id || r2.priority !== 'high' || r2.remind_at !== at(today, '10:00').replace('.000Z', '+00:00') && Date.parse(r2.remind_at) !== Date.parse(at(today, '10:00')))
      fail(`booking reminder wrong: ${JSON.stringify(r2)}`)

    await page.getByRole('button', { name: 'Nhắc việc cho xe 2' }).click()
    dlg = page.getByRole('dialog')
    await dlg.getByRole('radio', { name: 'Hạn trả rỗng' }).click()
    await dlg.getByRole('button', { name: /^Giờ lấy hàng xe 2/ }).click()
    if (!(await dlg.getByLabel('Tiêu đề *').inputValue()).includes('Xe 2/3')) fail('unit title')
    await dlg.getByRole('button', { name: 'Tạo nhắc việc' }).click()
    await page.getByText('Đã tạo nhắc việc.').last().waitFor()
    const [r3] = await api(`/reminders?unit_id=eq.${units[1].id}`)
    if (!r3 || r3.booking_id !== booking.id || r3.source !== 'unit_pickup' || Date.parse(r3.due_at) !== Date.parse(units[1].pickup_at)
      || Date.parse(r3.remind_at) !== Date.parse(r3.due_at) - 24 * H) fail(`unit reminder wrong: ${JSON.stringify(r3)}`)
    await page.screenshot({ path: `${SHOTS}/1366-booking-reminders.png`, fullPage: true })
    await page.context().close()
  }
  ok('Laptop: reminders created from the booking page (auto title, customer from booking, ưu tiên Cao) and for unit 2 (deadline = giờ lấy hàng xe 2)')

  // ---------- 3. Customer-only reminder + filters
  const T4 = `[TEST] Gửi báo giá cho khách ${uniq}`
  {
    const page = await open(768, OWNER, 1000)
    await page.goto(`${BASE}/reminders`)
    await page.getByRole('button', { name: 'Nhắc việc mới' }).first().click()
    const dlg = page.getByRole('dialog')
    await dlg.getByRole('radio', { name: 'Đặt xe' }).click()
    await dlg.getByLabel(/^Khách hàng/).selectOption(cust.id)
    await fillDeadline(dlg, Date.now() + 4 * 24 * H)
    await dlg.getByLabel('Tiêu đề *').fill(T4)
    await dlg.getByRole('button', { name: 'Tạo nhắc việc' }).click()
    await page.getByText('Đã tạo nhắc việc.').last().waitFor()
    const r4 = await byTitle(T4)
    if (r4.booking_id || r4.customer_id !== cust.id) fail('customer-only link')
    for (const [tab, title] of [['Hôm nay', T1], ['Ngày mai', null], ['Sắp tới', T4]]) {
      await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click()
      if (title) await page.locator('table').getByText(title).first().waitFor({ timeout: 5000 }).catch(() => fail(`${tab} should contain ${title}`))
    }
    await page.getByRole('tab', { name: /^Hôm nay/ }).click()
    await page.getByLabel(/^Khách hàng/).selectOption(cust.id)
    await page.locator('table').getByText(T1).first().waitFor({ state: 'detached', timeout: 5000 }).catch(() => fail('customer filter should hide the standalone reminder'))
    await page.getByLabel('Booking', { exact: true }).fill(booking.booking_code)
    await page.getByLabel(/^Khách hàng/).selectOption('')
    await page.locator('table tbody tr', { hasText: booking.booking_code }).first().waitFor({ timeout: 5000 }).catch(() => {})
    const rows = await page.locator('table tbody tr').allTextContents()
    if (!rows.length || rows.some((t) => !t.includes(booking.booking_code))) { await page.screenshot({ path: '/tmp/dbg.png' }); fail(`booking filter: ${rows}`) }
    await page.getByLabel('Loại nhắc việc').selectOption('cutoff')
    await page.waitForTimeout(300)
    if ((await page.locator('table tbody tr').count()) !== 1) fail(`kind filter: ${await page.locator('table tbody tr').allTextContents()}`)
    if (!(await noOverflow(page))) fail('768 overflow')
    await page.context().close()
  }
  ok('Tablet 768: customer-only reminder; filters by customer, booking, type; tabs Hôm nay / Ngày mai / Sắp tới by reminder time')

  // ---------- 4. Overdue + app closed meanwhile: reopening the app catches up, once
  const T5 = `[TEST] Hạ container quá hạn ${uniq}`
  const T6 = `[TEST] Đến giờ nhắc ${uniq}`
  await api('/reminders', { method: 'POST', body: JSON.stringify([
    { org_id: org, kind: 'container_drop', title: T5, due_at: new Date(Date.now() - 2 * H).toISOString(), remind_at: new Date(Date.now() - 5 * H).toISOString(), booking_id: booking.id },
    { org_id: org, kind: 'stuffing', title: T6, due_at: new Date(Date.now() + 5 * H).toISOString(), remind_at: new Date(Date.now() - 10 * 60e3).toISOString(), booking_id: null },
  ]) })
  const r5 = await byTitle(T5), r6 = await byTitle(T6)
  const unreadBefore = await unread()
  {
    const phone = await open(390)
    await phone.goto(`${BASE}/reminders`)
    await phone.getByText(/🔔/).first().waitFor() // in-app toast for new notifications
    const laptop = await open(1366, OWNER, 900)
    await laptop.goto(`${BASE}/reminders`) // second device opens at the same time
    await laptop.locator('.bell').first().waitFor()
    await phone.reload(); await laptop.reload()
    await phone.waitForTimeout(800)
    const n5 = await notifs(r5.id), n6 = await notifs(r6.id)
    if (n5.length !== 1 || n5[0].kind !== 'overdue') fail(`overdue notifications: ${JSON.stringify(n5.map((n) => n.kind))}`)
    if (n6.length !== 1 || n6[0].kind !== 'remind') fail(`remind notifications: ${JSON.stringify(n6.map((n) => n.kind))}`)
    const u = await unread()
    if (u !== unreadBefore + 2) fail(`unread ${u}, expected ${unreadBefore + 2}`)
    // Bell = unread notifications; "Thêm" red dot = overdue reminders; two separate numbers
    const bell = await phone.locator('.topbar').getByTestId('bell-count').textContent()
    if (Number(bell) !== u) fail(`bell shows ${bell}, unread is ${u}`)
    await phone.getByTestId('more-dot').waitFor()
    // Overdue tab: shown in red, banner on other tabs, never hidden
    if (await phone.getByRole('tab', { name: /^Quá hạn/ }).getAttribute('aria-selected') !== 'true') fail('opens on Quá hạn when something is overdue')
    const card = phone.locator('.r-card', { hasText: T5 })
    await card.getByText('Quá hạn', { exact: true }).waitFor()
    await phone.getByRole('tab', { name: /^Hôm nay/ }).click()
    await phone.getByTestId('overdue-banner').waitFor()
    await phone.locator('.r-card', { hasText: T6 }).waitFor()
    await phone.screenshot({ path: `${SHOTS}/390-today.png`, fullPage: true })
    if (await dateIssues(phone)) fail(`date format: ${await dateIssues(phone)}`)

    // Bell → list → open the linked reminder
    await phone.locator('.topbar .bell').click()
    const panel = phone.getByRole('dialog', { name: 'Thông báo' })
    await panel.getByText(`Quá hạn: ${T5}`).waitFor()
    await phone.screenshot({ path: `${SHOTS}/390-bell.png` })
    await panel.getByText(`Quá hạn: ${T5}`).click()
    await phone.waitForURL(new RegExp(`r=${r5.id}`))
    await phone.getByRole('dialog', { name: T5 }).waitFor()
    if (!(await notifs(r5.id))[0].read_at) fail('opening a notification marks it read')
    await phone.screenshot({ path: `${SHOTS}/390-detail.png`, fullPage: true })
    await laptop.reload()
    await laptop.locator('.sidebar .bell').click()
    const lp = laptop.getByRole('dialog', { name: 'Thông báo' })
    await lp.locator('.notif', { hasText: T5 }).waitFor()
    if ((await lp.locator('.notif.unread', { hasText: T5 }).count())) fail('read state not synced to laptop')
    await phone.context().close(); await laptop.context().close()
  }
  ok('Reopen after being closed: 1 "Quá hạn" + 1 "Nhắc việc" notification even with phone + laptop opening and reloading together')
  ok('Bell count = unread notifications; red dot on "Thêm" = overdue; Quá hạn tab red + banner; bell → notification → opens the reminder; read state synced')

  // ---------- 5. Snooze from the phone: reminder time only, history old/new/who/when
  {
    const page = await open(360)
    await page.goto(`${BASE}/reminders?r=${r6.id}`)
    const dlg = page.getByRole('dialog', { name: T6 })
    await dlg.getByRole('button', { name: 'Hoãn' }).click()
    const sd = page.getByRole('dialog', { name: 'Hoãn nhắc việc' })
    await sd.getByRole('button', { name: /^1 giờ/ }).click()
    await page.getByText(/Đã hoãn, sẽ nhắc lại lúc \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/).waitFor()
    const after = await reminder(r6.id)
    if (Date.parse(after.due_at) !== Date.parse(r6.due_at)) fail('snooze changed the deadline')
    if (Math.abs(Date.parse(after.remind_at) - (Date.now() + H)) > 2 * 60e3 || after.snooze_count !== 1) fail('snooze time/count')
    const logs = await api(`/audit_logs?record_id=eq.${r6.id}&field=eq.remind_at`)
    if (logs.length !== 1 || Date.parse(logs[0].old_value) !== Date.parse(r6.remind_at) || Date.parse(logs[0].new_value) !== Date.parse(after.remind_at)
      || logs[0].changed_by !== OWNER.id) fail(`snooze history: ${JSON.stringify(logs)}`)
    if ((await api(`/audit_logs?record_id=eq.${r6.id}&field=eq.due_at`)).length) fail('deadline history must be empty')
    const hist = page.getByRole('dialog', { name: T6 }).getByTestId('reminder-history')
    await hist.getByText('Hoãn nhắc: Thời điểm nhắc').waitFor()
    await page.getByRole('dialog', { name: T6 }).getByText(/Đã hoãn đến/).first().waitFor()
    await page.screenshot({ path: `${SHOTS}/360-snoozed.png`, fullPage: true })
    // Moved to "Sắp tới"/"Hôm nay" by its new time: no new notification until then
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.waitForTimeout(600)
    if ((await notifs(r6.id)).length !== 1) fail('no new notification before the new reminder time')
    if (!(await noOverflow(page))) fail('360 overflow')
    await page.context().close()
  }
  ok('Snooze (360px): only the reminder time moved (+1 giờ); deadline unchanged; history "Hoãn nhắc" with old → new time, user, time; no extra notification')

  // ---------- 6. Edit, complete (+ undo), cancel with reason, reopen
  {
    const page = await open(1366, OWNER, 900)
    await page.goto(`${BASE}/reminders?r=${r6.id}`)
    let dlg = page.getByRole('dialog', { name: T6 })
    await dlg.getByRole('button', { name: 'Sửa' }).click()
    const form = page.getByRole('dialog', { name: 'Sửa nhắc việc' })
    if (!(await form.getByTestId('remind-preview').textContent()).includes('Giữ giờ nhắc hiện tại')) fail('snoozed reminder keeps its own time in edit')
    await form.getByRole('radio', { name: 'Thấp' }).click()
    await fillDeadline(form, Date.now() + 6 * H)
    await form.getByRole('button', { name: 'Lưu thay đổi' }).click()
    await page.getByText('Đã lưu lên máy chủ.').waitFor()
    const e = await reminder(r6.id)
    if (e.priority !== 'low' || Math.abs(Date.parse(e.due_at) - (Date.now() + 6 * H)) > 2 * 60e3) fail('edit not saved')
    // Gói 2A: a new deadline gets the fixed "nhắc trước 1 ngày" (the snoozed time belonged to the old deadline)
    if (Date.parse(e.remind_at) !== Date.parse(e.due_at) - 24 * H) fail('new deadline → reminder 1 day before')
    dlg = page.getByRole('dialog', { name: T6 })
    await dlg.getByTestId('reminder-history').getByText('Deadline', { exact: true }).waitFor()
    await dlg.getByRole('button', { name: 'Đóng' }).click()

    // Complete from the list, undo, complete again
    await page.getByRole('tab', { name: /^Hôm nay/ }).click()
    await page.getByRole('button', { name: `Hoàn thành: ${T1}` }).click()
    await page.getByText('Đã hoàn thành nhắc việc.').waitFor()
    const r1 = await byTitle(T1)
    if (r1.status !== 'done' || r1.completed_by !== OWNER.id || !r1.completed_at) fail('complete')
    await page.getByRole('button', { name: 'Hoàn tác' }).click()
    await page.waitForFunction(async () => true)
    await page.waitForTimeout(500)
    if ((await byTitle(T1)).status !== 'open') fail('undo')
    await page.getByRole('button', { name: `Hoàn thành: ${T1}` }).click()
    await page.getByText('Đã hoàn thành nhắc việc.').first().waitFor()
    await page.getByRole('tab', { name: /^Đã hoàn thành/ }).click()
    await page.locator('table').getByText(T1).waitFor()

    // Cancel with a reason, then reopen
    await page.goto(`${BASE}/reminders?r=${r5.id}`)
    await page.getByRole('dialog', { name: T5 }).getByRole('button', { name: 'Huỷ', exact: true }).click()
    const cd = page.getByRole('dialog', { name: 'Huỷ nhắc việc' })
    await cd.getByLabel('Lý do huỷ (không bắt buộc)').fill('Khách đổi lịch')
    await cd.getByRole('button', { name: 'Huỷ nhắc việc' }).click()
    await page.getByText('Đã huỷ nhắc việc.').waitFor()
    const c = await reminder(r5.id)
    if (c.status !== 'cancelled' || c.cancel_reason !== 'Khách đổi lịch' || c.cancelled_by !== OWNER.id) fail('cancel')
    await page.getByRole('dialog', { name: T5 }).getByRole('button', { name: 'Đóng' }).click()
    await page.getByRole('tab', { name: /^Đã huỷ/ }).click()
    await page.locator('table').getByText(T5).waitFor()
    await page.screenshot({ path: `${SHOTS}/1366-cancelled.png`, fullPage: true })
    await page.goto(`${BASE}/reminders?r=${r5.id}`)
    await page.getByRole('dialog', { name: T5 }).getByRole('button', { name: 'Mở lại' }).click()
    await page.getByText('Đã mở lại nhắc việc.').waitFor()
    if ((await reminder(r5.id)).status !== 'open') fail('reopen')
    const all = await api(`/reminders?select=id&title=like.*${uniq}*`)
    if (all.length < 4) fail('reminders must never disappear')
    await page.context().close()
  }
  ok('Laptop: edit (deadline, ưu tiên; snoozed time kept), complete + "Hoàn tác", cancel with reason → "Đã huỷ" tab, reopen; nothing deleted')

  // ---------- 7. Two devices stay in sync without reload (in-app check on focus / every 60 s)
  {
    const phone = await open(390)
    await phone.goto(`${BASE}/reminders?tab=overdue`)
    await phone.locator('.r-card', { hasText: T5 }).waitFor()
    // laptop user completes it through the same API the app uses
    const cur = await reminder(r5.id)
    await api('/rpc/set_reminder_status', { method: 'POST', body: JSON.stringify({ p_id: r5.id, p_version: cur.version, p_status: 'done' }) })
    await phone.evaluate(() => window.dispatchEvent(new Event('focus'))) // app comes back to the foreground
    await phone.locator('.r-card', { hasText: T5 }).waitFor({ state: 'detached' })
    // the overdue dot disappears once nothing of mine is overdue
    const stillOverdue = (await api(`/reminders?status=eq.open&due_at=lt.${new Date().toISOString()}&select=id,assigned_to,created_by`))
      .filter((r) => (r.assigned_to ?? r.created_by) === OWNER.id).length
    if (!stillOverdue && await phone.getByTestId('more-dot').count()) fail('dot should go away')
    await phone.context().close()
  }
  ok('Sync: a change made on another device shows on the phone when the app returns to the foreground (also every 60 s), no reload needed')

  // ---------- 8. Permissions: staff sees but cannot change another person's reminder; viewer read-only
  {
    const T7 = `[TEST] Việc của Dang ${uniq}`
    const [r7] = await api('/reminders', { method: 'POST', body: JSON.stringify({ org_id: org, kind: 'other', title: T7, due_at: new Date(Date.now() + 9 * H).toISOString() }) })
    const staff = await open(390, STAFF)
    await staff.goto(`${BASE}/reminders?nguoi=all&r=${r7.id}`)
    const d = staff.getByRole('dialog', { name: T7 })
    await d.getByText('Bạn chỉ xem được nhắc việc này').waitFor()
    if (await d.getByRole('button', { name: 'Hoàn thành' }).count()) fail('staff must not see actions')
    const res = await api(`/reminders?id=eq.${r7.id}`, { method: 'PATCH', body: JSON.stringify({ title: 'hack' }) }, STAFF)
    if (res.length) fail('staff API update must change nothing')
    let denied = false
    try { await api('/rpc/set_reminder_status', { method: 'POST', body: JSON.stringify({ p_id: r7.id, p_version: r7.version, p_status: 'done' }) }, STAFF) }
    catch { denied = true }
    if (!denied) fail('staff complete must be refused')
    // once assigned to the staff member, they may act and get an "assigned" notification
    await api(`/reminders?id=eq.${r7.id}`, { method: 'PATCH', body: JSON.stringify({ assigned_to: STAFF.id }) })
    if ((await notifs(r7.id, STAFF)).filter((n) => n.kind === 'assigned').length !== 1) fail('assigned notification')
    if ((await notifs(r7.id, OWNER)).length) fail('owner must not see staff notifications')
    await staff.reload()
    await staff.getByRole('dialog', { name: T7 }).getByRole('button', { name: 'Hoàn thành' }).waitFor()
    await staff.context().close()

    const viewer = await open(390, VIEWER)
    await viewer.goto(`${BASE}/reminders?nguoi=all`)
    await viewer.locator('.r-card').first().waitFor()
    if (await viewer.getByRole('button', { name: 'Nhắc việc mới' }).count()) fail('viewer must not create')
    if (await viewer.locator('.r-check').count()) fail('viewer must not complete')
    let vDenied = false
    try { await api('/reminders', { method: 'POST', body: JSON.stringify({ org_id: org, kind: 'other', title: 'v', due_at: new Date().toISOString() }) }, VIEWER) }
    catch { vDenied = true }
    if (!vDenied) fail('viewer insert must be refused')
    await viewer.context().close()
  }
  ok('Permissions: staff sees but cannot edit/complete others\' reminders (UI + API) until assigned; assignee notified once; viewer read-only')

  // ---------- 9. Phone navigation + responsive screens
  for (const w of [360, 390, 768, 1366]) {
    const page = await open(w, OWNER, phoneW(w) ? 760 : 900)
    for (const path of ['/', '/reminders', `/bookings/${booking.id}`]) {
      await page.goto(BASE + path)
      await page.locator('.content h1').first().waitFor()
      await page.waitForTimeout(300)
      if (!(await noOverflow(page))) fail(`${w}px ${path}: horizontal overflow`)
      const issue = await dateIssues(page)
      if (issue) fail(`${w}px ${path}: date format ${issue}`)
    }
    if (phoneW(w)) {
      const items = await page.locator('.bottom-nav > *').allInnerTexts()
      if (items.map((t) => t.trim()).join('|') !== 'Tổng quan|Booking|Điều xe|Báo giá|Thêm') fail(`bottom nav: ${items}`)
      await page.locator('.bottom-nav').getByRole('button', { name: /^Thêm/ }).click()
      const sheet = page.getByRole('dialog', { name: 'Thêm' })
      for (const t of ['Nhắc việc', 'Dữ liệu', 'Sao lưu', 'Đăng xuất']) await sheet.getByRole('button', { name: new RegExp(`^${t}`) }).waitFor()
      await page.screenshot({ path: `${SHOTS}/${w}-more.png` })
      await sheet.getByRole('button', { name: /^Sao lưu/ }).click()
      await page.getByText('Sao lưu / Khôi phục').first().waitFor()
      await page.goto(`${BASE}/reminders`)
      await page.locator('.r-cards, .empty').first().waitFor()
      const fab = await page.locator('.fab').boundingBox(), nav = await page.locator('.bottom-nav').boundingBox()
      if (fab.y + fab.height > nav.y) fail(`${w}px: + button overlaps bottom nav`)
    } else {
      await page.goto(`${BASE}/reminders`)
      await page.locator('.sidebar').getByRole('link', { name: /Nhắc việc/ }).waitFor()
    }
    await page.goto(BASE)
    await page.getByText('Nhắc việc quá hạn').waitFor()
    await page.screenshot({ path: `${SHOTS}/${w}-dashboard.png`, fullPage: true })
    await page.goto(`${BASE}/reminders`)
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${SHOTS}/${w}-reminders.png`, fullPage: true })
    await page.context().close()
  }
  ok('360/390/768/1366: Tổng quan, Nhắc việc, Booking without overflow, DD/MM/YYYY 24h; phone nav = Tổng quan · Booking · Điều xe · Báo giá · Thêm (Nhắc việc, Dữ liệu, Sao lưu)')

  // ---------- 10. Dashboard numbers match the Reminders tabs
  {
    const page = await open(1366, OWNER, 900)
    await page.goto(`${BASE}/reminders`)
    await page.locator('table, .empty').first().waitFor()
    const overdueTab = await tabCount(page, 'Quá hạn'), todayTab = await tabCount(page, 'Hôm nay')
    await page.goto(BASE)
    const kpi = async (label) => Number(await page.locator('.kpi', { hasText: label }).locator('.kpi-value').textContent())
    await page.getByText('Nhắc việc quá hạn').waitFor()
    if ((await kpi('Nhắc việc quá hạn')) !== overdueTab || (await kpi('Nhắc việc hôm nay')) !== todayTab)
      fail(`dashboard ${await kpi('Nhắc việc quá hạn')}/${await kpi('Nhắc việc hôm nay')} vs tabs ${overdueTab}/${todayTab}`)
    await page.context().close()
  }
  ok('Tổng quan: "Nhắc việc quá hạn" and "Nhắc việc hôm nay" equal the Quá hạn / Hôm nay tabs')

  console.log('\nALL REMINDER E2E CHECKS PASSED')
} finally {
  await browser.close()
}
