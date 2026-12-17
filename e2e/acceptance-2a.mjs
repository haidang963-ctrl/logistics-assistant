// Phase 2A acceptance (nghiệm thu): business cases for every reminder type, links (booking / xe / khách / người phụ trách),
// Deadline vs Thời điểm nhắc independence, "Sắp tới (7 ngày)", Vietnam time on devices in other time zones,
// completed / cancelled lists over 300 rows, overdue persistence without duplicate notifications, two-device sync.
// Local PostgreSQL + PostgREST only; every row is marked "[TEST]". Usage: node e2e/acceptance-2a.mjs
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
const SHOTS = process.env.SHOTS ?? 'e2e/screenshots/acceptance-2a'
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
const d3 = vnDate(Date.now() + 3 * 24 * H), d4 = vnDate(Date.now() + 4 * 24 * H)
const booking = await api('/rpc/save_booking', { method: 'POST', body: JSON.stringify({ p_org: org,
  p_booking: { transport_type: 'Export', customer_name: `[TEST] Khách nghiệm thu ${uniq}`, transport_at: at(d3, '07:00'),
    vehicle_type: '40HC', unit_count: 2, status: 'Confirmed' },
  p_units: [1, 2].map((i) => ({ vehicle_type: '40HC', container_no: `ACPU${uniq}${i}0`, pickup_at: at(d3, `0${i + 6}:00`), delivery_at: at(d4, `1${i}:00`) })),
  p_new_master: [{ kind: 'customer', name: `[TEST] Khách nghiệm thu ${uniq}` }] }) })
const units = await api(`/booking_units?booking_id=eq.${booking.id}&order=seq`)
const [cust] = await api(`/customers?name=eq.${encodeURIComponent(`[TEST] Khách nghiệm thu ${uniq}`)}`)
const latest = async () => (await api(`/reminders?org_id=eq.${org}&order=created_at.desc&limit=1`))[0]
const same = (a, b) => Date.parse(a) === Date.parse(b)

