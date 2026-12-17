-- Phase 2A database test: reminders + notifications (RLS, duplicates, snooze history, status changes).
-- Run on a THROWAWAY database after supabase_stub.sql and all migrations (see run_db_tests.sh).
-- Everything runs in one transaction that is rolled back at the end.
\set ON_ERROR_STOP 1
begin;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$
begin if not coalesce(c, false) then raise exception 'ASSERT FAILED: %', m; end if; end $$;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'staff1@a.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'staff2@a.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'viewer@a.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'owner@b.test');
select public.bootstrap_organization('[TEST] Org A', 'owner@a.test') as org_a \gset
select public.bootstrap_organization('[TEST] Org B', 'owner@b.test') as org_b \gset
insert into organization_members (org_id, user_id, role) values
  (:'org_a', '00000000-0000-0000-0000-0000000000a2', 'staff'),
  (:'org_a', '00000000-0000-0000-0000-0000000000a3', 'staff'),
  (:'org_a', '00000000-0000-0000-0000-0000000000a4', 'viewer');
select set_config('t.org_a', :'org_a', true), set_config('t.org_b', :'org_b', true);
\set OWNER '00000000-0000-0000-0000-0000000000a1'
\set S1 '00000000-0000-0000-0000-0000000000a2'
\set S2 '00000000-0000-0000-0000-0000000000a3'
\set VIEWER '00000000-0000-0000-0000-0000000000a4'
\set OWNER_B '00000000-0000-0000-0000-0000000000b1'

set local role authenticated;

-- ===== Data: one booking with 2 units in A, one booking in B
set local request.jwt.claim.sub = :'OWNER';
select (public.save_booking(:'org_a', '{"transport_type":"Export","customer_name":"[TEST] Khách A","status":"New"}',
  '[{"container_no":"TEST0000001"},{"container_no":"TEST0000002"}]', '[{"kind":"customer","name":"[TEST] Khách A"}]'))->>'id' as bk_a \gset
select id as unit1 from booking_units where booking_id = :'bk_a' and seq = 1 \gset
select id as cust_a from customers where org_id = :'org_a' \gset
set local request.jwt.claim.sub = :'OWNER_B';
select (public.save_booking(:'org_b', '{"transport_type":"Import","customer_name":"[TEST] Khách B"}',
  '[{"container_no":"TESTB000001"}]'))->>'id' as bk_b \gset
select id as unit_b from booking_units where booking_id = :'bk_b' \gset
select set_config('t.unit_b', :'unit_b', true);

-- ===== 1. Create: standalone, customer-only, booking, unit (staff 1)
set local request.jwt.claim.sub = :'S1';
insert into reminders (org_id, kind, title, due_at, remind_at) values
  (:'org_a', 'other', '[TEST] Độc lập', now() + interval '2 day', now() + interval '1 day') returning id as r_free \gset
insert into reminders (org_id, kind, title, due_at, customer_id) values
  (:'org_a', 'other', '[TEST] Theo khách', now() + interval '3 day', :'cust_a') returning id as r_cust \gset
insert into reminders (org_id, kind, title, due_at, remind_at, booking_id, priority) values
  (:'org_a', 'cutoff', '[TEST] Cut-off', now() + interval '1 day', now() - interval '1 hour', :'bk_a', 'high') returning id as r_bk \gset
insert into reminders (org_id, kind, title, due_at, unit_id) values
  (:'org_a', 'empty_return', '[TEST] Trả rỗng xe 1', now() - interval '1 hour', :'unit1') returning id as r_unit \gset
do $$ begin
  assert (select created_by = '00000000-0000-0000-0000-0000000000a2' and assigned_to = created_by and status = 'open'
          from reminders where title = '[TEST] Độc lập'), 'creator + default assignee';
  assert (select remind_at = due_at from reminders where title = '[TEST] Theo khách'), 'remind_at defaults to deadline';
  assert (select booking_id is not null from reminders where title = '[TEST] Trả rỗng xe 1'), 'booking filled from unit';
  assert (select count(*) from audit_logs where table_name = 'reminders' and action = 'INSERT') = 4, 'creation history';
  assert (select booking_id is not null from audit_logs where table_name = 'reminders' and record_id =
          (select id from reminders where title = '[TEST] Cut-off') limit 1), 'reminder history linked to booking';
end $$;
\echo ✓ 1. create: standalone, customer, booking, unit; creator/assignee/history set

