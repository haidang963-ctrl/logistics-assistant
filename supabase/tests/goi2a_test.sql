-- Gói 2A database test (migration 0007): booking dates → automatic reminders, save_booking_v2, "1 ngày + 2 giờ".
-- Run on a THROWAWAY database after supabase_stub.sql and all migrations (see run_db_tests.sh). Rolled back at the end.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000c2a1', 'owner@ga.test'),
  ('00000000-0000-0000-0000-00000000c2a2', 'staff1@ga.test'),
  ('00000000-0000-0000-0000-00000000c2a3', 'staff2@ga.test'),
  ('00000000-0000-0000-0000-00000000c2a4', 'viewer@ga.test'),
  ('00000000-0000-0000-0000-00000000c2b1', 'owner@gb.test');
select public.bootstrap_organization('[TEST] Org A', 'owner@ga.test') as org_a \gset
select public.bootstrap_organization('[TEST] Org B', 'owner@gb.test') as org_b \gset
insert into organization_members (org_id, user_id, role) values
  (:'org_a', '00000000-0000-0000-0000-00000000c2a2', 'staff'),
  (:'org_a', '00000000-0000-0000-0000-00000000c2a3', 'staff'),
  (:'org_a', '00000000-0000-0000-0000-00000000c2a4', 'viewer');
select set_config('t.org_a', :'org_a', true), set_config('t.org_b', :'org_b', true);
\set OWNER '00000000-0000-0000-0000-00000000c2a1'
\set S1 '00000000-0000-0000-0000-00000000c2a2'
\set S2 '00000000-0000-0000-0000-00000000c2a3'
\set VIEWER '00000000-0000-0000-0000-00000000c2a4'
\set OWNER_B '00000000-0000-0000-0000-00000000c2b1'
set local role authenticated;

-- ===== 1. New booking with 3 dates → 3 reminders (Deadline = date, nhắc 1 ngày trước), one transaction
set local request.jwt.claim.sub = :'S1';
select public.save_booking_v2(:'org_a', jsonb_build_object('transport_type', 'Export', 'customer_name', '[TEST] Khách A',
  'cutoff_at', (now() + interval '3 day')::text, 'empty_return_at', (now() + interval '5 day')::text,
  'order_expiry_at', (now() + interval '7 day')::text), '[{"container_no":"TEST0000001"}]',
  '[{"kind":"customer","name":"[TEST] Khách A"}]') as b1 \gset
select :'b1'::jsonb->>'id' as bk \gset
select set_config('t.bk', :'bk', true);
do $$ declare bk uuid := current_setting('t.bk')::uuid; begin
  assert (select cutoff_at = now() + interval '3 day' and empty_return_at is not null and order_expiry_at is not null
          from bookings where id = bk), 'dates saved';
  assert (select count(*) from reminders where booking_id = bk and status = 'open') = 3, '3 reminders';
  assert (select kind = 'cutoff' and due_at = now() + interval '3 day' and remind_at = due_at - interval '1 day'
            and remind_before_min = 1440 and assigned_to = '00000000-0000-0000-0000-00000000c2a2'
            and customer_id is not null and title ~ '^Giao hàng trước cut-off · (BK-|HD)'
          from reminders where booking_id = bk and source = 'booking_cutoff'), 'cutoff reminder fields';
  assert (select kind from reminders where booking_id = bk and source = 'booking_empty_return') = 'empty_return', 'empty return kind';
  assert (select kind from reminders where booking_id = bk and source = 'booking_order_expiry') = 'free_time', 'order expiry kind';
end $$;
\echo ✓ 1. booking with cut-off / hạn trả rỗng / hết hạn lệnh: 3 reminders, Deadline = date, nhắc trước 1 ngày, gắn booking + khách

-- ===== 2. Change a date → same reminder moves (even if assigned to someone else); clear → cancelled; unchanged → nothing
update reminders set assigned_to = :'S2' where booking_id = :'bk' and source = 'booking_cutoff';
set local request.jwt.claim.sub = :'S1';
select public.save_booking_v2(:'org_a', (select to_jsonb(b) || jsonb_build_object('cutoff_at', (now() + interval '4 day')::text,
  'empty_return_at', (now() + interval '5 day')::text, 'order_expiry_at', null) from bookings b where id = :'bk'),
  (select jsonb_agg(to_jsonb(u)) from booking_units u where booking_id = :'bk')) is not null as ok \gset
do $$ declare bk uuid := current_setting('t.bk')::uuid; begin
  assert (select count(*) from reminders where booking_id = bk and source = 'booking_cutoff') = 1, 'cutoff moved, not duplicated';
  assert (select due_at = now() + interval '4 day' and remind_at = now() + interval '3 day' and assigned_to = '00000000-0000-0000-0000-00000000c2a3'
          from reminders where booking_id = bk and source = 'booking_cutoff'), 'cutoff moved, assignee kept';
  assert (select status = 'cancelled' and cancel_reason = 'Đã xoá mốc ngày trong booking'
          from reminders where booking_id = bk and source = 'booking_order_expiry'), 'cleared date cancels';
  assert (select count(*) from audit_logs where table_name = 'reminders' and field = 'due_at' and booking_id = bk) = 1,
    'unchanged empty-return date wrote nothing';