let step = 0
const ok = (m) => console.log(`✓ ${++step}. ${m}`)
const fail = (m) => { throw new Error(m) }

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' })
async function open(width, user = OWNER, height = 844, timezoneId = 'America/New_York', locale = 'en-US') {
  const mobile = width < 500
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale, timezoneId })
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
  const VN = 'Asia/Ho_Chi_Minh'
  async function fillDT(scope, label, ms) {
    const t = new Date(ms + 7 * H).toISOString().slice(11, 16).replace(':', '')
    await scope.getByLabel(`${label} - ngày`, { exact: true }).fill('')
    await scope.getByLabel(`${label} - ngày`, { exact: true }).pressSequentially(vnText(ms).replaceAll('/', ''))
    await scope.getByLabel(`${label} - giờ`, { exact: true }).fill('')
    await scope.getByLabel(`${label} - giờ`, { exact: true }).pressSequentially(t)
  }
  const vnFull = (iso) => `${vnText(Date.parse(iso))} ${new Date(Date.parse(iso) + 7 * H).toISOString().slice(11, 16)}`
  const rpc = (fn, body, user = OWNER) => api(`/rpc/${fn}`, { method: 'POST', body: JSON.stringify(body) }, user)

  // ---------- 1. Every reminder type, created the way an operator would, with its links
  const BEFORE = { '30 phút': 30, '2 giờ': 120, '1 ngày': 1440, '2 ngày': 2880 }
  const CASES = [
    { kind: 'book_truck', label: 'Đặt xe', from: 'booking', chip: /^Giờ vận chuyển/, before: '1 ngày', source: 'booking_transport', due: booking.transport_at },
    { kind: 'confirm_supplier', label: 'Xác nhận NVT', from: 1, chip: /^Giờ lấy hàng xe 1/, before: '2 giờ', who: STAFF,
      title: `[TEST] Xác nhận nhà vận tải + tài xế xe 1 ${uniq}`, source: 'unit_pickup', due: units[0].pickup_at },
    { kind: 'cutoff', label: 'Cut-off', from: 'booking', manual: at(d3, '05:00'), before: '1 ngày' },
    { kind: 'stuffing', label: 'Đóng hàng', from: 2, chip: /^Giờ lấy hàng xe 2/, before: '2 giờ', source: 'unit_pickup', due: units[1].pickup_at },
    { kind: 'delivery', label: 'Giao hàng', from: 1, chip: /^Giờ giao hàng xe 1/, before: '2 giờ', source: 'unit_delivery', due: units[0].delivery_at },
    { kind: 'container_drop', label: 'Hạ cont', from: 2, chip: /^Giờ giao hàng xe 2/, before: '1 ngày', source: 'unit_delivery', due: units[1].delivery_at },
    { kind: 'empty_return', label: 'Trả rỗng', from: 1, manual: at(d4, '17:00'), custom: at(d4, '08:30') },
    { kind: 'free_time', label: 'Miễn phí neo', from: 'booking', manual: at(vnDate(Date.now() + 6 * 24 * H), '17:00'), before: '2 ngày' },
    { kind: 'other', label: 'Khác', from: 'page', manual: at(d4, '09:00'), before: '30 phút', who: STAFF, title: `[TEST] Phát sinh: phí lưu bãi ${uniq}` },
  ]
  const R = {}
  {
    const page = await open(1366, OWNER, 900, VN, 'vi-VN')
    for (const c of CASES) {
      if (c.from === 'page') { await page.goto(`${BASE}/reminders`); await page.getByRole('button', { name: 'Nhắc việc mới' }).first().click() }
      else {
        if (!page.url().endsWith(`/bookings/${booking.id}`)) await page.goto(`${BASE}/bookings/${booking.id}`)
        await page.getByRole('button', { name: c.from === 'booking' ? 'Thêm nhắc việc' : `Nhắc việc cho xe ${c.from}` }).click()
      }
      const dlg = page.getByRole('dialog', { name: 'Nhắc việc mới' })
      await dlg.getByRole('radio', { name: c.label, exact: true }).click()
      if (c.from === 'page') await dlg.getByLabel(/^Khách hàng/).selectOption(cust.id)
      if (c.chip) await dlg.getByRole('button', { name: c.chip }).click()
      else await fillDT(dlg, 'Deadline', Date.parse(c.manual))
      if (c.custom) { await dlg.getByRole('radio', { name: 'Tự chọn' }).click(); await fillDT(dlg, 'Thời điểm nhắc', Date.parse(c.custom)) }
      else await dlg.getByRole('radio', { name: c.before, exact: true }).click()
      if (c.who) await dlg.getByLabel(/^Người phụ trách/).selectOption(c.who.id)
      if (c.title) await dlg.getByLabel('Tiêu đề *').fill(c.title)
      await dlg.getByRole('button', { name: 'Tạo nhắc việc' }).click()
      await page.getByText('Đã tạo nhắc việc.').last().waitFor()
      await dlg.waitFor({ state: 'detached' })
      const r = await latest()
      const due = c.due ?? c.manual
      const want = {
        kind: c.kind, booking_id: c.from === 'page' ? null : booking.id, unit_id: typeof c.from === 'number' ? units[c.from - 1].id : null,
        customer_id: cust.id, assigned_to: (c.who ?? OWNER).id, created_by: OWNER.id, source: c.source ?? 'manual', status: 'open',
      }
      for (const [k, v] of Object.entries(want)) if (r[k] !== v) fail(`${c.kind}: ${k} = ${r[k]}, expected ${v}`)
      if (!same(r.due_at, due)) fail(`${c.kind}: deadline ${r.due_at} expected ${due}`)
      const remind = c.custom ?? new Date(Date.parse(due) - BEFORE[c.before] * 60e3).toISOString()
      if (!same(r.remind_at, remind)) fail(`${c.kind}: reminder time ${r.remind_at} expected ${remind}`)
      if (!c.title && !r.title.includes(booking.booking_code)) fail(`${c.kind}: auto title "${r.title}"`)
      R[c.kind] = r
    }
    await page.goto(`${BASE}/bookings/${booking.id}`)
    await page.getByTestId('booking-reminders').getByText(R.book_truck.title).waitFor()
    await page.screenshot({ path: `${SHOTS}/1366-booking-9-types.png`, fullPage: true })
    await page.context().close()
  }
  ok('9 loại nhắc việc tạo trên giao diện, đúng liên kết: Đặt xe (theo giờ vận chuyển), Xác nhận NVT + tài xế (xe 1, giao nhân viên), Cut-off, Đóng hàng, Giao hàng, Hạ cont, Trả rỗng (giờ nhắc tự chọn), Miễn phí neo, Phát sinh (chỉ gắn khách)')

  // ---------- 2. Assignee: "Của tôi" vs "Tất cả", one "assigned" notification each
  {
    for (const k of ['confirm_supplier', 'other']) {
      const n = (await notifs(R[k].id, STAFF)).filter((x) => x.kind === 'assigned')
      if (n.length !== 1) fail(`assigned notification for ${k}: ${n.length}`)
    }
    const page = await open(390, STAFF, 844, VN, 'vi-VN')
    await page.goto(`${BASE}/reminders?tab=upcoming`)
    await page.locator('.r-card', { hasText: R.confirm_supplier.title }).waitFor()
    await page.goto(`${BASE}/reminders?tab=upcoming&nguoi=all`)
    await page.locator('.r-card', { hasText: R.book_truck.title }).waitFor()
    await page.context().close()
    const owner = await open(1366, OWNER, 900, VN, 'vi-VN')
    await owner.goto(`${BASE}/reminders?tab=upcoming&bk=${booking.booking_code}`)
    await owner.locator('table').getByText(R.book_truck.title).waitFor()
    if (await owner.locator('table').getByText(R.confirm_supplier.title).count()) fail('"Của tôi" must not show a reminder assigned to staff')
    await owner.getByLabel('Người phụ trách').selectOption(STAFF.id)
    await owner.locator('table').getByText(R.confirm_supplier.title).waitFor()
    await owner.context().close()
  }
  ok('Người phụ trách: nhân viên thấy việc được giao ở "Của tôi" và nhận đúng 1 thông báo giao việc; chủ thấy qua lọc người phụ trách / "Tất cả"')

  // ---------- 3. Deadline and reminder time stay independent
  {
    const page = await open(1366, OWNER, 900, VN, 'vi-VN')
    // a) Edit only the deadline of a hand-picked reminder time → reminder time unchanged
    await page.goto(`${BASE}/reminders?r=${R.empty_return.id}`)
    await page.getByRole('dialog', { name: R.empty_return.title }).getByRole('button', { name: 'Sửa' }).click()
    let form = page.getByRole('dialog', { name: 'Sửa nhắc việc' })
    await fillDT(form, 'Deadline', Date.parse(at(d4, '18:00')))
    await form.getByRole('button', { name: 'Lưu thay đổi' }).click()
    await page.getByText('Đã lưu lên máy chủ.').last().waitFor()
    let e = await reminder(R.empty_return.id)
    if (!same(e.due_at, at(d4, '18:00')) || !same(e.remind_at, at(d4, '08:30'))) fail(`edit deadline: ${e.due_at} / ${e.remind_at}`)
    // b) Edit only the reminder time → deadline unchanged
    await page.getByRole('dialog', { name: R.empty_return.title }).getByRole('button', { name: 'Sửa' }).click()
    form = page.getByRole('dialog', { name: 'Sửa nhắc việc' })
    await fillDT(form, 'Thời điểm nhắc', Date.parse(at(d4, '09:15')))
    await form.getByRole('button', { name: 'Lưu thay đổi' }).click()
    await page.getByText('Đã lưu lên máy chủ.').last().waitFor()
    e = await reminder(R.empty_return.id)
    if (!same(e.due_at, at(d4, '18:00')) || !same(e.remind_at, at(d4, '09:15'))) fail(`edit reminder time: ${e.due_at} / ${e.remind_at}`)
    // c) Snooze → only the reminder time
    const until = new Date(Date.now() + 2 * H).toISOString()
    await rpc('snooze_reminder', { p_id: R.cutoff.id, p_version: R.cutoff.version, p_until: until })
    e = await reminder(R.cutoff.id)
    if (!same(e.due_at, R.cutoff.due_at) || !same(e.remind_at, until)) fail('snooze moved the deadline')
    // d) Linked unit time changes → deadline does NOT follow by itself; explicit "Cập nhật theo giờ mới"
    const newPickup = new Date(Date.parse(units[0].pickup_at) + 90 * 60e3).toISOString()
    await api(`/booking_units?id=eq.${units[0].id}&version=eq.${units[0].version}`, { method: 'PATCH', body: JSON.stringify({ pickup_at: newPickup }) })
    if (!same((await reminder(R.confirm_supplier.id)).due_at, units[0].pickup_at)) fail('deadline followed the unit by itself')
    await page.goto(`${BASE}/reminders?r=${R.confirm_supplier.id}`)
    let dlg = page.getByRole('dialog', { name: R.confirm_supplier.title })
    await dlg.getByText('Deadline không tự đổi theo').waitFor()
    await page.screenshot({ path: `${SHOTS}/1366-linked-time-changed.png` })
    await dlg.getByRole('button', { name: 'Cập nhật theo giờ mới' }).click()
    await page.getByText('Đã cập nhật Deadline theo giờ mới.').waitFor()
    e = await reminder(R.confirm_supplier.id)
    if (!same(e.due_at, newPickup) || !same(e.remind_at, new Date(Date.parse(newPickup) - 120 * 60e3).toISOString())) fail('update to new unit time')
    // e) Same, but the reminder was snoozed: the snoozed time is kept
    const r2 = await reminder(R.stuffing.id)
    const snoozedTo = new Date(Date.now() + 3 * H).toISOString()
    await rpc('snooze_reminder', { p_id: r2.id, p_version: r2.version, p_until: snoozedTo })
    const u2 = (await api(`/booking_units?id=eq.${units[1].id}`))[0]
    const newPickup2 = new Date(Date.parse(u2.pickup_at) + 60 * 60e3).toISOString()
    await api(`/booking_units?id=eq.${u2.id}&version=eq.${u2.version}`, { method: 'PATCH', body: JSON.stringify({ pickup_at: newPickup2 }) })
    await page.goto(`${BASE}/reminders?r=${r2.id}`)
    dlg = page.getByRole('dialog', { name: r2.title })
    await dlg.getByRole('button', { name: 'Cập nhật theo giờ mới' }).click()
    await page.getByText('Đã cập nhật Deadline theo giờ mới.').waitFor()
    e = await reminder(r2.id)
    if (!same(e.due_at, newPickup2) || !same(e.remind_at, snoozedTo)) fail(`snoozed time lost on deadline update: ${e.remind_at}`)
    // History shows both fields separately
    const logs = await api(`/audit_logs?record_id=eq.${R.empty_return.id}&order=changed_at`)
    if (logs.filter((l) => l.field === 'due_at').length !== 1 || logs.filter((l) => l.field === 'remind_at').length !== 1) fail('history per field')
    await page.context().close()
  }
  ok('Deadline và Thời điểm nhắc độc lập: sửa deadline giữ giờ nhắc tự chọn; sửa giờ nhắc giữ deadline; hoãn chỉ đổi giờ nhắc; đổi giờ xe không tự đổi deadline (có nút "Cập nhật theo giờ mới", giữ giờ đã hoãn)')

  // ---------- 4. Overdue never disappears, never duplicated
  const TO = `[TEST] Quá hạn trả rỗng ${uniq}`
  {
    const [ro] = await api('/reminders', { method: 'POST', body: JSON.stringify({ org_id: org, kind: 'empty_return', title: TO, booking_id: booking.id,
      unit_id: units[1].id, due_at: new Date(Date.now() - 30 * 60e3).toISOString(), remind_at: new Date(Date.now() - 90 * 60e3).toISOString() }) })
    const phone = await open(390, OWNER, 844, 'America/Los_Angeles')
    const laptop = await open(1366, OWNER, 900, VN, 'vi-VN')
    for (let i = 0; i < 3; i++) {
      await Promise.all([phone.goto(`${BASE}/reminders`), laptop.goto(`${BASE}/reminders`), rpc('check_my_reminders', { p_org: org })])
      await Promise.all([phone.evaluate(() => window.dispatchEvent(new Event('focus'))), laptop.evaluate(() => window.dispatchEvent(new Event('focus')))])
    }
    await phone.waitForTimeout(800)
    let n = await notifs(ro.id)
    if (n.length !== 1 || n[0].kind !== 'overdue') fail(`overdue notifications: ${JSON.stringify(n.map((x) => x.kind))}`)
    // Read the notification: the reminder stays overdue
    await api(`/notifications?id=eq.${n[0].id}`, { method: 'PATCH', body: JSON.stringify({ read_at: new Date().toISOString() }) })
    await laptop.goto(`${BASE}/reminders?tab=overdue`)
    await laptop.locator('table').getByText(TO).waitFor()
    // Snoozing an overdue reminder: still overdue (deadline passed), no new notification
    await rpc('snooze_reminder', { p_id: ro.id, p_version: ro.version, p_until: new Date(Date.now() + H).toISOString() })
    for (let i = 0; i < 3; i++) await rpc('check_my_reminders', { p_org: org })
    await phone.goto(`${BASE}/reminders`)
    await phone.getByRole('tab', { name: /^Quá hạn/ }).click()
    await phone.locator('.r-card', { hasText: TO }).waitFor()
    if ((await notifs(ro.id)).length !== 1) fail('duplicate after snooze')
    if ((await phone.getByTestId('more-dot').count()) !== 1) fail('red dot on Thêm')
    await phone.screenshot({ path: `${SHOTS}/390-overdue-stays.png` })
    await phone.context().close(); await laptop.context().close()
    R.overdue = await reminder(ro.id)
  }
  ok('Quá hạn: mở lại app nhiều lần trên 2 máy + kiểm tra lặp → đúng 1 thông báo; đã đọc / đã hoãn vẫn nằm ở tab Quá hạn, chấm đỏ vẫn còn')

  // ---------- 5. Completed / cancelled lists with more than 300 rows: server paging + server filters
  {
    const mk = (status, i) => ({ org_id: org, kind: i < 25 ? 'cutoff' : 'other', title: `[TEST] Lô ${status} ${uniq} #${i}`, status,
      booking_id: status === 'done' && i >= 30 && i < 40 ? booking.id : null,
      due_at: new Date(Date.now() - (i + 1) * H).toISOString(), remind_at: new Date(Date.now() - (i + 2) * H).toISOString() })
    await api('/reminders', { method: 'POST', body: JSON.stringify(Array.from({ length: 320 }, (_, i) => mk('done', i))), headers: { Prefer: 'return=minimal' } })
    await api('/reminders', { method: 'POST', body: JSON.stringify(Array.from({ length: 310 }, (_, i) => mk('cancelled', i))), headers: { Prefer: 'return=minimal' } })
    const cnt = async (q) => (await api(`/reminders?select=id&org_id=eq.${org}&assigned_to=eq.${OWNER.id}&${q}`)).length
    const doneAll = await cnt('status=eq.done'), cancAll = await cnt('status=eq.cancelled')
    if (doneAll < 320 || cancAll < 310) fail('bulk data')
    const page = await open(1366, OWNER, 900, VN, 'vi-VN')
    const t0 = Date.now()
    await page.goto(`${BASE}/reminders?tab=done`)
    await page.locator('table tbody tr').nth(49).waitFor()
    const loadMs = Date.now() - t0
    if ((await tabCount(page, 'Đã hoàn thành')) !== doneAll || (await tabCount(page, 'Đã huỷ')) !== cancAll) fail('closed tab counts')
    if ((await page.locator('table tbody tr').count()) !== 50) fail('first page = 50')
    await page.getByText(`Đang hiện 50 / ${doneAll} việc`).waitFor()
    await page.getByRole('button', { name: /^Xem thêm/ }).click()
    await page.locator('table tbody tr').nth(99).waitFor()
    await page.getByRole('button', { name: /^Xem thêm/ }).click()
    await page.locator('table tbody tr').nth(149).waitFor()
    // newest completed first
    const firstTitle = await page.locator('table tbody tr').first().locator('.r-title').textContent()
    const [newest] = await api(`/reminders?select=title&org_id=eq.${org}&assigned_to=eq.${OWNER.id}&status=eq.done&order=completed_at.desc,id.asc&limit=1`)
    if (firstTitle !== newest.title) fail(`order: ${firstTitle} vs ${newest.title}`)
    await page.getByLabel('Loại nhắc việc').selectOption('cutoff')
    await page.waitForFunction((n) => document.querySelector('[role=tab][aria-selected=true] .r-tab-count')?.textContent === String(n),
      await cnt('status=eq.done&kind=eq.cutoff'))
    await page.getByLabel('Loại nhắc việc').selectOption('')
    await page.getByLabel('Booking', { exact: true }).fill(booking.booking_code)
    await page.waitForFunction(() => document.querySelector('[role=tab][aria-selected=true] .r-tab-count')?.textContent === '10')
    if ((await page.locator('table tbody tr').count()) !== 10) fail('booking filter on completed')
    await page.screenshot({ path: `${SHOTS}/1366-done-paged.png` })
    await page.context().close()
    const phone = await open(390, OWNER, 844, VN, 'vi-VN')
    await phone.goto(`${BASE}/reminders?tab=cancelled`)
    await phone.locator('.r-card').nth(49).waitFor()
    if ((await phone.locator('.r-card').count()) !== 50) fail('phone first page')
    await phone.getByRole('button', { name: /^Xem thêm/ }).click()
    await phone.locator('.r-card').nth(99).waitFor()
    if (!(await noOverflow(phone))) fail('390 overflow')
    await phone.screenshot({ path: `${SHOTS}/390-cancelled-paged.png` })
    await phone.context().close()
    console.log(`   (${doneAll} đã hoàn thành / ${cancAll} đã huỷ; trang đầu hiện trong ${loadMs} ms)`)
  }
  ok('Trên 300 việc đã hoàn thành / đã huỷ: số trên tab là tổng thật, phân trang 50 mục từ máy chủ ("Xem thêm"), mới nhất trước, lọc loại và booking tính trên toàn bộ dữ liệu')

  // ---------- 6. Vietnam time on devices set to other time zones
  const TZ = `[TEST] Kiểm tra múi giờ ${uniq}`
  {
    const phone = await open(390, OWNER, 844, 'America/Los_Angeles', 'en-US')
    await phone.goto(`${BASE}/reminders`)
    await phone.getByRole('button', { name: 'Nhắc việc mới' }).click()
    const dlg = phone.getByRole('dialog', { name: 'Nhắc việc mới' })
    await dlg.getByRole('radio', { name: 'Khác' }).click()
    await fillDT(dlg, 'Deadline', Date.parse(at(d4, '08:00')))
    await dlg.getByRole('radio', { name: '30 phút' }).click()
    await dlg.getByLabel('Tiêu đề *').fill(TZ)
    if (!(await dlg.getByTestId('remind-preview').textContent()).includes(`${vnText(Date.parse(at(d4, '08:00')))} 07:30`)) fail('preview in VN time')
    await dlg.getByRole('button', { name: 'Tạo nhắc việc' }).click()
    await phone.getByText('Đã tạo nhắc việc.').last().waitFor()
    const r = await byTitle(TZ)
    if (r.due_at.slice(0, 16) !== `${d4}T01:00` || r.remind_at.slice(0, 16) !== `${d4}T00:30`) fail(`stored UTC: ${r.due_at} ${r.remind_at}`)
    const laptop = await open(1366, OWNER, 900, 'Asia/Tokyo', 'ja-JP')
    for (const p of [phone, laptop]) {
      await p.goto(`${BASE}/reminders?r=${r.id}`)
      const d = p.getByRole('dialog', { name: TZ })
      await d.getByText(`${vnText(Date.parse(at(d4, '08:00')))} 08:00`, { exact: true }).waitFor()
      await d.getByText(`${vnText(Date.parse(at(d4, '08:00')))} 07:30 (trước 30 phút)`, { exact: true }).waitFor()
      const issue = await dateIssues(p)
      if (issue) fail(`date format ${issue}`)
    }
    R.tz = r
    await phone.context().close(); await laptop.context().close()
  }
  ok('Múi giờ: điện thoại đặt giờ Mỹ (en-US) nhập 08:00 → lưu 01:00 UTC; điện thoại và laptop đặt giờ Nhật đều hiện 08:00 / nhắc 07:30 giờ Việt Nam, DD/MM/YYYY 24h')

  // ---------- 7. Two devices: edit on one, stale edit on the other is refused, completion shows up on focus
  {
    const phone = await open(390, OWNER, 844, VN, 'vi-VN')
    const laptop = await open(1366, OWNER, 900, VN, 'vi-VN')
    await phone.goto(`${BASE}/reminders?r=${R.tz.id}`)
    await laptop.goto(`${BASE}/reminders?r=${R.tz.id}`)
    await laptop.getByRole('dialog', { name: TZ }).getByRole('button', { name: 'Sửa' }).click()
    await phone.getByRole('dialog', { name: TZ }).getByRole('button', { name: 'Sửa' }).click()
    let f = phone.getByRole('dialog', { name: 'Sửa nhắc việc' })
    await f.getByRole('radio', { name: 'Cao' }).click()
    await f.getByRole('button', { name: 'Lưu thay đổi' }).click()
    await phone.getByText('Đã lưu lên máy chủ.').waitFor()
    f = laptop.getByRole('dialog', { name: 'Sửa nhắc việc' })
    await f.getByRole('radio', { name: 'Thấp' }).click()
    await f.getByRole('button', { name: 'Lưu thay đổi' }).click()
    await f.getByText(/vừa được người khác cập nhật/).waitFor()
    if ((await reminder(R.tz.id)).priority !== 'high') fail('stale edit overwrote the newer one')
    await laptop.screenshot({ path: `${SHOTS}/1366-conflict.png` })
    // Phone completes; laptop list (no reload) picks it up when it comes back to the foreground
    await laptop.goto(`${BASE}/reminders?tab=upcoming`)
    await laptop.locator('table').getByText(TZ).waitFor()
    await phone.getByRole('dialog', { name: TZ }).getByRole('button', { name: 'Hoàn thành' }).click()
    await phone.getByText('Đã hoàn thành nhắc việc.').waitFor()
    await laptop.evaluate(() => window.dispatchEvent(new Event('focus')))
    await laptop.locator('table').getByText(TZ).waitFor({ state: 'detached' })
    await laptop.getByRole('tab', { name: /^Đã hoàn thành/ }).click()
    await laptop.locator('table').getByText(TZ).waitFor()
    await phone.context().close(); await laptop.context().close()
  }
  ok('Hai thiết bị: sửa trên điện thoại → laptop đang mở bản cũ bị từ chối lưu (không ghi đè); hoàn thành trên điện thoại → laptop tự cập nhật khi quay lại, không cần tải lại')

  // ---------- 8. "Sắp tới (7 ngày)" on Tổng quan opens exactly those reminders
  {
    const page = await open(1366, OWNER, 900, VN, 'vi-VN')
    await page.goto(`${BASE}/`)
    const kpi = page.locator('.kpi', { hasText: 'Sắp tới (7 ngày)' })
    const n = Number(await kpi.locator('.kpi-value').textContent())
    await kpi.click()
    await page.waitForURL(/xem=7ngay/)
    await page.getByTestId('week-banner').getByText(`${n} việc`).waitFor()
    await page.waitForFunction((n) => document.querySelectorAll('table tbody tr').length === n, n, { timeout: 5000 })
      .catch(async () => fail(`7-day list: ${await page.locator('table tbody tr').count()} vs ${n}`))
    if (!(await page.locator('table').getByText(R.free_time.title).count()) && Date.parse(R.free_time.remind_at) < Date.parse(at(vnDate(Date.now() + 8 * 24 * H), '00:00')))
      fail('free_time reminder within 7 days missing')
    await page.screenshot({ path: `${SHOTS}/1366-week.png` })
    await page.getByRole('tab', { name: /^Ngày mai/ }).click()
    await page.getByTestId('week-banner').waitFor({ state: 'detached', timeout: 5000 }).catch(() => fail('tab click leaves the 7-day view'))
    await page.context().close()
    const phone = await open(390, OWNER, 844, VN, 'vi-VN')
    await phone.goto(`${BASE}/`)
    await phone.locator('.kpi', { hasText: 'Sắp tới (7 ngày)' }).click()
    await phone.getByTestId('week-banner').waitFor()
    await phone.waitForFunction((n) => document.querySelectorAll('.r-card').length === n, n, { timeout: 5000 })
      .catch(async () => fail(`7-day list on phone: ${await phone.locator('.r-card').count()} vs ${n}`))
    await phone.screenshot({ path: `${SHOTS}/390-week.png` })
    await phone.context().close()
  }
  ok('"Sắp tới (7 ngày)" trên Tổng quan mở đúng danh sách 7 ngày tới (từ ngày mai), cùng con số, trên laptop và điện thoại')

  console.log('\nALL PHASE 2A ACCEPTANCE CHECKS PASSED')
} finally {
  await browser.close()
}