-- ===== 2. Cross-organization links and foreign orgs are rejected
do $$ declare n int := 0; begin
  -- unit of org B (not even visible to A)
  begin insert into reminders (org_id, kind, title, due_at, unit_id)
        values (current_setting('t.org_a')::uuid, 'other', 'x', now(), current_setting('t.unit_b')::uuid);
  exception when check_violation then n := n + 1; end;
  -- reminder inside org B
  begin insert into reminders (org_id, kind, title, due_at) values (current_setting('t.org_b')::uuid, 'other', 'x', now());
  exception when insufficient_privilege or check_violation then n := n + 1; end;
  -- assignee outside the organization
  begin insert into reminders (org_id, kind, title, due_at, assigned_to)
        values (current_setting('t.org_a')::uuid, 'other', 'x', now(), '00000000-0000-0000-0000-0000000000b1');
  exception when check_violation then n := n + 1; end;
  assert n = 3, 'cross-org links rejected: ' || n;
end $$;
-- unit belongs to another booking of the same org
set local request.jwt.claim.sub = :'OWNER';
select (public.save_booking(:'org_a', '{"transport_type":"Domestic","customer_name":"[TEST] Khách A2"}'))->>'id' as bk_a2 \gset
do $$ declare ok boolean := false; begin
  begin insert into reminders (org_id, kind, title, due_at, booking_id, unit_id)
        select current_setting('t.org_a')::uuid, 'other', 'x', now(), b.id, u.id
        from bookings b, booking_units u where b.customer_name = '[TEST] Khách A2' and u.container_no = 'TEST0000001';
  exception when check_violation then ok := true; end;
  assert ok, 'unit must belong to the booking';
end $$;
\echo ✓ 2. links to other organizations / bookings / non-members rejected

-- ===== 3. RLS by role
set local request.jwt.claim.sub = :'OWNER_B';
do $$ begin
  assert (select count(*) from reminders) = 0, 'org B sees no reminders of A';
  assert (select count(*) from notifications) = 0, 'org B sees no notifications of A';
end $$;
do $$ declare ok boolean := false; begin
  begin perform public.check_my_reminders(current_setting('t.org_a')::uuid);
  exception when insufficient_privilege then ok := true; end;
  assert ok, 'org B cannot check org A';
end $$;
set local request.jwt.claim.sub = :'VIEWER';
do $$ declare ok boolean := false; begin
  assert (select count(*) from reminders) = 4, 'viewer reads';
  begin insert into reminders (org_id, kind, title, due_at) values (current_setting('t.org_a')::uuid, 'other', 'v', now());
  exception when insufficient_privilege then ok := true; end;
  assert ok, 'viewer cannot create';
  update reminders set title = 'hack';
  assert (select count(*) from reminders where title = 'hack') = 0, 'viewer cannot edit';
end $$;
set local request.jwt.claim.sub = :'S2';
do $$ declare ok boolean := false; begin
  update reminders set title = 'hack' where title = '[TEST] Độc lập';
  assert (select count(*) from reminders where title = 'hack') = 0, 'staff cannot edit others reminders';
  begin perform public.set_reminder_status(r.id, r.version, 'done') from reminders r where r.title = '[TEST] Độc lập';
  exception when sqlstate 'PT409' then ok := true; end;
  assert ok, 'staff cannot complete others reminders';
end $$;
do $$ declare ok boolean := false; begin
  begin delete from reminders; exception when insufficient_privilege then ok := true; end;
  assert ok, 'nobody can delete reminders';
end $$;
set local request.jwt.claim.sub = :'OWNER';
do $$ declare ok boolean := false; begin
  begin delete from reminders; exception when insufficient_privilege then ok := true; end;
  assert ok, 'owner cannot delete either';
  update reminders set priority = 'high' where title = '[TEST] Theo khách';
  assert (select priority from reminders where title = '[TEST] Theo khách') = 'high', 'owner edits any reminder';
end $$;
\echo ✓ 3. RLS: other org sees nothing, viewer read-only, staff only own/assigned, owner all, no deletes

-- ===== 4. Assignment: notification for the assignee, who may then work on it
set local request.jwt.claim.sub = :'S1';
update reminders set assigned_to = :'S2' where title = '[TEST] Độc lập';
set local request.jwt.claim.sub = :'S2';
do $$ begin
  assert (select count(*) from notifications where kind = 'assigned') = 1, 'assignee notified once';
  update reminders set notes = 'S2 ghi chú' where title = '[TEST] Độc lập';
  assert (select notes from reminders where title = '[TEST] Độc lập') = 'S2 ghi chú', 'assignee can edit';
