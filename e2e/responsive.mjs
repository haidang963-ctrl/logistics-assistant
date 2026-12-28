// Responsive check: every main screen at 5 widths. Fails on horizontal overflow,
// on a save button hidden behind the bottom navigation, or on page errors.
// Usage: node e2e/responsive.mjs   (same setup as smoke.mjs; needs at least one booking)
import { chromium } from 'playwright'
import crypto from 'node:crypto'
import fs from 'node:fs'

const BASE = 'http://localhost:5173'
const SECRET = process.env.JWT_SECRET ?? 'test-secret-test-secret-test-secret-123456'
const USER = { id: '11111111-1111-1111-1111-111111111111', email: 'dang@test.local' }
const SHOTS = process.env.SHOTS ?? 'e2e/screenshots/responsive'
fs.mkdirSync(SHOTS, { recursive: true })
const WIDTHS = [
  { name: '360-small-phone', width: 360, height: 760 },
  { name: '390-iphone', width: 390, height: 844 },
  { name: '768-tablet', width: 768, height: 1024 },
  { name: '1366-laptop', width: 1366, height: 768 },
  { name: '1920-desktop', width: 1920, height: 1080 },
]

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 3600
const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER.id, email: USER.email, role: 'authenticated', aud: 'authenticated', exp })}`
const token = `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`
const session = { access_token: token, refresh_token: 'x', token_type: 'bearer', expires_in: 3600, expires_at: exp,
  user: { id: USER.id, email: USER.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } }

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' })
const problems = []
try {
  for (const vp of WIDTHS) {
    const mobile = vp.width < 500
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: mobile, hasTouch: mobile })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => problems.push(`${vp.name}: page error ${e.message}`))
    await page.goto(BASE)
    await page.evaluate((s) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(s)), session)
    await page.goto(`${BASE}/bookings`)
    const links = page.locator('a[href^="/bookings/"]:not([href$="/new"])')
    await links.first().waitFor({ state: 'attached' })
    // Prefer the booking with the most units (best layout stress test)
    const preferred = links.filter({ hasText: process.env.DETAIL_CODE ?? 'HD2612-002' })
    const detail = await ((await preferred.count()) ? preferred : links).first().getAttribute('href')

    const screens = [
      ['dashboard', '/'], ['bookings', '/bookings'], ['booking-new', '/bookings/new'], ['booking-detail', detail],
      ['booking-edit', `${detail}/edit`], ['dispatch', '/dispatch'], ['quotations', '/quotations'], ['data', '/data'], ['backup', '/backup'], ['calendar', '/calendar'], ['calendar-month', '/calendar?phan=lich'], ['reports', '/reports'], ['more', '/more'], ['reminders', '/reminders'],
    ]
    for (const [name, path] of screens) {
      await page.goto(`${BASE}${path}`)
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(150)
      const r = await page.evaluate(() => {
        const doc = document.documentElement
        const overflow = doc.scrollWidth - window.innerWidth
        // elements sticking out of the viewport on the right
        const wide = [...document.querySelectorAll('body *')].filter((el) => {
          const b = el.getBoundingClientRect()
          if (!b.width || getComputedStyle(el).position === 'fixed') return false
          let p = el.parentElement
          while (p) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return false; p = p.parentElement }
          return b.right > window.innerWidth + 1
        }).slice(0, 3).map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`)
        // primary save button must not be covered (e.g. by the bottom nav)
        const save = document.querySelector('.save-bar .btn-primary')
        let saveCovered = false
        if (save) {
          const b = save.getBoundingClientRect()
          const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
          saveCovered = !hit || !(hit === save || save.contains(hit))
        }
        // last element of the page must be reachable above the bottom nav
        const nav = document.querySelector('.bottom-nav')
        const navTop = nav && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect().top : window.innerHeight
        window.scrollTo(0, doc.scrollHeight)
        const main = document.querySelector('main')
        const lastBottom = main ? main.lastElementChild?.getBoundingClientRect().bottom ?? 0 : 0
        return { overflow, wide, saveCovered, hiddenBehindNav: lastBottom > navTop + 1 }
      })
      if (r.overflow > 0) problems.push(`${vp.name} ${name}: horizontal overflow ${r.overflow}px ${r.wide.join(', ')}`)
      if (r.saveCovered) problems.push(`${vp.name} ${name}: save button covered`)
      if (r.hiddenBehindNav) problems.push(`${vp.name} ${name}: content hidden behind bottom nav`)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: `${SHOTS}/${vp.name}-${name}.png`, fullPage: true })
    }
    console.log(`✓ ${vp.name}: ${screens.length} screens checked`)
    await ctx.close()
  }
} finally {
  await browser.close()
}
if (problems.length) {
  console.log('\nPROBLEMS:\n' + problems.join('\n'))
  process.exit(1)
}
console.log('\nALL RESPONSIVE CHECKS PASSED')
