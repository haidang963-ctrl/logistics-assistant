-- Brotex database test: container stages, dispatch trips, anchor days, RLS / trigger protection.
-- Run on a THROWAWAY database after supabase_stub.sql and all migrations (see run_db_tests.sh).
-- Everything runs in one transaction that is rolled back at the end.
\set ON_ERROR_STOP 1
begin;
-- runs a statement, returns 'OK' or the SQLSTATE it failed with (the failure is rolled back)
create function pg_temp.try(q text) returns text language plpgsql as $$
begin execute q; return 'OK'; exception when others then return sqlstate; end $$;
grant execute on function pg_temp.try(text) to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'brx-owner@a.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'brx-staff@a.test'),
  ('00000000-0000-0000-0000-0000000000c4', 'brx-viewer@a.test'),
  ('00000000-0000-0000-0000-0000000000d1', 'brx-owner@b.test');
select public.bootstrap_organization('[TEST] BRX Org A', 'brx-owner@a.test') as org_a \gset
select public.bootstrap_organization('[TEST] BRX Org B', 'brx-owner@b.test') as org_b \gset
insert into organization_members (org_id, user_id, role) values
  (:'org_a', '00000000-0000-0000-0000-0000000000c2', 'staff'),
  (:'org_a', '00000000-0000-0000-0000-0000000000c4', 'viewer');
\set OWNER '00000000-0000-0000-0000-0000000000c1'
\set STAFF '00000000-0000-0000-0000-0000000000c2'
\set VIEWER '00000000-0000-0000-0000-0000000000c4'
\set OWNER_B '00000000-0000-0000-0000-0000000000d1'

set local role authenticated;
set local request.jwt.claim.sub = :'OWNER';

-- ===== Data: Brotex booking (2 containers), same customer but Export, a normal Domestic booking
select (public.save_booking(:'org_a', '{"transport_type":"Domestic","customer_name":"[TEST] BROTEX KCN PHƯỚC ĐÔNG"}',
  '[{"container_no":"TESTBRX0001","seal_no":"SEAL1","vehicle_type":"40HC"},{"container_no":"TESTBRX0002"}]',
  '[{"kind":"customer","name":"[TEST] BROTEX KCN PHƯỚC ĐÔNG"},{"kind":"supplier","name":"[TEST] NVT 1"}]'))->>'id' as bk \gset
update customers set flow = 'brotex_cotton' where name = '[TEST] BROTEX KCN PHƯỚC ĐÔNG';
select (public.save_booking(:'org_a', '{"transport_type":"Export","customer_name":"[TEST] BROTEX KCN PHƯỚC ĐÔNG"}',
  '[{"container_no":"TESTEXP0001"}]'))->>'id' as bk_exp \gset
select (public.save_booking(:'org_a', '{"transport_type":"Domestic","customer_name":"[TEST] Khách thường"}',
  '[{"container_no":"TESTNOR0001"}]', '[{"kind":"customer","name":"[TEST] Khách thường"}]'))->>'id' as bk_norm \gset
select id as u1 from booking_units where booking_id = :'bk' and seq = 1 \gset
select id as u2 from booking_units where booking_id = :'bk' and seq = 2 \gset
select id as u_exp from booking_units where booking_id = :'bk_exp' \gset
select id as u_norm from booking_units where booking_id = :'bk_norm' \gset
select set_config('t.u1', :'u1', true), set_config('t.u_norm', :'u_norm', true), set_config('t.u_exp', :'u_exp', true);

do $$ begin
  assert public.is_brotex_booking((select booking_id from booking_units where id = current_setting('t.u1')::uuid)), 'brotex booking';
  assert not public.is_brotex_booking((select booking_id from booking_units where id = current_setting('t.u_exp')::uuid)), 'export is not brotex';
  assert not public.is_brotex_booking((select booking_id from booking_units where id = current_setting('t.u_norm')::uuid)), 'normal customer';
  assert (select count(*) from brotex_containers_v) = 2, 'view lists only the 2 Brotex containers';
  assert (select stage from brotex_containers_v where container_no = 'TESTBRX0001') = 'waiting_pack', 'new container: Chờ đóng hàng';
  assert (select anchor_days is null from brotex_containers_v where container_no = 'TESTBRX0001'), 'no packing: anchor empty';