end $$;
set local request.jwt.claim.sub = :'S1';
do $$ begin
  assert (select count(*) from notifications) = 0, 'S1 does not see S2 notifications';
end $$;
\echo ✓ 4. assignment notifies the assignee once; notifications are private per user

-- ===== 5. Due check: catches up on everything, never duplicates
set local request.jwt.claim.sub = :'S1';
select public.check_my_reminders(:'org_a') as c1 \gset
select public.check_my_reminders(:'org_a') as c2 \gset
select public.check_my_reminders(:'org_a') as c3 \gset
do $$ begin
  -- r_bk: reminder time passed, deadline ahead -> 1 'remind'; r_unit: deadline passed -> 1 'overdue' (no extra 'remind')
  assert (select count(*) from notifications) = 2, 'exactly 2 notifications, got ' || (select count(*) from notifications);
  assert (select count(*) from notifications where kind = 'remind') = 1, 'one remind';
  assert (select count(*) from notifications where kind = 'overdue') = 1, 'one overdue';
end $$;
select (:'c1'::jsonb->'new') as new1, (:'c2'::jsonb->'new') as new2, (:'c3'::jsonb->>'unread') as unread3, (:'c3'::jsonb->>'overdue') as overdue3 \gset
select pg_temp.ok(jsonb_array_length(:'new1'::jsonb) = 2, 'first check returns the 2 new ones');
select pg_temp.ok(jsonb_array_length(:'new2'::jsonb) = 0, 'second check returns nothing new');
select pg_temp.ok(:'unread3'::int = 2 and :'overdue3'::int = 1, 'counts');
-- Even a direct duplicate insert by a privileged writer is refused by the unique key
reset role;
do $$ declare ok boolean := false; begin
  begin insert into notifications (org_id, user_id, reminder_id, kind, trigger_at, title)
        select org_id, user_id, reminder_id, kind, trigger_at, title from notifications where kind = 'remind';
  exception when unique_violation then ok := true; end;
  assert ok, 'unique key blocks duplicates';
end $$;
set local role authenticated;
set local request.jwt.claim.sub = :'S1';
\echo ✓ 5. repeated checks create each notification once (remind / overdue); unique key enforced

-- ===== 6. Snooze: only the reminder time moves; history keeps old/new/who/when
select id as rb, version as rbv, due_at as rb_due, remind_at as rb_remind from reminders where title = '[TEST] Cut-off' \gset
select public.snooze_reminder(:'rb', :'rbv'::int, now() + interval '3 hour') is not null as snoozed \gset
do $$ declare ok boolean := false; begin
  begin perform public.snooze_reminder(r.id, r.version - 1, now() + interval '5 hour') from reminders r where title = '[TEST] Cut-off';
  exception when sqlstate 'PT409' then ok := true; end;
  assert ok, 'stale snooze rejected';
end $$;
select count(*) as snooze_logs from audit_logs where record_id = :'rb' and field = 'remind_at'
  and old_value::timestamptz = :'rb_remind'::timestamptz and new_value::timestamptz = now() + interval '3 hour'
  and changed_by = :'S1' \gset
select pg_temp.ok(:'snooze_logs'::int = 1, 'snooze history: old + new reminder time, who');
select (due_at = :'rb_due'::timestamptz) as due_same, snooze_count, (snoozed_at is not null) as has_snoozed_at
  from reminders where id = :'rb' \gset
select pg_temp.ok(:'due_same' and :'snooze_count' = 1 and :'has_snoozed_at', 'deadline unchanged, count 1');
do $$ begin
  assert (select count(*) from audit_logs where record_id = (select id from reminders where title = '[TEST] Cut-off')
          and field = 'due_at') = 0, 'no deadline history entry';
end $$;
-- Snooze cannot be faked through a plain update, and a past time is refused
update reminders set snooze_count = 99 where id = :'rb';
do $$ declare ok boolean := false; begin
  assert (select snooze_count from reminders where title = '[TEST] Cut-off') = 1, 'snooze_count protected';
  begin perform public.snooze_reminder(r.id, r.version, now() - interval '1 minute') from reminders r where title = '[TEST] Cut-off';
  exception when sqlstate '22023' then ok := true; end;
  assert ok, 'snooze into the past refused';
end $$;
-- Snoozed reminder notifies again exactly once when the new time comes (simulated by moving it back)
update reminders set remind_at = now() - interval '1 minute' where id = :'rb';
select public.check_my_reminders(:'org_a') is not null as x \gset
select public.check_my_reminders(:'org_a') is not null as x \gset
do $$ begin
  assert (select count(*) from notifications where kind = 'remind') = 2, 'one new remind after the new time';
