-- Phase 3A database test (migration 0011): giá nhà vận tải. Throwaway database only; rolled back at the end.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000e3a1', 'owner@ea.test'),
  ('00000000-0000-0000-0000-00000000e3a2', 'staff@ea.test'),
  ('00000000-0000-0000-0000-00000000e3a4', 'viewer@ea.test'),
  ('00000000-0000-0000-0000-00000000e3b1', 'owner@eb.test');
select public.bootstrap_organization('[TEST] Org EA', 'owner@ea.test') as org_a \gset
select public.bootstrap_organization('[TEST] Org EB', 'owner@eb.test') as org_b \gset
insert into organization_members (org_id, user_id, role) values
  (:'org_a', '00000000-0000-0000-0000-00000000e3a2', 'staff'),
  (:'org_a', '00000000-0000-0000-0000-00000000e3a4', 'viewer');
select set_config('t.org_a', :'org_a', true);
set local role authenticated;

-- staff without permission: sees nothing, cannot save; admin of another org cannot grant
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e3a2';
do $$ begin
  assert not public.can_see_buy_price(current_setting('t.org_a')::uuid), 'staff sees by default';
  begin
    perform public.save_supplier_rate(current_setting('t.org_a')::uuid, null, null, '{"supplier_name":"x","base_price":1}'::jsonb);
    raise exception 'staff saved without permission';
  exception when insufficient_privilege then null; end;
  begin
    perform public.set_buy_price_viewer(current_setting('t.org_a')::uuid, '00000000-0000-0000-0000-00000000e3a2', true);
    raise exception 'staff granted itself';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e3b1';
do $$ begin
  begin
    perform public.set_buy_price_viewer(current_setting('t.org_a')::uuid, '00000000-0000-0000-0000-00000000e3b1', true);
    raise exception 'other org owner granted';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e3a1';
select public.set_buy_price_viewer(:'org_a', '00000000-0000-0000-0000-00000000e3a2', true);
\echo ✓ 0. nhân viên chưa được cho phép: không thấy, không lưu giá mua, không tự cấp quyền; chủ tổ chức khác không cấp được; chủ tổ chức cấp quyền

set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e3a2';
insert into suppliers (org_id, name) values (:'org_a', '[TEST] NVT Sơn Tuyền');
select rate_group_id as g1, id as r1 from public.save_supplier_rate(:'org_a', null, null, jsonb_build_object(
  'supplier_name', '[test] nvt sơn tuyền', 'route_from', ' KCN Phước Đông ', 'route_to', 'Cảng Cát Lái', 'vehicle_type', '40HC',
  'base_price', 3650000, 'fuel_pct', 5, 'off_route_charge', 500000, 'inspection_charge', 350000, 'waiting_charge', 600000,
  'effective_date', '2026-09-01')) \gset
do $$ begin
  assert (select version_no = 1 and is_current and supplier_id is not null and route_from = 'KCN Phước Đông' and fuel_pct = 5
            and off_route_charge = 500000 and loading_charge is null and not vat_included and created_by = '00000000-0000-0000-0000-00000000e3a2'
          from supplier_rates), 'new rate';
  begin insert into supplier_rates (org_id, supplier_name) values (current_setting('t.org_a')::uuid, 'x'); raise exception 'direct insert';
  exception when insufficient_privilege then null; end;
  begin update supplier_rates set base_price = 1; raise exception 'direct update';
  exception when insufficient_privilege then null; end;
  begin delete from supplier_rates; raise exception 'direct delete';
  exception when insufficient_privilege then null; end;
end $$;
\echo ✓ 1. nhân viên thêm giá NVT (5 cột phụ thu riêng, tự nối NVT); không sửa/xoá trực tiếp được