end $$;

-- ===== 1. Anchor days in Vietnamese calendar days, whatever the session time zone
create temp table tz_res (tz text, v text);
grant all on tz_res to authenticated;
do $$
declare tz text; r text;
begin
  foreach tz in array array['UTC', 'America/New_York', 'Asia/Tokyo', 'Asia/Ho_Chi_Minh'] loop
    perform set_config('timezone', tz, true);
    select string_agg(coalesce(public.anchor_days(p::timestamptz, d::timestamptz)::text, 'null'), ',' order by n) into r
    from (values
      (1, '2026-12-17 10:00+07', '2026-12-18 10:00+07'),   -- 17 -> 18 = 0
      (2, '2026-12-17 10:00+07', '2026-12-19 10:00+07'),   -- 17 -> 19 = 1
      (3, '2026-12-17 10:00+07', '2026-12-20 10:00+07'),   -- 17 -> 20 = 2
      (4, '2026-12-17 08:00+07', '2026-12-17 20:00+07'),   -- same day = 0
      (5, '2026-12-17 23:30+07', '2026-12-18 00:30+07'),   -- 23:30 -> 00:30 next day = 0
      (6, '2026-12-17 06:00+07', '2026-12-19 08:00+07'),   -- VN 17 -> 19 = 1 (in UTC it would be 16 -> 19 = 2)
      (7, '2026-12-17 23:30+07', '2026-12-20 00:30+07'),   -- VN 17 -> 20 = 2
      (8, null, null)) x(n, p, d);
    insert into tz_res values (tz, r);
    -- not delivered yet: counted up to today in VN
    if public.anchor_days(now() - interval '3 day', null) <> 2 then raise exception 'provisional anchor wrong in %', tz; end if;
  end loop;
end $$;
do $$ begin
  assert (select count(distinct v) from tz_res) = 1, 'same result in every session time zone';
  assert (select v from tz_res limit 1) = '0,1,2,0,0,1,2,null', 'anchor values: ' || (select v from tz_res limit 1);
end $$;
\echo ✓ 1. anchor days: 17→18=0, 17→19=1, 17→20=2, same day 0, 23:30→00:30 = 0, VN days not UTC; same in UTC / New York / Tokyo; provisional = today

-- ===== 2. Stage and times consistent (function and direct API both checked by the database)
select version as v1 from booking_units where id = :'u1' \gset
do $$ declare u uuid := current_setting('t.u1')::uuid; v int := (select version from booking_units where id = u); begin
  assert pg_temp.try(format($q$select public.set_unit_stage(%L, %s, 'packed')$q$, u, v)) = '23514', 'packed needs packing time';
  assert pg_temp.try(format($q$select public.set_unit_stage(%L, %s, 'delivered', '2026-12-17 10:00+07')$q$, u, v)) = '23514', 'delivered needs delivery time';
  assert pg_temp.try(format($q$select public.set_unit_stage(%L, %s, 'delivered', '2026-12-17 10:00+07', '2026-12-16 10:00+07')$q$, u, v)) = '23514',
    'delivery before packing refused';
  assert pg_temp.try(format($q$select public.set_unit_stage(%L, %s, 'bogus', now())$q$, u, v)) = '22023', 'unknown stage';
  assert pg_temp.try(format($q$select public.set_unit_stage(%L, %s, 'packed', now())$q$, u, v + 7)) = 'PT409', 'stale version';
  -- direct table updates that skip the function are refused by constraints / trigger
  assert pg_temp.try(format($q$update booking_units set cont_stage = 'delivered', packed_at = now() where id = %L$q$, u)) = '23514', 'direct: delivered without time';
  assert pg_temp.try(format($q$update booking_units set cont_stage = 'packed' where id = %L$q$, u)) = '23514', 'direct: packed without time';
  assert pg_temp.try(format($q$update booking_units set cont_stage = 'waiting_pack', packed_at = now() where id = %L$q$, u)) = '23514', 'direct: waiting with packing time';
  assert pg_temp.try(format($q$update booking_units set packed_at = now() where id = %L$q$, u)) = '23514', 'direct: time without stage';
  assert pg_temp.try(format($q$update booking_units set cont_stage = 'delivered', packed_at = '2026-12-18 10:00+07', delivered_at = '2026-12-17 10:00+07' where id = %L$q$, u)) = '23514', 'direct: delivery before packing';
  -- only Brotex Domestic bookings may get a stage
  assert pg_temp.try(format($q$update booking_units set cont_stage = 'waiting_pack' where id = %L$q$, current_setting('t.u_norm'))) = '23514', 'normal customer cannot get a stage';
  assert pg_temp.try(format($q$update booking_units set cont_stage = 'waiting_pack' where id = %L$q$, current_setting('t.u_exp'))) = '23514', 'Brotex Export cannot get a stage';
