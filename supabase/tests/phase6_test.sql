-- 0016 database test: Nhà vận tải / Địa điểm contact columns; stages for every vehicle + "Chờ kiểm hoá"; status follows stage.
-- Throwaway database only (after supabase_stub.sql and all migrations); everything is rolled back.
\set ON_ERROR_STOP 1
begin;
create function pg_temp.try(q text) returns text language plpgsql as $$
begin execute q; return 'OK'; exception when others then return sqlstate; end $$;
grant execute on function pg_temp.try(text) to authenticated, anon;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f6a01', 'owner@p6a.test'), ('00000000-0000-0000-0000-0000000f6a02', 'viewer@p6a.test'),
  ('00000000-0000-0000-0000-0000000f6b01', 'owner@p6b.test');
select public.bootstrap_organization('[TEST] Org P6A', 'owner@p6a.test') as org_a \gset
select public.bootstrap_organization('[TEST] Org P6B', 'owner@p6b.test') as org_b \gset
insert into organization_members (org_id, user_id, role) values (:'org_a', '00000000-0000-0000-0000-0000000f6a02', 'viewer');
select set_config('t.org', :'org_a', true);
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f6a01';

-- ===== 1. Nhà vận tải + Địa điểm: new optional columns, lengths and map link checked
do $$ declare o uuid := current_setting('t.org')::uuid; begin
  insert into suppliers (org_id, name, company_name, contact_name, contact_phone)
  values (o, '[TEST] NVT P6', 'Công ty TNHH Vận tải [TEST]', 'Anh Sơn', '0901 234 567');
  assert (select company_name = 'Công ty TNHH Vận tải [TEST]' and contact_name = 'Anh Sơn' from suppliers where name = '[TEST] NVT P6'), 'supplier contact saved';
  assert pg_temp.try(format($q$insert into suppliers (org_id, name, contact_phone) values (%L, '[TEST] x', %L)$q$, o, repeat('9', 31))) = '23514', 'supplier phone too long';
  insert into locations (org_id, name, contact_name, contact_phone, map_url)
  values (o, '[TEST] KCN P6', 'Chị Lan', '0912', 'https://maps.app.goo.gl/abc123');
  assert (select map_url = 'https://maps.app.goo.gl/abc123' and contact_name = 'Chị Lan' from locations where name = '[TEST] KCN P6'), 'location contact + map saved';
  assert pg_temp.try(format($q$insert into locations (org_id, name, map_url) values (%L, '[TEST] y', 'javascript:alert(1)')$q$, o)) = '23514', 'map link must be http(s)';
  assert pg_temp.try(format($q$insert into locations (org_id, name, map_url) values (%L, '[TEST] y', 'https://a b')$q$, o)) = '23514', 'map link without spaces';
  assert pg_temp.try(format($q$insert into locations (org_id, name, map_url) values (%L, '[TEST] y', %L)$q$, o, 'https://' || repeat('a', 500))) = '23514', 'map link too long';
  insert into customers (org_id, name, map_url) values (o, '[TEST] KH P6', 'https://maps.app.goo.gl/kh123');
  assert (select map_url from customers where name = '[TEST] KH P6') = 'https://maps.app.goo.gl/kh123', 'customer map saved';
  assert pg_temp.try(format($q$insert into customers (org_id, name, map_url) values (%L, '[TEST] z', 'ftp://x')$q$, o)) = '23514', 'customer map link must be http(s)';
end $$;
\echo ✓ 1. Nhà vận tải: tên công ty, người liên hệ, SĐT; Địa điểm: người liên hệ, SĐT, link bản đồ (chỉ http/https, không khoảng trắng, ≤ 500 ký tự)

-- ===== 2. Ordinary vehicle: 6 stages, status follows the stage
select (public.save_booking(:'org_a', '{"transport_type":"Export","customer_name":"[TEST] Khách P6"}',
  '[{"container_no":"TESTP6N0001","driver_name":"Tài xế P6","truck_plate":"51C-60606"},{"container_no":"TESTP6N0002"}]',
  '[{"kind":"customer","name":"[TEST] Khách P6"}]'))->>'id' as bk \gset
select id as u1 from booking_units where booking_id = :'bk' and seq = 1 \gset
select id as u2 from booking_units where booking_id = :'bk' and seq = 2 \gset
select set_config('t.u1', :'u1', true), set_config('t.u2', :'u2', true);
select version as v from booking_units where id = :'u1' \gset
select public.set_unit_stage(:'u1', :v, 'packed', '2026-12-21 08:00+07') is not null as ok \gset
select version as v from booking_units where id = :'u1' \gset
select public.set_unit_stage(:'u1', :v, 'waiting_inspection') is not null as ok \gset
do $$ begin
  assert (select cont_stage = 'waiting_inspection' and packed_at = '2026-12-21 08:00+07' from booking_units where id = current_setting('t.u1')::uuid), 'Chờ kiểm hoá keeps packing time';
