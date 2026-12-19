-- Phase 3B database test (migration 0012): phiếu báo giá khách hàng. Throwaway database only; rolled back at the end.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000e4a1', 'owner@qa.test'),
  ('00000000-0000-0000-0000-00000000e4a2', 'staff@qa.test'),
  ('00000000-0000-0000-0000-00000000e4a4', 'viewer@qa.test'),
  ('00000000-0000-0000-0000-00000000e4b1', 'owner@qb.test');
select public.bootstrap_organization('[TEST] Org QA', 'owner@qa.test') as org_a \gset
select public.bootstrap_organization('[TEST] Org QB', 'owner@qb.test') as org_b \gset
insert into organization_members (org_id, user_id, role) values
  (:'org_a', '00000000-0000-0000-0000-00000000e4a2', 'staff'),
  (:'org_a', '00000000-0000-0000-0000-00000000e4a4', 'viewer');
insert into customers (org_id, name) values (:'org_a', '[TEST] BROTEX');
select set_config('t.org_a', :'org_a', true);
set local role authenticated;

-- staff creates a quotation with 2 lines; code BG-YYMM-0001, customer linked, empty price line skipped
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e4a2';
select id as q1, version as v1, quote_code as c1 from public.save_customer_quote(:'org_a', null, null,
  '{"customer_name":" [test] brotex ","quote_date":"2026-12-19","valid_to":"2027-01-31","vat_text":"Chưa gồm VAT 8%","terms":"Thanh toán 30 ngày","internal_notes":"giữ dưới 4,6tr"}',
  '[{"route_from":"KCN Phước Đông","route_to":"Cảng Cát Lái","vehicle_type":"40HC","price":4500000,"fuel_pct":5,"off_route_charge":500000,"inspection_charge":350000,"waiting_charge":600000},
    {"route_from":"x","price":""},
    {"route_from":"KCN Phước Đông","route_to":"ICD Tân Cảng Long Bình","vehicle_type":"40HC","price":3900000,"loading_charge":300000}]') \gset
do $$ begin
  assert (select quote_code ~ '^BG-\d{4}-0001$' and status = 'draft' and customer_id is not null and valid_to = '2027-01-31'
          and created_by = '00000000-0000-0000-0000-00000000e4a2' from customer_quotes), 'quote header';
  assert (select count(*) = 2 and min(seq) = 1 and max(seq) = 2 from customer_quote_lines), 'lines';
  assert (select fuel_pct = 5 and off_route_charge = 500000 and loading_charge is null from customer_quote_lines where seq = 1), 'surcharges';
  begin insert into customer_quotes (org_id, quote_code, customer_name) values (current_setting('t.org_a')::uuid, 'X', 'x'); raise exception 'direct insert';
  exception when insufficient_privilege then null; end;
  begin update customer_quote_lines set price = 1; raise exception 'direct update';
  exception when insufficient_privilege then null; end;
  begin delete from customer_quotes; raise exception 'direct delete';
  exception when insufficient_privilege then null; end;
end $$;
select quote_code as c2 from public.save_customer_quote(:'org_a', null, null, '{"customer_name":"Khách lẻ"}', '[{"price":1000000}]') \gset
do $$ begin
  assert (select count(distinct quote_code) = 2 from customer_quotes), 'codes unique';
  assert (select max(quote_code) ~ '-0002$' from customer_quotes), 'second code';
  begin perform public.save_customer_quote(current_setting('t.org_a')::uuid, null, null, '{"customer_name":"x"}', '[{"price":""}]');
    raise exception 'saved without price'; exception when invalid_parameter_value then null; end;
  begin perform public.save_customer_quote(current_setting('t.org_a')::uuid, null, null, '{"customer_name":""}', '[{"price":1}]');
    raise exception 'saved without customer'; exception when invalid_parameter_value then null; end;
end $$;
\echo ✓ 0. nhân viên lập phiếu BG-YYMM-0001 (2 tuyến, 5 cột phụ thu, nối khách hàng), số phiếu tự tăng; không ghi/xoá trực tiếp; thiếu giá / khách bị chặn