end $$;
-- the 5 stages in order, with times
select public.set_unit_stage(:'u1', :v1, 'packed', '2026-12-17 10:00+07') is not null as ok \gset
select version as v from booking_units where id = :'u1' \gset
select public.set_unit_stage(:'u1', :v, 'waiting_co') is not null as ok \gset
select version as v from booking_units where id = :'u1' \gset
select public.set_unit_stage(:'u1', :v, 'waiting_delivery') is not null as ok \gset
select version as v from booking_units where id = :'u1' \gset
select public.set_unit_stage(:'u1', :v, 'delivered', null, '2026-12-20 09:00+07') is not null as ok \gset
do $$ begin
  assert (select stage = 'delivered' and anchor_days = 2 and not anchor_provisional from brotex_containers_v where container_no = 'TESTBRX0001'),
    'delivered 17 -> 20: anchor 2, final';
  assert (select count(*) from audit_logs where record_id = current_setting('t.u1')::uuid and field = 'cont_stage') = 4, 'each stage change in history';
end $$;
-- edit the delivery time later: anchor recalculated, change logged
select version as v from booking_units where id = :'u1' \gset
select public.set_unit_stage(:'u1', :v, 'delivered', null, '2026-12-18 09:00+07') is not null as ok \gset
do $$ begin
  assert (select anchor_days from brotex_containers_v where container_no = 'TESTBRX0001') = 0, 'edited delivery -> anchor 0';
  assert (select count(*) from audit_logs where record_id = current_setting('t.u1')::uuid and field = 'delivered_at') = 2, 'delivery time edits logged';
end $$;
-- back to "waiting for delivery": delivery time cleared, anchor provisional again
select version as v from booking_units where id = :'u1' \gset
select public.set_unit_stage(:'u1', :v, 'waiting_delivery') is not null as ok \gset
do $$ begin
  assert (select delivered_at is null and anchor_provisional from brotex_containers_v where container_no = 'TESTBRX0001'), 'reverted: provisional';
end $$;
\echo ✓ 2. stages + times: 5 stages in order; missing / reversed times refused by function AND direct update; only Brotex Domestic; edits logged, anchor recalculated

-- ===== 3. Dispatch trips
select (public.add_trip(:'u2', 'pack', '2026-12-17 08:00+07', '[TEST] NVT 1', 'Tài xế A', '0901', '51c-111.11'))->>'id' as t1 \gset
do $$ declare u uuid := (select id from booking_units where container_no = 'TESTBRX0002'); begin
  assert (select trip_no = 1 and state = 'active' and truck_plate = '51C-111.11' and supplier_id is not null from unit_trips where unit_id = u), 'trip 1';
  assert (select driver_name = 'Tài xế A' and truck_plate = '51C-111.11' from booking_units where id = u), 'driver copied onto container';
  assert pg_temp.try(format($q$select public.add_trip(%L, 'pack', now(), 'x', 'y', 'z', 'w')$q$, u)) = 'PT409', 'second active packing trip refused';