end $$;
select version as v from booking_units where id = :'u1' \gset
select public.set_unit_stage(:'u1', :v, 'waiting_co') is not null as ok \gset
select version as v from booking_units where id = :'u1' \gset
select public.set_unit_stage(:'u1', :v, 'waiting_delivery') is not null as ok \gset
do $$ begin
  assert (select status = 'In Transit' from booking_units where id = current_setting('t.u1')::uuid), 'Đang giao hàng -> Đang vận chuyển';
end $$;
select version as v from booking_units where id = :'u1' \gset
select public.set_unit_stage(:'u1', :v, 'delivered', null, '2026-12-22 15:00+07') is not null as ok \gset
do $$ begin
  assert (select status = 'Delivered' and delivered_at = '2026-12-22 15:00+07' from booking_units where id = current_setting('t.u1')::uuid), 'Đã giao hàng -> Đã giao';
  assert (select count(*) from audit_logs where record_id = current_setting('t.u1')::uuid and field = 'cont_stage') = 5, 'every stage change in history';
end $$;
-- back to an earlier stage: delivery time cleared, status back to "Đã điều xe" (has a driver)
select version as v from booking_units where id = :'u1' \gset
select public.set_unit_stage(:'u1', :v, 'packed') is not null as ok \gset
do $$ begin
  assert (select status = 'Dispatched' and delivered_at is null from booking_units where id = current_setting('t.u1')::uuid), 'back: Dispatched';
end $$;
-- skip the optional stages: packed -> delivered directly
select version as v from booking_units where id = :'u2' \gset
select public.set_unit_stage(:'u2', :v, 'delivered', '2026-12-21 08:00+07', '2026-12-21 17:00+07') is not null as ok \gset
select version as v from booking_units where id = :'u2' \gset
select public.set_unit_stage(:'u2', :v, 'waiting_pack') is not null as ok \gset
do $$ begin
  assert (select status = 'Confirmed' and packed_at is null and delivered_at is null and cont_stage = 'waiting_pack'
          from booking_units where id = current_setting('t.u2')::uuid), 'back to start without driver: Confirmed, times cleared';
  -- wrong input refused
  assert pg_temp.try(format($q$select public.set_unit_stage(%L, (select version from booking_units where id = %L), 'nope')$q$,
    current_setting('t.u2'), current_setting('t.u2'))) = '22023', 'unknown stage';
  assert pg_temp.try(format($q$select public.set_unit_stage(%L, (select version from booking_units where id = %L), 'waiting_inspection')$q$,
    current_setting('t.u2'), current_setting('t.u2'))) = '23514', 'inspection needs packing time';
  assert pg_temp.try(format($q$select public.set_unit_stage(%L, 1, 'packed', now())$q$, current_setting('t.u2'))) = 'PT409', 'stale version';
  -- dispatch trips stay Brotex-only
  assert pg_temp.try(format($q$select public.add_trip(%L, 'pack', now(), 'x', 'y', 'z', 'w')$q$, current_setting('t.u2'))) = '23514', 'no trips for ordinary vehicles';
end $$;
-- a cancelled vehicle cannot change stage
update booking_units set status = 'Cancelled' where id = :'u2';
do $$ begin
  assert pg_temp.try(format($q$select public.set_unit_stage(%L, (select version from booking_units where id = %L), 'packed', now())$q$,
    current_setting('t.u2'), current_setting('t.u2'))) = '23514', 'cancelled vehicle refused';
end $$;
\echo ✓ 2. xe thường: 6 giai đoạn (kiểm hoá, neo chờ CO tuỳ chọn), trạng thái xe theo giai đoạn, lùi giai đoạn xoá giờ giao; sai giai đoạn / thiếu giờ / bản cũ / xe huỷ bị chặn; lần điều xe vẫn chỉ Brotex

-- ===== 3. Viewer and other organisation cannot change stages or contacts
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f6a02';
do $$ begin
  assert pg_temp.try(format($q$select public.set_unit_stage(%L, (select version from booking_units where id = %L), 'packed', now())$q$,
    current_setting('t.u1'), current_setting('t.u1'))) = '42501', 'viewer: stage';
  update locations set map_url = 'https://evil.example' where name = '[TEST] KCN P6';
  assert (select map_url from locations where name = '[TEST] KCN P6') = 'https://maps.app.goo.gl/abc123', 'viewer: location unchanged';
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f6b01';
do $$ begin
  assert pg_temp.try(format($q$select public.set_unit_stage(%L, 1, 'packed', now())$q$, current_setting('t.u1'))) = '42501', 'other org: stage';
  assert (select count(*) from locations where name = '[TEST] KCN P6') = 0, 'other org: no location';
  assert (select count(*) from suppliers where name = '[TEST] NVT P6') = 0, 'other org: no supplier';
end $$;
set local role anon;
do $$ begin
  assert pg_temp.try('select contact_phone from suppliers') = '42501', 'anon: suppliers';
  assert pg_temp.try('select map_url from locations') = '42501', 'anon: locations';
end $$;
\echo ✓ 3. chỉ xem / tổ chức khác / chưa đăng nhập: không đổi giai đoạn, không sửa / không thấy địa điểm, nhà vận tải

rollback;
\echo ALL PHASE 6 DATABASE TESTS PASSED
