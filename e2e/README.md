# Local end-to-end smoke test

Runs the real app in Chrome against a local PostgreSQL + PostgREST (no Supabase account needed).
It checks the Phase 1 acceptance flow: create on phone, edit on laptop, same record on both,
history, conflict protection, dispatch quick update, master data.

1. Create a test database and apply `supabase/tests/supabase_stub.sql` + `supabase/migrations/*.sql`.
2. Seed a user and organization (see the top of `smoke.mjs` for the test user id/email) with
   `select public.bootstrap_organization('Test', 'dang@test.local')` after inserting into `auth.users`.
3. Start PostgREST on :3000 with `jwt-secret = test-secret-test-secret-test-secret-123456`.
4. `VITE_SUPABASE_URL=http://localhost:5173/sb VITE_SUPABASE_ANON_KEY=x npx vite --config e2e/vite.e2e.config.ts`
5. `node e2e/smoke.mjs`

The stub is only for testing. Never run it on a real Supabase project.

Also: `node e2e/responsive.mjs` checks every main screen at 360, 390, 768, 1366 and 1920 px
(no horizontal overflow, save button not covered, nothing hidden behind the bottom navigation).

`node e2e/polish.mjs` runs regression checks for Vietnamese date/time format (browser forced to en-US / New York),
invalid date blocking, phone keyboard + sticky save bar, mobile history (5 + "Xem toàn bộ"), and mobile dispatch cards.

`node e2e/phase1-final.mjs` is the final Phase 1 regression: bottom nav + safe area, keyboard in dialogs, dispatch with a
3-unit booking at 360/390/768/1366 (search by code/container/plate/driver, supplier + unit-status filters), per-unit status
updates, booking-vs-unit status notes, two-device sync with a stale dialog, and audit rows only on real saves.

`node e2e/reminders.mjs` is the Phase 2A check (reminders + in-app notifications): create from the reminders page,
a booking and a unit; filters and tabs; overdue/"due" notifications created once even when phone and laptop reopen
together; bell count vs red dot on "Thêm"; snooze history; edit / complete + undo / cancel / reopen; sync on focus;
staff/viewer permissions; 360/390/768/1366 layouts; dashboard counts. Needs migration 0003 applied and
`e2e/seed-users.sql` (staff + viewer test users). Screenshots: `e2e/screenshots/reminders/`.

`node e2e/acceptance-2a.mjs` is the Phase 2A acceptance run: all 9 reminder types created from the UI with their links
(booking / unit / customer / assignee), Deadline vs reminder time independence (edit, snooze, linked unit time change),
overdue reminders that stay and notify once across devices, >300 completed/cancelled rows (server paging + filters),
Vietnam time on devices set to US / Japan time zones, two-device conflict + sync, "Sắp tới (7 ngày)".
Screenshots: `e2e/screenshots/acceptance-2a/`.

`node e2e/quotations.mjs` (fresh database + `e2e/seed-users.sql`) covers Quotations: filters, sorting, Excel export.

`node e2e/laptop-board.mjs` (needs migration 0021, fresh database + `e2e/seed-users.sql`) covers the laptop booking screen: new / edit booking,
per-truck cards, progress, fees, reminders, Brotex, filters + Excel, unsaved-changes guard, viewer role, 900–1440 px.

`node e2e/mobile-board.mjs` (same setup, its own fresh database) covers booking on a 390×844 phone (field order, calendar sheet, per-truck page,
Back button, progress, fees, Brotex, viewer) and the laptop calendar under the date boxes.