end $$;
\echo ✓ 2. đổi ngày: nhắc việc cũ dời theo (không tạo trùng, giữ người phụ trách); xoá ngày: nhắc việc huỷ có lý do; ngày không đổi: không ghi gì

-- ===== 3. Completed reminder is never touched; a new date then makes a new reminder
update reminders set status = 'done' where booking_id = :'bk' and source = 'booking_cutoff';
update bookings set cutoff_at = now() + interval '6 day' where id = :'bk';
do $$ declare bk uuid := current_setting('t.bk')::uuid; begin
  assert (select count(*) from reminders where booking_id = bk and source = 'booking_cutoff' and status = 'done'
          and due_at = now() + interval '4 day') = 1, 'done reminder untouched';
  assert (select count(*) from reminders where booking_id = bk and source = 'booking_cutoff' and status = 'open'
          and due_at = now() + interval '6 day') = 1, 'new open reminder';
end $$;
\echo ✓ 3. nhắc việc đã hoàn thành giữ nguyên; đặt ngày mới thì tạo nhắc việc mới

-- ===== 4. save_booking_v2 is one transaction: a stale version changes nothing (dates included)
do $$ declare bk uuid := current_setting('t.bk')::uuid; v int; c timestamptz; begin
  select version, cutoff_at into v, c from bookings where id = bk;
  begin
    perform public.save_booking_v2(current_setting('t.org_a')::uuid, (select to_jsonb(b) || jsonb_build_object('version', v - 1,
      'cutoff_at', (now() + interval '9 day')::text) from bookings b where id = bk));
    raise exception 'stale save accepted';
  exception when sqlstate 'PT409' then null;
  end;
  assert (select cutoff_at = c and version = v from bookings where id = bk), 'stale save changed the booking';
end $$;
\echo ✓ 4. save_booking_v2: lưu bản cũ bị từ chối, không đổi booking hay ngày

-- ===== 5. "1 ngày + 2 giờ": second notification 2 hours before the deadline, once
set local request.jwt.claim.sub = :'S1';
insert into reminders (org_id, kind, title, due_at, remind_at, remind_before_min) values
  (:'org_a', 'book_truck', '[TEST] Đặt xe 2 giờ', now() + interval '90 minutes', now() - interval '22 hours', 1440);
select public.check_my_reminders(:'org_a') is not null as ok \gset
select public.check_my_reminders(:'org_a') is not null as ok \gset
do $$ begin
  assert (select count(*) from notifications n join reminders r on r.id = n.reminder_id
          where r.title = '[TEST] Đặt xe 2 giờ' and n.kind = 'remind') = 2, '1-day + 2-hour notifications';
  assert (select count(*) from notifications n join reminders r on r.id = n.reminder_id
          where r.title = '[TEST] Đặt xe 2 giờ' and n.title like 'Nhắc việc (còn 2 giờ):%'
            and n.trigger_at = r.due_at - interval '2 hours') = 1, '2-hour notification once';
  -- a reminder with a hand-picked time (not the fixed scheme) gets no extra notification
  assert (select count(*) from notifications n join reminders r on r.id = n.reminder_id
          where r.source = 'booking_cutoff' and n.title like '%còn 2 giờ%') = 0, 'no 2h for far deadlines';
end $$;
\echo ✓ 5. nhắc trước cố định: 1 ngày trước + 2 giờ trước, mỗi lần đúng 1 thông báo (gọi kiểm tra 2 lần)

-- ===== 6. Permissions: viewer cannot set dates; other organization sees nothing; no direct call of the trigger function
set local request.jwt.claim.sub = :'VIEWER';
do $$ declare n int; begin
  update bookings set cutoff_at = now() where id = current_setting('t.bk')::uuid;
  get diagnostics n = row_count;
  assert n = 0, 'viewer changed dates';
end $$;
set local request.jwt.claim.sub = :'OWNER_B';
do $$ begin
  assert (select count(*) from reminders where booking_id = current_setting('t.bk')::uuid) = 0, 'org B sees org A reminders';
  begin
    perform public.save_booking_v2(current_setting('t.org_a')::uuid, '{"transport_type":"Export","customer_name":"x"}');
    raise exception 'org B saved into org A';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$ begin
  assert not has_function_privilege('authenticated', 'public.bookings_auto_reminders()', 'execute'), 'trigger fn executable';
  assert not has_function_privilege('anon', 'public.save_booking_v2(uuid,jsonb,jsonb,jsonb)', 'execute'), 'anon save_booking_v2';
end $$;
\echo ✓ 6. quyền: chỉ xem không đổi được ngày; tổ chức khác không thấy, không ghi được; anon không gọi được

rollback;
\echo ALL GOI 2A DATABASE TESTS PASSED
