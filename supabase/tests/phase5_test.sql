-- Phase 5 database test (migration 0015): thành viên (vai trò, tạm khoá) + logo báo giá. Throwaway database only; rolled back.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f5a01', 'owner@p5a.test'), ('00000000-0000-0000-0000-0000000f5a02', 'admin@p5a.test'),
  ('00000000-0000-0000-0000-0000000f5a03', 'staff@p5a.test'), ('00000000-0000-0000-0000-0000000f5a04', 'new@p5a.test'),
  ('00000000-0000-0000-0000-0000000f5b01', 'owner@p5b.test');
select public.bootstrap_organization('[TEST] Org P5A', 'owner@p5a.test') as org_a \gset
select public.bootstrap_organization('[TEST] Org P5B', 'owner@p5b.test') as org_b \gset
insert into organization_members (org_id, user_id, role) values
  (:'org_a', '00000000-0000-0000-0000-0000000f5a02', 'admin'), (:'org_a', '00000000-0000-0000-0000-0000000f5a03', 'staff');
select set_config('t.org', :'org_a', true);
set local role authenticated;

-- Admin: adds staff, changes staff ↔ viewer; cannot give "Quản trị", touch another admin, the owner or themselves
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f5a02';
do $$ declare o uuid := current_setting('t.org')::uuid; begin
  begin perform public.add_member(o, 'new@p5a.test', 'admin'); raise exception 'admin gave admin';
  exception when insufficient_privilege then null; end;
  perform public.add_member(o, 'NEW@p5a.test', 'staff');
  begin perform public.add_member(o, 'new@p5a.test', 'staff'); raise exception 'added twice'; exception when unique_violation then null; end;
  begin perform public.add_member(o, 'nobody@p5a.test', 'staff'); raise exception 'unknown email'; exception when invalid_parameter_value then null; end;
  perform public.set_member_role(o, '00000000-0000-0000-0000-0000000f5a04', 'viewer');
  assert (select role = 'viewer' from organization_members where user_id = '00000000-0000-0000-0000-0000000f5a04'), 'viewer';
  begin perform public.set_member_role(o, '00000000-0000-0000-0000-0000000f5a03', 'admin'); raise exception 'admin promoted';
  exception when insufficient_privilege then null; end;
  begin perform public.set_member_role(o, '00000000-0000-0000-0000-0000000f5a01', 'staff'); raise exception 'owner changed';
  exception when insufficient_privilege then null; end;
  begin perform public.set_member_role(o, '00000000-0000-0000-0000-0000000f5a02', 'staff'); raise exception 'self changed';
  exception when insufficient_privilege then null; end;
  begin perform public.set_member_role(o, '00000000-0000-0000-0000-0000000f5a03', 'owner'); raise exception 'owner given';
  exception when insufficient_privilege or invalid_parameter_value then null; end;
  begin insert into organization_members (org_id, user_id, role) values (o, '00000000-0000-0000-0000-0000000f5b01', 'admin'); raise exception 'direct insert';
  exception when insufficient_privilege then null; end;
  begin update organization_members set role = 'owner' where user_id = auth.uid(); raise exception 'direct update';
  exception when insufficient_privilege then null; end;
end $$;
\echo ✓ 1. quản trị: thêm nhân viên, đổi nhân viên ↔ chỉ xem; không cấp Quản trị, không đụng chủ / chính mình; không ghi thẳng bảng

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f5a01';
do $$ declare o uuid := current_setting('t.org')::uuid; begin
  perform public.set_member_role(o, '00000000-0000-0000-0000-0000000f5a03', 'admin');
  perform public.set_member_role(o, '00000000-0000-0000-0000-0000000f5a03', 'staff');
  begin perform public.set_member_disabled(o, auth.uid(), true); raise exception 'owner locked self';
  exception when insufficient_privilege then null; end;
  perform public.set_member_disabled(o, '00000000-0000-0000-0000-0000000f5a03', true);
end $$;
\echo ✓ 2. chủ cấp / bỏ Quản trị; không tự khoá

-- Locked staff: no access at all; unlocked: back
select (public.save_booking(:'org_a', '{"transport_type":"Domestic","customer_name":"[TEST] KH P5"}', '[]'))->>'id' as bk \gset
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f5a03';
do $$ begin
  assert (select count(*) = 0 from bookings), 'locked staff reads bookings';
  assert (select count(*) = 0 from organization_members), 'locked staff reads members';
  begin perform public.save_booking(current_setting('t.org')::uuid, '{"transport_type":"Domestic","customer_name":"x"}', '[]'); raise exception 'locked staff saved';
  exception when others then if sqlerrm = 'locked staff saved' then raise; end if; end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f5a01';
select public.set_member_disabled(:'org_a', '00000000-0000-0000-0000-0000000f5a03', false);
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f5a03';
do $$ begin assert (select count(*) = 1 from bookings), 'unlocked staff reads again'; end $$;
\echo ✓ 3. tạm khoá: mất quyền ngay (không đọc, không lưu); mở khoá: có lại

-- Another organization's owner manages nothing here
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f5b01';
do $$ begin
  begin perform public.set_member_disabled(current_setting('t.org')::uuid, '00000000-0000-0000-0000-0000000f5a03', true); raise exception 'other org';
  exception when insufficient_privilege then null; end;
end $$;
\echo ✓ 4. chủ tổ chức khác không quản lý được thành viên

-- Logo: owner only, image data URL only
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f5a01';
update organizations set print_logo = 'data:image/png;base64,iVBORw0KGgo=' where id = :'org_a';
do $$ begin
  assert (select print_logo like 'data:image/png;base64,%' from organizations where id = current_setting('t.org')::uuid), 'logo saved';
  begin update organizations set print_logo = 'javascript:alert(1)' where id = current_setting('t.org')::uuid; raise exception 'bad logo';
  exception when check_violation then null; end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000f5a03';
update organizations set print_logo = null where id = :'org_a';
reset role;
do $$ begin
  assert (select print_logo is not null from organizations where id = current_setting('t.org')::uuid), 'staff removed logo';
  assert not has_function_privilege('anon', 'public.add_member(uuid,text,text)', 'EXECUTE'), 'anon';
  assert not has_function_privilege('authenticated', 'public.member_guard(uuid,uuid,text)', 'EXECUTE'), 'guard';
end $$;
\echo ✓ 5. logo: chỉ chủ lưu, chỉ nhận ảnh; anon / hàm bên trong bị chặn

rollback;
\echo ALL PHASE 5 DATABASE TESTS PASSED
