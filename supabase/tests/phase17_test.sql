-- 0025: kích thước lòng thùng. Throwaway database only; rolled back at the end.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000017a1', 'owner@dims.test'), ('00000000-0000-0000-0000-0000000017a2', 'staff@dims.test');
select public.bootstrap_organization('[TEST] Org DIMS', 'owner@dims.test') as org \gset
insert into organization_members (org_id, user_id, role) values (:'org', '00000000-0000-0000-0000-0000000017a2', 'staff');
select set_config('t.org', :'org', true) \gset
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000017a1';
do $$
declare v_org uuid := current_setting('t.org')::uuid; r supplier_rates; r2 supplier_rates; bad jsonb;
  base jsonb := '{"supplier_name":"[TEST] NVT","vehicle_type":"[TEST] Tải 5T","base_price":2000000,"effective_date":"2026-12-01"}';
begin
  insert into vehicle_types (org_id, name, len_m, width_m, height_m) values (v_org, '[TEST] Tải 5T', 6.2, 2.1, 2.2), (v_org, '[TEST] trống', null, null, null);
  begin insert into vehicle_types (org_id, name, len_m) values (v_org, '[TEST] thiếu', 6); raise exception 'nhận thiếu ô'; exception when check_violation then null; end;
  begin insert into vehicle_types (org_id, name, len_m, width_m, height_m) values (v_org, '[TEST] cm', 620, 210, 220); raise exception 'nhận cm'; exception when check_violation then null; end;
  begin insert into vehicle_types (org_id, name, len_m, width_m, height_m) values (v_org, '[TEST] 0', 0, 2, 2); raise exception 'nhận số 0'; exception when check_violation then null; end;

  r := save_supplier_rate(v_org, null, null, base);
  assert r.len_m is null and r.width_m is null and r.height_m is null, 'không gửi = theo loại xe';
  r := save_supplier_rate(v_org, r.rate_group_id, 1, base || '{"len_m":6.1,"width_m":2.0,"height_m":2.1}');
  assert (r.version_no, r.len_m, r.width_m, r.height_m) = (2, 6.1, 2.0, 2.1), 'kích thước riêng';
  r2 := save_supplier_rate(v_org, r.rate_group_id, 2, base);
  assert (r2.version_no, r2.len_m, r2.height_m) = (3, 6.1, 2.1), 'app cũ không gửi: giữ số cũ';
  r2 := save_supplier_rate(v_org, r.rate_group_id, 3, base || '{"len_m":null,"width_m":null,"height_m":null}');
  assert r2.len_m is null, 'bỏ riêng = về chuẩn';
  assert (select len_m from supplier_rates where rate_group_id = r.rate_group_id and version_no = 2) = 6.1, 'lịch sử giữ số cũ';
  foreach bad in array array['{"len_m":6}'::jsonb, '{"len_m":620,"width_m":210,"height_m":210}'] loop
    begin perform save_supplier_rate(v_org, null, null, base || bad); raise exception 'nhận số sai %', bad; exception when check_violation then null; end;
  end loop;
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000017a2';
do $$
begin
  assert (select count(*) from supplier_rates) = 0, 'nhân viên không được phép vẫn không thấy giá';
  begin perform save_supplier_rate(current_setting('t.org')::uuid, null, null, '{"supplier_name":"x","base_price":1}'); raise exception 'nhân viên lưu được giá'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'ALL PHASE 17 DATABASE TESTS PASSED';
rollback;
