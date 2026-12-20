-- Phase 4 database test (migration 0014): khôi phục từ file sao lưu. Throwaway database only; rolled back.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f4a01', 'owner@p4a.test'),
  ('00000000-0000-0000-0000-0000000f4a02', 'staff@p4a.test'),
  ('00000000-0000-0000-0000-0000000f4b01', 'owner@p4b.test');
select public.bootstrap_organization('[TEST] Org P4A', 'owner@p4a.test') as org_a \gset
select public.bootstrap_organization('[TEST] Org P4B', 'owner@p4b.test') as org_b \gset
insert into organization_members (org_id, user_id, role) values (:'org_a', '00000000-0000-0000-0000-0000000f4a02', 'staff');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f4a01';

-- Data of org A: customer, booking with cut-off (automatic reminder), 2 units, reminder for the staff member, quote + lines
insert into customers (org_id, name) values (:'org_a', '[TEST] KH P4') returning id as c1 \gset
select (public.save_booking_v2(:'org_a', jsonb_build_object('transport_type', 'Export', 'customer_name', '[TEST] KH P4',
  'customer_id', :'c1', 'cutoff_at', '2026-12-25T03:00:00Z'), '[{"vehicle_type":"40HC"},{"vehicle_type":"40HC"}]'))->>'id' as b1 \gset
insert into reminders (org_id, kind, title, due_at, remind_at, assigned_to, booking_id)
values (:'org_a', 'book_truck', '[TEST] Đặt xe P4', '2026-12-24T03:00:00Z', '2026-12-23T03:00:00Z', '00000000-0000-0000-0000-0000000f4a02', :'b1')
returning id as r1 \gset
select (public.save_customer_quote(:'org_a', null, null, jsonb_build_object('customer_name', '[TEST] KH P4', 'customer_id', :'c1'),
  '[{"route_from":"Cát Lái","route_to":"Bình Dương","vehicle_type":"40HC","price":3000000},{"route_from":"Cát Lái","route_to":"Đồng Nai","vehicle_type":"20DC","price":2500000}]')).id as q1 \gset

-- The "backup file": what the app reads from the Excel file (rows of each sheet + Excel row number)
select jsonb_build_object('file_name', 'sao-luu-test.xlsx',
  'customers', (select jsonb_agg(to_jsonb(x) || '{"_row": 3}') from customers x where org_id = :'org_a'),
  'bookings', (select jsonb_agg(to_jsonb(x) || '{"_row": 3}') from bookings x where org_id = :'org_a'),
  'booking_units', (select jsonb_agg(to_jsonb(x) || '{"_row": 3}') from booking_units x where org_id = :'org_a'),
  'reminders', (select jsonb_agg(to_jsonb(x) || '{"_row": 3}') from reminders x where org_id = :'org_a'),
  'customer_quotes', (select jsonb_agg(to_jsonb(x) || '{"_row": 3}') from customer_quotes x where org_id = :'org_a'),
  'customer_quote_lines', (select jsonb_agg(to_jsonb(x) || '{"_row": 3}') from customer_quote_lines x where org_id = :'org_a')
) as backup \gset
select count(*) as notif0 from notifications \gset
do $$ begin
  assert (select count(*) = 1 from reminders where source = 'booking_cutoff' and status = 'open'), 'auto reminder exists';
end $$;

-- Only the owner
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f4a02';
select set_config('t.org', :'org_a', true);
do $$ begin
  begin perform public.restore_backup(current_setting('t.org')::uuid, 'merge', '{}', true); raise exception 'staff restored';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f4a01';
\echo ✓ 1. chỉ chủ tổ chức được khôi phục (nhân viên bị chặn)

-- Preview changes nothing
select sum(version) as v0 from (select version from customers union all select version from bookings union all select version from reminders) s \gset
select public.restore_backup(:'org_a', 'full', :'backup', true) as prev \gset
select set_config('t.prev', :'prev', true);
do $$ declare p jsonb := current_setting('t.prev')::jsonb; begin
  assert (p->>'dry_run')::boolean, 'dry run flag';
  assert jsonb_array_length(p->'errors') = 0, 'no errors: ' || (p->'errors')::text;
  assert (select sum((e->>'insert')::int + (e->>'update')::int + (e->>'off')::int) from jsonb_array_elements(p->'tables') e) = 0, 'nothing to change';
end $$;
select sum(version) as v1 from (select version from customers union all select version from bookings union all select version from reminders) s \gset
select set_config('t.v', :'v0' || '=' || :'v1', true);
do $$ begin assert split_part(current_setting('t.v'), '=', 1) = split_part(current_setting('t.v'), '=', 2), 'preview changed data'; end $$;
\echo ✓ 2. xem trước: không lỗi, không đổi dữ liệu

-- Changes after the backup: customer renamed (newer than the file), reminder deleted, new booking, quote line deleted
update customers set name = '[TEST] KH P4 đổi tên', updated_at = now() + interval '5 minutes' where id = :'c1';
reset role; delete from reminders where id = :'r1'; set local role authenticated; -- (reminders cannot be deleted from the app)
select (public.save_booking(:'org_a', '{"transport_type":"Domestic","customer_name":"[TEST] KH P4"}', '[]'))->>'id' as b2 \gset
reset role; -- quotes are changed only through save_customer_quote() in the app
delete from customer_quote_lines where quote_id = :'q1' and seq = 2;
alter table customer_quotes disable trigger customer_quotes_touch;
update customer_quotes set terms = 'đổi', updated_at = now() - interval '1 day' where id = :'q1';
alter table customer_quotes enable trigger customer_quotes_touch;
set local role authenticated;