-- edit with version check, lines replaced; stale version → PT409; status flow; cancel needs reason; cancelled is frozen
select version as v2 from public.save_customer_quote(:'org_a', :'q1', :v1, '{"customer_name":"[TEST] BROTEX","valid_to":"2027-02-28"}',
  '[{"route_from":"A","route_to":"B","price":4400000}]') \gset
do $$ begin
  assert (select count(*) = 1 from customer_quote_lines l join customer_quotes q on q.id = l.quote_id where q.valid_to = '2027-02-28'), 'lines replaced';
end $$;
do $$ begin
  perform public.save_customer_quote(current_setting('t.org_a')::uuid, (select id from customer_quotes where quote_code like '%0001'), 1,
    '{"customer_name":"x"}', '[{"price":1}]');
  raise exception 'stale version accepted';
exception when sqlstate 'PT409' then null; end $$;
select version as v3 from public.set_customer_quote_status(:'q1', :v2, 'sent') \gset
select version as v4 from public.set_customer_quote_status(:'q1', :v3, 'accepted') \gset
do $$ begin
  begin perform public.set_customer_quote_status((select id from customer_quotes where quote_code like '%0001'),
    (select version from customer_quotes where quote_code like '%0001'), 'cancelled', ' ');
    raise exception 'cancel without reason'; exception when invalid_parameter_value then null; end;
end $$;
select version as v5 from public.set_customer_quote_status(:'q1', :v4, 'cancelled', 'Khách đổi tuyến') \gset
do $$ begin
  assert (select status = 'cancelled' and cancel_reason = 'Khách đổi tuyến' from customer_quotes where quote_code like '%0001'), 'cancelled';
  begin perform public.save_customer_quote(current_setting('t.org_a')::uuid, (select id from customer_quotes where quote_code like '%0001'),
    (select version from customer_quotes where quote_code like '%0001'), '{"customer_name":"x"}', '[{"price":1}]');
    raise exception 'edited cancelled'; exception when invalid_parameter_value then null; end;
end $$;
reset role;
do $$ begin
  assert (select count(*) >= 4 from audit_logs where table_name = 'customer_quotes'), 'history written';
end $$;
set local role authenticated;
\echo ✓ 1. sửa phiếu (kiểm tra phiên bản, thay toàn bộ tuyến), Đã gửi → Khách đồng ý → Huỷ (bắt buộc lý do), phiếu huỷ không sửa được; có lịch sử

-- viewer reads but cannot write; other org sees nothing; anon nothing
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e4a4';
do $$ begin
  assert (select count(*) = 2 from customer_quotes), 'viewer reads';
  begin perform public.save_customer_quote(current_setting('t.org_a')::uuid, null, null, '{"customer_name":"x"}', '[{"price":1}]');
    raise exception 'viewer saved'; exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e4b1';
do $$ begin
  assert (select count(*) = 0 from customer_quotes) and (select count(*) = 0 from customer_quote_lines), 'other org reads';
  begin perform public.save_customer_quote(current_setting('t.org_a')::uuid, null, null, '{"customer_name":"x"}', '[{"price":1}]');
    raise exception 'other org saved'; exception when insufficient_privilege then null; end;
  begin perform public.set_customer_quote_status((select id from customer_quotes limit 1), 1, 'sent');
    raise exception 'other org status'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert not has_table_privilege('anon', 'public.customer_quotes', 'SELECT'), 'anon select';
  assert not has_function_privilege('anon', 'public.save_customer_quote(uuid,uuid,integer,jsonb,jsonb)', 'EXECUTE'), 'anon save';
  assert not has_table_privilege('authenticated', 'public.quote_counters', 'SELECT'), 'counter readable';
end $$;
-- print header: owner can set, staff cannot
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e4a1';
update organizations set print_name = 'CÔNG TY TNHH TEST', print_tax_code = '0312345678' where id = :'org_a';
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000e4a2';
update organizations set print_name = 'HACK' where id = :'org_a';
reset role;
do $$ begin
  assert (select print_name = 'CÔNG TY TNHH TEST' from organizations where id = current_setting('t.org_a')::uuid), 'print header';
end $$;
\echo ✓ 2. quyền: chỉ xem đọc được nhưng không lập phiếu; tổ chức khác không thấy/không sửa; anon không có quyền; thông tin in chỉ chủ sửa

rollback;
\echo ALL PHASE 3B DATABASE TESTS PASSED
