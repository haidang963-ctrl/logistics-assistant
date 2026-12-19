-- Phase 3C database test (migration 0013): giá bán / giá mua theo xe/cont. Throwaway database only; rolled back.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000e5a1', 'owner@pa.test'),
  ('00000000-0000-0000-0000-00000000e5a2', 'staff@pa.test'),
  ('00000000-0000-0000-0000-00000000e5a4', 'viewer@pa.test'),
  ('00000000-0000-0000-0000-00000000e5b1', 'owner@pb.test');
select public.bootstrap_organization('[TEST] Org PA', 'owner@pa.test') as org_a \gset
select public.bootstrap_organization('[TEST] Org PB', 'owner@pb.test') as org_b \gset
insert into organization_members (org_id, user_id, role) values
  (:'org_a', '00000000-0000-0000-0000-00000000e5a2', 'staff'), (:'org_a', '00000000-0000-0000-0000-00000000e5a4', 'viewer');
select set_config('t.org_a', :'org_a', true);
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e5a1';
select (public.save_booking(:'org_a', '{"transport_type":"Domestic","customer_name":"[TEST] KH 3C"}',
  '[{"vehicle_type":"40HC"},{"vehicle_type":"40HC"}]'))->>'id' as bk \gset
select id as u1 from booking_units where booking_id = :'bk' and seq = 1 \gset
select id as u2 from booking_units where booking_id = :'bk' and seq = 2 \gset

-- sell price: plain column, staff can write, negative refused
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e5a2';
update booking_units set sell_price = 4500000 where id = :'u1';
do $$ begin
  assert (select sell_price = 4500000 from booking_units where seq = 1), 'sell price';
  begin update booking_units set sell_price = -1 where seq = 2; raise exception 'negative sell';
  exception when check_violation then null; end;
end $$;
-- staff without buy-price access: cannot set buy price, reads nothing
do $$ begin
  begin perform public.set_unit_buy_price((select id from booking_units where seq = 1), null, 3800000); raise exception 'staff set buy';
  exception when insufficient_privilege then null; end;
end $$;
\echo ✓ 0. giá bán lưu theo xe (nhân viên nhập được, không âm); nhân viên chưa được phép không nhập được giá mua

set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e5a1';
select public.set_unit_buy_price(:'u1', null, 3800000);
select public.set_unit_buy_price(:'u1', null, 3700000);
select public.set_unit_buy_price(:'u2', null, null);
do $$ begin
  assert (select count(*) = 1 and max(buy_price) = 3700000 and max(version) = 2 from unit_buy_prices), 'one row per unit, updated';
  begin insert into unit_buy_prices (org_id, booking_id, unit_id, buy_price) select org_id, booking_id, id, 1 from booking_units where seq = 2;
    raise exception 'direct insert'; exception when insufficient_privilege then null; end;
  begin perform public.set_unit_buy_price((select id from booking_units where seq = 1), null, -5); raise exception 'negative buy';
  exception when invalid_parameter_value then null; end;
  begin perform public.set_unit_buy_price((select id from booking_units where seq = 1), gen_random_uuid(), 5); raise exception 'foreign trip';
  exception when invalid_parameter_value then null; end;
  assert (select count(*) >= 2 from audit_logs where table_name = 'unit_buy_prices'), 'owner sees buy history';
end $$;
select public.set_buy_price_viewer(:'org_a', '00000000-0000-0000-0000-00000000e5a2', true);
\echo ✓ 1. chủ nhập / sửa giá mua (1 dòng mỗi xe, có phiên bản); không ghi thẳng, không âm, lần điều xe phải thuộc xe

set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e5a2';
select public.set_unit_buy_price(:'u2', null, 3600000);
do $$ begin assert (select count(*) = 2 from unit_buy_prices), 'allowed staff reads + writes'; end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e5a4';
do $$ begin
  assert (select count(*) = 0 from unit_buy_prices), 'viewer reads buy prices';
  assert (select count(*) = 0 from audit_logs where table_name in ('unit_buy_prices', 'supplier_rates')), 'viewer reads buy history';
  assert (select count(*) > 0 from audit_logs where table_name = 'booking_units'), 'viewer still reads booking history';
  assert (select sell_price = 4500000 from booking_units where seq = 1), 'viewer reads sell price';
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e5b1';
do $$ begin
  assert (select count(*) = 0 from unit_buy_prices), 'other org reads';
  begin perform public.set_unit_buy_price((select id from booking_units limit 1), null, 1); raise exception 'other org wrote';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert not has_table_privilege('anon', 'public.unit_buy_prices', 'SELECT'), 'anon';
  assert not has_function_privilege('anon', 'public.set_unit_buy_price(uuid,uuid,numeric)', 'EXECUTE'), 'anon fn';
end $$;
\echo ✓ 2. người được phép nhập/xem giá mua; chỉ xem: không thấy giá mua và lịch sử giá mua, vẫn thấy giá bán + lịch sử booking; tổ chức khác, anon bị chặn

rollback;
\echo ALL PHASE 3C DATABASE TESTS PASSED