end $$;
select (public.add_trip(:'u2', 'deliver', '2026-12-19 08:00+07', '[TEST] NVT 1', 'Tài xế B', '0902', '51C-222.22'))->>'id' as t2 \gset
select version as t2v from unit_trips where id = :'t2' \gset
select to_jsonb(t) - 'updated_at' as t2_before from unit_trips t where id = :'t2' \gset
select (public.replace_trip(:'t2', :t2v, '[TEST] NVT 2', 'Tài xế C', '0903', '51C-333.33'))->>'id' as t3 \gset
select set_config('t.t2', :'t2', true), set_config('t.t3', :'t3', true), set_config('t.t2v', :'t2v', true),
       set_config('t.t2_before', :'t2_before', true);
do $$ declare t2 uuid := current_setting('t.t2')::uuid; t3 uuid := current_setting('t.t3')::uuid;
  b jsonb := current_setting('t.t2_before')::jsonb; a jsonb; begin
  assert (select state = 'replaced' and replaced_by = t3 from unit_trips where id = t2), 'old trip: Đã thay, linked';
  select to_jsonb(t) - 'updated_at' into a from unit_trips t where id = t2;
  assert (a - array['state','replaced_by','version','updated_by']) = (b - array['state','replaced_by','version','updated_by']), 'old trip content unchanged';
  assert (select trip_no = 3 and state = 'active' and purpose = 'deliver' and trip_at = '2026-12-19 08:00+07' from unit_trips where id = t3), 'new trip 3 active';
  assert (select driver_name = 'Tài xế C' from booking_units where container_no = 'TESTBRX0002'), 'new driver on container';
  assert (select trip_count from brotex_containers_v where container_no = 'TESTBRX0002') = 2, '2 active trips';
  -- stale or already replaced
  assert pg_temp.try(format($q$select public.replace_trip(%L, %s, 'x', 'y', 'z', 'w')$q$, t2, current_setting('t.t2v'))) = 'PT409', 'replace a replaced trip';
  assert pg_temp.try(format($q$select public.replace_trip(%L, 99, 'x', 'y', 'z', 'w')$q$, t3)) = 'PT409', 'replace with stale version';
end $$;
-- forced failure in the middle of replace_trip: nothing changes
reset role;
create function public.zz_fail_replace() returns trigger language plpgsql as $$
begin if new.state = 'replaced' then raise exception 'forced failure'; end if; return new; end $$;
create trigger zz_fail before update on unit_trips for each row execute function public.zz_fail_replace();
set local role authenticated;
select count(*) as n_before from unit_trips \gset
select version as t3v from unit_trips where id = :'t3' \gset
do $$ begin
  assert pg_temp.try(format($q$select public.replace_trip(%L, %s, 'x', 'y', 'z', 'w')$q$,
    current_setting('t.t3'), (select version from unit_trips where id = current_setting('t.t3')::uuid))) = 'P0001', 'forced failure raised';
end $$;
do $$ begin
  assert (select state = 'active' from unit_trips where id = current_setting('t.t3')::uuid), 'old trip still active after failure';
  assert (select driver_name = 'Tài xế C' from booking_units where container_no = 'TESTBRX0002'), 'container unchanged after failure';
end $$;
select count(*) = :n_before as same from unit_trips \gset
\if :same
\else
  \echo 'ASSERT FAILED: a trip was left behind by the failed replace'
  select 1/0;
