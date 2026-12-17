-- Integration test for the Phase 0/1 schema. Run on a throwaway database:
--   psql -v ON_ERROR_STOP=1 -f supabase_stub.sql -f ../migrations/*.sql -f rls_and_booking_test.sql
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@a.test'),
  ('00000000-0000-0000-0000-00000000000b', 'owner@b.test'),
  ('00000000-0000-0000-0000-00000000000c', 'viewer@a.test');
select public.bootstrap_organization('Org A', 'owner@a.test') as org_a \gset
select public.bootstrap_organization('Org B', 'owner@b.test') as org_b \gset
insert into organization_members (org_id, user_id, role) values (:'org_a', '00000000-0000-0000-0000-00000000000c', 'viewer');
grant all on all tables in schema public to authenticated;  -- mimic Supabase default grants
revoke all on public.audit_logs, public.booking_counters from authenticated;
grant select on public.audit_logs to authenticated;

-- ===== Owner A creates a booking with 2 units and a new customer saved to master data
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.save_booking(:'org_a',
  '{"transport_type":"Export","customer_name":"Công ty X","pickup_location":"Cát Lái","delivery_location":"KCN VSIP","transport_at":"2026-12-18T08:00:00+07:00","vehicle_type":"40HC","status":"New"}',
  '[{"vehicle_type":"40HC","driver_name":"An","truck_plate":"51c-12345"},{"vehicle_type":"40HC","driver_name":"Bình"}]',
  '[{"kind":"customer","name":"Công ty X"},{"kind":"location","name":"Cát Lái"}]') as b1 \gset
select (:'b1'::jsonb)->>'id' as b1_id, (:'b1'::jsonb)->>'booking_code' as b1_code, (:'b1'::jsonb)->>'version' as b1_ver \gset
\echo booking code: :b1_code
do $$ begin
  assert (select booking_code ~ '^BK-\d{4}-0001$' from bookings), 'booking code format';
  assert (select count(*) from booking_units) = 2, 'two units';
  assert (select customer_id is not null and pickup_location_id is not null and delivery_location_id is null from bookings), 'master links';
  assert (select count(*) from customers) = 1, 'customer saved';
  assert (select truck_plate from booking_units where seq = 1) = '51C-12345', 'plate uppercased';
  assert (select unit_count from bookings) = 2, 'unit_count defaults to number of units';
end $$;

-- Second booking gets the next number
select public.save_booking(:'org_a', '{"transport_type":"Domestic","customer_name":"Y"}') is not null as ok;
do $$ begin assert (select count(*) from bookings where booking_code like '%-0002') = 1, 'sequence'; end $$;

-- ===== Edit: change supplier and status, remove one unit, edit the other
select id as u1, version as u1v from booking_units where booking_id = :'b1_id' and seq = 1 \gset
select public.save_booking(:'org_a',
  jsonb_build_object('id', :'b1_id', 'version', :b1_ver, 'booking_date', '2026-12-17', 'transport_type', 'Export',
    'customer_name', 'Công ty X', 'supplier_name', 'NCC Một', 'status', 'Confirmed', 'unit_count', 1),
  jsonb_build_array(jsonb_build_object('id', :'u1', 'version', :u1v, 'vehicle_type', '40HC', 'driver_name', 'An Nguyễn',
    'truck_plate', '51C-12345', 'status', 'Dispatched'))) is not null as ok;
do $$ begin
  assert (select status from bookings where booking_code like '%-0001') = 'Confirmed', 'status updated';
  assert (select version from bookings where booking_code like '%-0001') >= 2, 'version bumped';
  assert (select count(*) from booking_units) = 1, 'unit removed';
  assert (select count(*) from audit_logs where table_name = 'bookings' and field = 'status'
          and old_value = 'New' and new_value = 'Confirmed') = 1, 'status history';
  assert (select count(*) from audit_logs where table_name = 'booking_units' and action = 'DELETE') = 1, 'unit delete history';
  assert (select count(*) from audit_logs where table_name = 'booking_units' and field = 'driver_name'
          and new_value = 'An Nguyễn') = 1, 'unit field history';
  assert (select supplier_id is null from bookings where booking_code like '%-0001'), 'supplier not saved to master unless asked';
end $$;

-- ===== Stale version is rejected and nothing changes
do $$ declare ok boolean := false; begin
  begin
    perform public.save_booking((select org_id from bookings limit 1),
      jsonb_build_object('id', (select id from bookings where booking_code like '%-0001'), 'version', 1,
        'transport_type', 'Import', 'customer_name', 'Z', 'status', 'New', 'booking_date', '2026-12-17'));
  exception when sqlstate 'PT409' then ok := true; end;
  assert ok, 'stale save must fail';
  assert (select customer_name from bookings where booking_code like '%-0001') = 'Công ty X', 'no overwrite';
end $$;

-- ===== Audit log cannot be changed by users
do $$ declare ok boolean := false; begin
  begin delete from audit_logs; exception when insufficient_privilege then ok := true; end;
  assert ok, 'audit log must be read-only';
end $$;

-- ===== Org B sees nothing from org A and cannot write into it
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ declare ok boolean := false; begin
  assert (select count(*) from bookings) = 0, 'org isolation: bookings';
  assert (select count(*) from customers) = 0, 'org isolation: customers';
  assert (select count(*) from audit_logs) = 0, 'org isolation: audit';
  assert (select count(*) from organizations) = 1, 'org isolation: organizations';
  begin
    perform public.save_booking((select id from organizations where name = 'Org B') , '{"transport_type":"Import","customer_name":"B1"}');
  exception when others then raise; end;
end $$;
do $$ declare ok boolean := false; begin
  begin
    insert into customers (org_id, name) select id, 'hack' from organizations where false; -- no visible org A id
    perform public.save_booking('00000000-0000-0000-0000-000000000000', '{"transport_type":"Import","customer_name":"x"}');
  exception when insufficient_privilege then ok := true; end;
  assert ok, 'cannot save into another org';
end $$;
do $$ begin assert (select booking_code from bookings) ~ '-0001$', 'org B has its own counter'; end $$;

-- ===== Viewer in org A can read but not write
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ declare ok boolean := false; begin
  assert (select count(*) from bookings) = 2, 'viewer reads';
  begin
    perform public.save_booking((select id from organizations), '{"transport_type":"Import","customer_name":"v"}');
  exception when insufficient_privilege then ok := true; end;
  assert ok, 'viewer cannot save';
  update bookings set status = 'Cancelled';
  assert (select count(*) from bookings where status = 'Cancelled') = 0, 'viewer update blocked by RLS';
end $$;

-- ===== Anonymous visitors see nothing
reset request.jwt.claim.sub;
set local role anon;
do $$ declare ok boolean := false; begin
  begin perform count(*) from bookings; exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon has no table access';
end $$;

\echo ALL DATABASE TESTS PASSED
rollback;
