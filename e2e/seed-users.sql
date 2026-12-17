-- Extra TEST users for e2e/reminders.mjs (local test DB only): a staff member and a viewer in the test org.
insert into auth.users (id, email) values
  ('22222222-2222-2222-2222-222222222222', 'staff@test.local'),
  ('33333333-3333-3333-3333-333333333333', 'viewer@test.local')
on conflict (id) do nothing;
insert into public.profiles (id, email, full_name) values
  ('22222222-2222-2222-2222-222222222222', 'staff@test.local', 'Nhân viên (test)'),
  ('33333333-3333-3333-3333-333333333333', 'viewer@test.local', 'Chỉ xem (test)')
on conflict (id) do update set full_name = excluded.full_name;
insert into public.organization_members (org_id, user_id, role)
select m.org_id, x.id, x.role from public.organization_members m,
  (values ('22222222-2222-2222-2222-222222222222'::uuid, 'staff'), ('33333333-3333-3333-3333-333333333333'::uuid, 'viewer')) x(id, role)
where m.user_id = '11111111-1111-1111-1111-111111111111'
on conflict do nothing;