\endif
reset role;
drop trigger zz_fail on unit_trips;
drop function public.zz_fail_replace();
set local role authenticated;
-- cancel: container falls back to the newest remaining active trip
select (public.cancel_trip(:'t3', :t3v, 'Xe hỏng'))->>'state' as st \gset
do $$ begin
  assert (select state = 'cancelled' and notes like '%Lý do huỷ: Xe hỏng%' from unit_trips where id = current_setting('t.t3')::uuid), 'cancelled with reason';
  assert (select driver_name = 'Tài xế A' from booking_units where container_no = 'TESTBRX0002'), 'driver of remaining active trip';
end $$;
\echo ✓ 3. trips: numbered per container, one active per purpose, replace = old "Đã thay" unchanged + new active + driver copied; stale / replaced refused; failure midway changes nothing; cancel keeps history

-- ===== 4. Direct API / database: history protected (staff, viewer, other org, anon)
set local request.jwt.claim.sub = :'STAFF';
do $$ declare t1 uuid := (select id from unit_trips where trip_no = 1 and unit_id = (select id from booking_units where container_no = 'TESTBRX0002'));
  t2 uuid := current_setting('t.t2')::uuid; t3 uuid := current_setting('t.t3')::uuid; begin
  assert pg_temp.try(format('delete from unit_trips where id = %L', t1)) = '42501', 'staff: delete refused';
  assert pg_temp.try(format($q$update unit_trips set driver_name = 'Khác' where id = %L$q$, t1)) = '23514', 'staff: change driver directly refused';
  assert pg_temp.try(format($q$update unit_trips set supplier_name = 'Khác' where id = %L$q$, t1)) = '23514', 'staff: change supplier refused';
  assert pg_temp.try(format($q$update unit_trips set purpose = 'deliver' where id = %L$q$, t1)) = '23514', 'staff: change purpose refused';
  assert pg_temp.try(format($q$update unit_trips set trip_no = 9 where id = %L$q$, t1)) = '23514', 'staff: change number refused';
  assert pg_temp.try(format($q$update unit_trips set notes = 'x' where id = %L$q$, t2)) = '23514', 'staff: edit replaced row refused';
  assert pg_temp.try(format($q$update unit_trips set notes = 'x' where id = %L$q$, t3)) = '23514', 'staff: edit cancelled row refused';
  assert pg_temp.try(format($q$update unit_trips set state = 'active' where id = %L$q$, t3)) = '23514', 'staff: reopen cancelled refused';
  assert pg_temp.try(format($q$update unit_trips set state = 'replaced', replaced_by = %L where id = %L$q$, t2, t1)) = '23514', 'staff: fake replacement refused';
  assert pg_temp.try(format($q$insert into unit_trips (org_id, unit_id, booking_id, trip_no, purpose, trip_at, state, replaced_by)
    select org_id, id, booking_id, 0, 'pack', now(), 'replaced', %L from booking_units where container_no = 'TESTBRX0001'$q$, t1)) = '23514', 'staff: insert history row refused';
  assert pg_temp.try(format($q$insert into unit_trips (org_id, unit_id, booking_id, trip_no, purpose, trip_at)
    select org_id, id, booking_id, 0, 'pack', now() from booking_units where id = %L$q$, current_setting('t.u_norm'))) = '23514', 'staff: trip on normal customer refused';
  -- allowed on an active row: notes and trip time
  assert pg_temp.try(format($q$update unit_trips set notes = 'Gọi trước 30 phút', trip_at = trip_at + interval '1 hour' where id = %L$q$, t1)) = 'OK', 'staff: notes / time allowed';