-- Gộp: missing reminder back, customer kept (database newer), new booking untouched, no "được giao" notification
select public.restore_backup(:'org_a', 'merge', :'backup', false) as res \gset
select set_config('t.n0', :'notif0', true);
do $$ begin
  assert (select count(*) = 1 from reminders where title = '[TEST] Đặt xe P4' and assigned_to = '00000000-0000-0000-0000-0000000f4a02'), 'reminder back';
  assert (select name = '[TEST] KH P4 đổi tên' from customers where name like '[TEST] KH P4%'), 'newer customer kept';
  assert (select count(*) = 2 from bookings where status <> 'Cancelled'), 'new booking untouched by merge';
  assert (select count(*) = current_setting('t.n0')::int from notifications), 'no notification from restore';
  assert (select count(*) = 1 from reminders where source = 'booking_cutoff' and status = 'open'), 'one auto reminder';
  assert (select count(*) = 2 from customer_quote_lines), 'older quote in database: file version + its 2 lines back';
  assert (select terms is null from customer_quotes), 'quote terms from file';
  assert (select count(*) = 1 from export_history where scope = 'restore_merge' and status = 'success'), 'history';
end $$;
\echo ✓ 3. gộp: thêm lại dòng thiếu, giữ dòng mới hơn, không đụng booking mới, không tạo thông báo / nhắc việc tự động trùng, ghi lịch sử

-- Toàn bộ: like the file; the new booking is cancelled, not deleted
select public.restore_backup(:'org_a', 'full', :'backup', false) as res \gset
select set_config('t.b2', :'b2', true);
do $$ begin
  assert (select name = '[TEST] KH P4' from customers), 'customer back to file value';
  assert (select status = 'Cancelled' from bookings where id = current_setting('t.b2')::uuid), 'booking not in file cancelled';
  assert (select count(*) = 2 from bookings), 'nothing deleted';
  assert (select count(*) = 1 from reminders where source = 'booking_cutoff' and status = 'open'), 'still one auto reminder';
end $$;
\echo ✓ 4. toàn bộ: dữ liệu như file; booking không có trong file chuyển "Đã huỷ", không xoá cứng

-- One bad row: the real run changes nothing; the preview lists the row
update customers set name = '[TEST] KH P4 lần 2', updated_at = now() + interval '1 hour';
select (:'backup'::jsonb) || jsonb_build_object('booking_units', (:'backup'::jsonb)->'booking_units' ||
  jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'booking_id', gen_random_uuid(), 'seq', 9, '_row', 7))) as bad \gset
select set_config('t.bad', :'bad', true);
do $$ declare p jsonb; begin
  begin perform public.restore_backup(current_setting('t.org')::uuid, 'full', current_setting('t.bad')::jsonb, false); raise exception 'bad row restored';
  exception when raise_exception then
    if sqlerrm not like 'Xe - Container, dòng 7:%' then raise; end if;
  end;
  assert (select name = '[TEST] KH P4 lần 2' from customers), 'failed restore changed data';
  p := public.restore_backup(current_setting('t.org')::uuid, 'full', current_setting('t.bad')::jsonb, true);
  assert jsonb_array_length(p->'errors') = 1 and p->'errors'->0->>'row' = '7', 'preview lists the bad row: ' || (p->'errors')::text;
  assert (select bool_and(tgenabled = 'O') from pg_trigger where tgname in ('bookings_auto_reminders', 'reminders_before_write', 'reminders_notify_assignee')),
    'triggers back on';
end $$;
\echo ✓ 5. một dòng lỗi: không đổi gì (một giao dịch); xem trước báo đúng sheet + dòng; trigger bật lại

-- Another organization cannot take over these rows
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f4b01';
select set_config('t.orgb', :'org_b', true);
do $$ declare p jsonb; begin
  begin perform public.restore_backup(current_setting('t.orgb')::uuid, 'merge', current_setting('t.bad')::jsonb, false); raise exception 'other org took rows';
  exception when raise_exception then
    if sqlerrm not like '%thuộc tổ chức khác%' then raise; end if;
  end;
  assert (select count(*) = 0 from customers), 'org B sees nothing';
end $$;
reset role;
do $$ begin
  assert not has_function_privilege('anon', 'public.restore_backup(uuid,text,jsonb,boolean)', 'EXECUTE'), 'anon';
  assert not has_function_privilege('authenticated', 'public.restore_backup_run(uuid,text,jsonb,boolean)', 'EXECUTE'), 'inner fn';
  assert not has_function_privilege('authenticated', 'public.restore_upsert_row(text,uuid,jsonb,text)', 'EXECUTE'), 'row fn';
end $$;
\echo ✓ 6. tổ chức khác không chiếm được dữ liệu; anon và hàm bên trong bị chặn

rollback;
\echo ALL PHASE 4 DATABASE TESTS PASSED