-- Cập nhật giá: new version, old one closed the day before, history kept
select id as r2 from public.save_supplier_rate(:'org_a', :'g1', 1, jsonb_build_object(
  'supplier_name', '[TEST] NVT Sơn Tuyền', 'route_from', 'KCN Phước Đông', 'route_to', 'Cảng Cát Lái', 'vehicle_type', '40HC',
  'base_price', 3800000, 'effective_date', '2026-12-01', 'expiry_date', '2026-12-31')) \gset
do $$ begin
  assert (select count(*) from supplier_rates) = 2, 'two versions';
  assert (select not is_current and expiry_date = '2026-11-30' and base_price = 3650000 from supplier_rates where version_no = 1), 'old closed';
  assert (select is_current and base_price = 3800000 and version_no = 2 from supplier_rates where version_no = 2), 'new current';
  begin
    perform public.save_supplier_rate(current_setting('t.org_a')::uuid,
      (select rate_group_id from supplier_rates limit 1), 1, '{"supplier_name":"x","base_price":1}'::jsonb);
    raise exception 'stale version accepted';
  exception when sqlstate 'PT409' then null; end;
  begin
    perform public.save_supplier_rate(current_setting('t.org_a')::uuid, null, null, '{"supplier_name":"x","base_price":-1}'::jsonb);
    raise exception 'negative price accepted';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.save_supplier_rate(current_setting('t.org_a')::uuid, null, null, '{"supplier_name":"x","base_price":1,"fuel_pct":150}'::jsonb);
    raise exception 'fuel 150%% accepted';
  exception when check_violation then null; end;
end $$;
select public.cancel_supplier_rate(:'r2', 2, 'NVT ngưng chạy tuyến') is not null as cancelled \gset
do $$ begin
  assert (select cancelled and cancel_reason = 'NVT ngưng chạy tuyến' and is_current from supplier_rates where version_no = 2), 'cancelled kept';
  assert (select count(*) from audit_logs where table_name = 'supplier_rates') >= 4, 'history';
end $$;
\echo ✓ 2. cập nhật giá tạo bản mới, bản cũ hết hiệu lực từ hôm trước, giữ lịch sử; sai phiên bản báo tải lại; giá âm / % sai bị chặn; huỷ có lý do, vẫn giữ

set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e3a4';
do $$ begin
  assert (select count(*) from supplier_rates) = 0, 'viewer sees buy prices';
  begin
    perform public.save_supplier_rate(current_setting('t.org_a')::uuid, null, null, '{"supplier_name":"x","base_price":1}'::jsonb);
    raise exception 'viewer saved';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e3b1';
do $$ begin
  assert (select count(*) from supplier_rates) = 0, 'other org sees';
  begin
    perform public.save_supplier_rate(current_setting('t.org_a')::uuid, null, null, '{"supplier_name":"x","base_price":1}'::jsonb);
    raise exception 'other org saved';
  exception when insufficient_privilege then null; end;
  begin
    perform public.cancel_supplier_rate((select id from supplier_rates limit 1), 2, 'x');
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert not has_table_privilege('anon', 'public.supplier_rates', 'select'), 'anon select';
  assert not has_function_privilege('anon', 'public.save_supplier_rate(uuid, uuid, integer, jsonb)', 'execute'), 'anon execute';
  assert not has_table_privilege('authenticated', 'public.supplier_rates', 'delete'), 'delete grant';
end $$;
-- owner removes the permission: staff sees nothing again; owner always sees
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e3a1';
select public.set_buy_price_viewer(:'org_a', '00000000-0000-0000-0000-00000000e3a2', false);
do $$ begin assert (select count(*) from supplier_rates) = 2, 'owner sees'; end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e3a2';
do $$ begin assert (select count(*) from supplier_rates) = 0, 'staff still sees after removal'; end $$;
reset role;
\echo ✓ 3. quyền: chỉ xem KHÔNG thấy giá mua; tổ chức khác không thấy, không sửa; anon không có quyền; chủ bỏ quyền thì nhân viên hết thấy, chủ luôn thấy

rollback;
\echo ALL PHASE 3A DATABASE TESTS PASSED