end $$;
set local request.jwt.claim.sub = :'VIEWER';
do $$ declare t1 uuid := (select id from unit_trips where trip_no = 1 and unit_id = (select id from booking_units where container_no = 'TESTBRX0002'));
  n int; begin
  assert (select count(*) from unit_trips) = 3 and (select count(*) from brotex_containers_v) = 2, 'viewer reads trips + view';
  assert pg_temp.try(format($q$select public.add_trip(%L, 'deliver', now(), 'x', 'y', 'z', 'w')$q$, current_setting('t.u1'))) = '42501', 'viewer: add_trip refused';
  assert pg_temp.try(format($q$select public.set_unit_stage(%L, 1, 'waiting_pack')$q$, current_setting('t.u1'))) = '42501', 'viewer: stage refused';
  assert pg_temp.try(format($q$select public.cancel_trip(%L, 1)$q$, t1)) = '42501', 'viewer: cancel refused';
  update unit_trips set notes = 'viewer' where id = t1; get diagnostics n = row_count;
  assert n = 0, 'viewer: direct update touches nothing';
  assert pg_temp.try(format($q$insert into unit_trips (org_id, unit_id, booking_id, trip_no, purpose, trip_at)
    select org_id, id, booking_id, 0, 'deliver', now() from booking_units where id = %L$q$, current_setting('t.u1'))) <> 'OK', 'viewer: insert refused';
end $$;
set local request.jwt.claim.sub = :'OWNER_B';
do $$ declare n int; begin
  assert (select count(*) from unit_trips) = 0 and (select count(*) from brotex_containers_v) = 0, 'other org sees nothing';
  assert pg_temp.try(format($q$select public.add_trip(%L, 'deliver', now(), 'x', 'y', 'z', 'w')$q$, current_setting('t.u1'))) = '42501', 'other org: add_trip refused';
  assert pg_temp.try(format($q$select public.replace_trip(%L, 1, 'x', 'y', 'z', 'w')$q$, current_setting('t.t2'))) = '42501', 'other org: replace refused';
  assert pg_temp.try(format($q$select public.set_unit_stage(%L, 1, 'waiting_pack')$q$, current_setting('t.u1'))) = '42501', 'other org: stage refused';
  update unit_trips set notes = 'B' where true; get diagnostics n = row_count;
  assert n = 0, 'other org: update touches nothing';
end $$;
-- even the database owner cannot delete history
reset role;
do $$ begin
  assert pg_temp.try('delete from unit_trips') = '42501', 'owner role: delete refused by trigger';
end $$;
set local role anon;
do $$ begin
  assert pg_temp.try('select 1 from unit_trips') = '42501', 'anon: trips';
  assert pg_temp.try('select 1 from brotex_containers_v') = '42501', 'anon: view';
  assert pg_temp.try('select public.anchor_days(now(), now())') = '42501', 'anon: anchor_days';
  assert pg_temp.try(format($q$select public.add_trip(%L, 'pack', now(), 'x', 'y', 'z', 'w')$q$, current_setting('t.u1'))) = '42501', 'anon: add_trip';
end $$;
set local role authenticated;
\echo ✓ 4. API/database: no deletes (even owner role), no direct driver/supplier/purpose/number change, history rows frozen, no fake replacement; viewer read-only; other org sees nothing; anon nothing

-- ===== 5. Container with trips cannot be removed from its booking; normal bookings unchanged
set local request.jwt.claim.sub = :'OWNER';
select to_jsonb(b) as bk_json from bookings b where id = :'bk' \gset
select jsonb_agg(to_jsonb(u) order by seq) filter (where container_no = 'TESTBRX0001') as keep_u1 from booking_units u where booking_id = :'bk' \gset
select set_config('t.org_a', :'org_a', true), set_config('t.bk_json', :'bk_json', true), set_config('t.keep_u1', :'keep_u1', true);
do $$ begin
  assert pg_temp.try(format('select public.save_booking(%L, %L, %L)', current_setting('t.org_a'),
    current_setting('t.bk_json'), current_setting('t.keep_u1'))) = '23503', 'removing a container with trips refused';
  assert (select count(*) from booking_units where container_no = 'TESTBRX0002') = 1, 'container kept';
  assert (select cont_stage is null and packed_at is null and delivered_at is null from booking_units where container_no = 'TESTNOR0001'),
    'normal customer: new columns empty';
end $$;
\echo ✓ 5. container with dispatch history cannot be removed from its booking; normal customers keep empty Brotex fields

rollback;
\echo ALL BROTEX DATABASE TESTS PASSED
