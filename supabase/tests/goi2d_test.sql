-- Gói 2D database test (migration 0008): driver list. Throwaway database only; rolled back at the end.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000d2a1', 'owner@da.test'),
  ('00000000-0000-0000-0000-00000000d2a2', 'staff@da.test'),
  ('00000000-0000-0000-0000-00000000d2a4', 'viewer@da.test'),
  ('00000000-0000-0000-0000-00000000d2b1', 'owner@db.test');
select public.bootstrap_organization('[TEST] Org DA', 'owner@da.test') as org_a \gset
select public.bootstrap_organization('[TEST] Org DB', 'owner@db.test') as org_b \gset
insert into organization_members (org_id, user_id, role) values
  (:'org_a', '00000000-0000-0000-0000-00000000d2a2', 'staff'),
  (:'org_a', '00000000-0000-0000-0000-00000000d2a4', 'viewer');
select set_config('t.org_a', :'org_a', true);
set local role authenticated;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000d2a2';
insert into suppliers (org_id, name) values (:'org_a', '[TEST] NVT Minh Phát');
insert into drivers (org_id, name, phone, truck_plate, supplier_name)
values (:'org_a', '  [TEST] Nguyễn Văn Tài ', ' 0909 111 222 ', ' 51c-123.45 ', '[test] nvt minh phát') returning id as d1 \gset
do $$ begin
  assert (select name = '[TEST] Nguyễn Văn Tài' and phone = '0909 111 222' and truck_plate = '51C-123.45' and supplier_id is not null
            and created_by = '00000000-0000-0000-0000-00000000d2a2' from drivers), 'cleaned + linked';
  begin
    insert into drivers (org_id, name, phone) values (current_setting('t.org_a')::uuid, '[test] nguyễn văn tài', '0909 111 222');
    raise exception 'duplicate accepted';
  exception when unique_violation then null;
  end;
  insert into drivers (org_id, name, phone) values (current_setting('t.org_a')::uuid, '[TEST] Nguyễn Văn Tài', '0988 000 000');
  assert (select count(*) from audit_logs where table_name = 'drivers' and action = 'INSERT') = 2, 'history';
end $$;
update drivers set active = false where id = :'d1';
\echo ✓ 1. nhân viên thêm tài xế: tên/SĐT gọn, biển số viết hoa, tự nối nhà vận tải; trùng tên + SĐT bị chặn; ngưng dùng được; có lịch sử

set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000d2a4';
do $$ declare n int; begin
  begin
    insert into drivers (org_id, name) values (current_setting('t.org_a')::uuid, 'x');
    raise exception 'viewer inserted';
  exception when insufficient_privilege then null;
  end;
  update drivers set name = 'x'; get diagnostics n = row_count; assert n = 0, 'viewer updated';
  assert (select count(*) from drivers) = 2, 'viewer reads';
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000d2b1';
do $$ begin
  assert (select count(*) from drivers) = 0, 'other org sees drivers';
  begin
    insert into drivers (org_id, name) values (current_setting('t.org_a')::uuid, 'x');
    raise exception 'other org inserted';
  exception when insufficient_privilege then null;
  end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000d2a1';
do $$ begin
  begin delete from drivers; raise exception 'delete allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  assert not has_table_privilege('anon', 'public.drivers', 'select'), 'anon select';
  assert not has_table_privilege('authenticated', 'public.drivers', 'delete'), 'delete grant';
  assert not has_table_privilege('authenticated', 'public.drivers', 'truncate'), 'truncate grant';
end $$;
\echo ✓ 2. quyền: chỉ xem đọc được, không thêm/sửa; tổ chức khác không thấy, không thêm; không ai xoá; anon không có quyền

rollback;
\echo ALL GOI 2D DATABASE TESTS PASSED