end $$;
\echo ✓ 6. snooze changes only the reminder time, logs old/new/user/time, deadline untouched; re-notifies once

-- ===== 7. Complete / cancel / reopen: who and when from the server; no new notifications after
select id as ru, version as ruv from reminders where title = '[TEST] Trả rỗng xe 1' \gset
select public.set_reminder_status(:'ru', :'ruv'::int, 'done') is not null as x \gset
do $$ begin
  assert (select status = 'done' and completed_by = '00000000-0000-0000-0000-0000000000a2' and completed_at is not null
          from reminders where title = '[TEST] Trả rỗng xe 1'), 'completed by/at';
end $$;
-- forged completed_by is overwritten
update reminders set completed_by = '00000000-0000-0000-0000-0000000000a1', notes = 'n' where id = :'ru';
do $$ begin
  assert (select completed_by = '00000000-0000-0000-0000-0000000000a2' from reminders where title = '[TEST] Trả rỗng xe 1'), 'completed_by cannot be forged';
end $$;
select id as rc, version as rcv from reminders where title = '[TEST] Theo khách' \gset
-- (owner changed it earlier; S1 is creator so may act)
select public.set_reminder_status(:'rc', :'rcv'::int, 'cancelled', 'Khách huỷ đơn') is not null as x \gset
do $$ begin
  assert (select status = 'cancelled' and cancelled_by = '00000000-0000-0000-0000-0000000000a2' and cancel_reason = 'Khách huỷ đơn'
          from reminders where title = '[TEST] Theo khách'), 'cancelled with reason';
end $$;
update reminders set due_at = now() - interval '2 hour', remind_at = now() - interval '3 hour' where id = :'rc';
select public.check_my_reminders(:'org_a') as c4 \gset
do $$ begin
  assert (select count(*) from notifications where reminder_id = (select id from reminders where title = '[TEST] Theo khách')) = 0,
    'cancelled reminder does not notify';
  assert (select count(*) from reminders) = 4, 'nothing deleted';
end $$;
select version as rcv2 from reminders where id = :'rc' \gset
select public.set_reminder_status(:'rc', :'rcv2'::int, 'open') is not null as x \gset
do $$ begin
  assert (select status = 'open' and cancelled_at is null and cancel_reason is null from reminders where title = '[TEST] Theo khách'), 'reopened';
  assert (select count(*) from audit_logs where record_id = (select id from reminders where title = '[TEST] Theo khách')
          and field = 'status') = 2, 'status history kept (cancel + reopen)';
end $$;
\echo ✓ 7. complete / cancel (reason) / reopen record server-side who+when; cancelled/done never notify; nothing deleted

-- ===== 8. Notifications: only read_at may be changed, only by the owner
do $$ declare ok int := 0; begin
  update notifications set read_at = now();
  assert (select count(*) from notifications where read_at is null) = 0, 'mark read';
  begin update notifications set title = 'x'; exception when insufficient_privilege then ok := ok + 1; end;
  begin insert into notifications (org_id, user_id, reminder_id, kind, trigger_at, title)
        select org_id, user_id, reminder_id, 'remind', now() + interval '9 day', 'fake' from notifications limit 1;
  exception when insufficient_privilege then ok := ok + 1; end;
  begin delete from notifications; exception when insufficient_privilege then ok := ok + 1; end;
  assert ok = 3, 'only read_at is writable';
end $$;
set local request.jwt.claim.sub = :'S2';
do $$ begin
  update notifications set read_at = null;  -- touches only S2's own rows
  assert (select count(*) from notifications where read_at is null) = (select count(*) from notifications), 'S2 own rows only';
end $$;
reset role;
do $$ begin
  assert (select count(*) from notifications where user_id = '00000000-0000-0000-0000-0000000000a2' and read_at is null) = 0,
    'S1 rows untouched by S2';
end $$;
\echo ✓ 8. notifications: users can only mark their own as read

-- ===== 9. Anonymous visitors
set local role anon;
do $$ declare ok int := 0; begin
  begin perform count(*) from reminders; exception when insufficient_privilege then ok := ok + 1; end;
  begin perform count(*) from notifications; exception when insufficient_privilege then ok := ok + 1; end;
  begin perform public.check_my_reminders(current_setting('t.org_a')::uuid); exception when insufficient_privilege then ok := ok + 1; end;
  assert ok = 3, 'anon has no access';
end $$;
\echo ✓ 9. anonymous: no access

\echo ALL REMINDER DATABASE TESTS PASSED
rollback;
