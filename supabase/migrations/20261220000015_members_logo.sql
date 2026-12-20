-- Phase 5 (docs/DE-XUAT-PHASE4-5-PRODUCTION.md, approved 19/12/2026): thành viên + logo báo giá.
--   * organization_members.disabled ("tạm khoá"): a locked member keeps the row (history stays) but has no access:
--     is_member() / has_role() ignore locked rows, so every existing rule (RLS, functions) locks them out at once.
--   * Members are changed ONLY through 3 functions (the old "admin can write the table" policy is replaced):
--       add_member(org, email, role)  – person must have signed in once (invited in Supabase → Authentication)
--       set_member_role(org, user, role)
--       set_member_disabled(org, user, locked)
--     Rules: owner or admin only; only the OWNER can give or take "Quản trị" or touch an admin; nobody changes or
--     locks the owner or themselves; the owner role is never given here.
--   * organizations.print_logo: logo on the printed quote (small image as data URL, max ~300 KB), owner sets it
--     (existing org_update policy).
-- Reports and the activity log read existing tables (no database change). Rollback: 20261220000015_members_logo_down.sql
begin;

alter table public.organization_members add column if not exists disabled boolean not null default false;
alter table public.organizations add column if not exists print_logo text
  constraint organizations_print_logo_ok check (print_logo is null or (char_length(print_logo) <= 400000 and print_logo ~ '^data:image/(png|jpeg|webp);base64,'));

create or replace function public.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from organization_members where org_id = p_org and user_id = auth.uid() and not disabled)
$$;

create or replace function public.has_role(p_org uuid, p_roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from organization_members
                 where org_id = p_org and user_id = auth.uid() and role = any(p_roles) and not disabled)
$$;

-- Members: read for members, write only through the functions below
drop policy if exists members_admin on public.organization_members;
revoke insert, update, delete on public.organization_members from authenticated;

create function public.member_guard(p_org uuid, p_user uuid, p_new_role text) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_me text;
  v_target text;
begin
  select role into v_me from organization_members where org_id = p_org and user_id = auth.uid() and not disabled;
  if v_me is null or v_me not in ('owner', 'admin') then
    raise exception 'Chỉ chủ tổ chức hoặc quản trị viên được quản lý thành viên.' using errcode = '42501';
  end if;
  if p_user = auth.uid() then
    raise exception 'Không tự đổi vai trò hoặc tự khoá chính mình.' using errcode = '42501';
  end if;
  select role into v_target from organization_members where org_id = p_org and user_id = p_user;
  if v_target = 'owner' then
    raise exception 'Không đổi hoặc khoá chủ tổ chức.' using errcode = '42501';
  end if;
  if p_new_role is not null and p_new_role not in ('admin', 'staff', 'viewer') then
    raise exception 'Vai trò không hợp lệ.' using errcode = '22023';
  end if;
  if v_me <> 'owner' and (v_target = 'admin' or p_new_role = 'admin') then
    raise exception 'Chỉ chủ tổ chức được cấp hoặc đổi vai trò Quản trị.' using errcode = '42501';
  end if;
  return v_target;
end $$;
revoke execute on function public.member_guard(uuid, uuid, text) from public, anon, authenticated;

create function public.add_member(p_org uuid, p_email text, p_role text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  select id into v_user from profiles where lower(email) = lower(btrim(p_email));
  if v_user is null then
    raise exception 'Chưa có tài khoản với email này. Hãy mời trong Supabase (Authentication → Invite user) và chờ người đó đăng nhập lần đầu.'
      using errcode = '22023';
  end if;
  if exists (select 1 from organization_members where org_id = p_org and user_id = v_user) then
    raise exception 'Người này đã là thành viên.' using errcode = '23505';
  end if;
  perform public.member_guard(p_org, v_user, coalesce(p_role, 'staff'));
  insert into organization_members (org_id, user_id, role) values (p_org, v_user, coalesce(p_role, 'staff'));
  return v_user;
end $$;

create function public.set_member_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.member_guard(p_org, p_user, p_role) is null then
    raise exception 'Không tìm thấy thành viên.' using errcode = '22023';
  end if;
  update organization_members set role = p_role where org_id = p_org and user_id = p_user;
end $$;

create function public.set_member_disabled(p_org uuid, p_user uuid, p_disabled boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.member_guard(p_org, p_user, null) is null then
    raise exception 'Không tìm thấy thành viên.' using errcode = '22023';
  end if;
  update organization_members set disabled = coalesce(p_disabled, false) where org_id = p_org and user_id = p_user;
end $$;

revoke execute on function public.add_member(uuid, text, text) from public, anon;
revoke execute on function public.set_member_role(uuid, uuid, text) from public, anon;
revoke execute on function public.set_member_disabled(uuid, uuid, boolean) from public, anon;
grant execute on function public.add_member(uuid, text, text) to authenticated;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.set_member_disabled(uuid, uuid, boolean) to authenticated;

commit;
