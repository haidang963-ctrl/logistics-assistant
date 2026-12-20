-- Rollback of 20261220000015_members_logo.sql. Puts back the Phase 1 member rules.
-- NOTE: removes the "tạm khoá" flags (locked members get access again) and the quote logo.
begin;
drop function if exists public.set_member_disabled(uuid, uuid, boolean);
drop function if exists public.set_member_role(uuid, uuid, text);
drop function if exists public.add_member(uuid, text, text);
drop function if exists public.member_guard(uuid, uuid, text);

create or replace function public.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from organization_members where org_id = p_org and user_id = auth.uid())
$$;
create or replace function public.has_role(p_org uuid, p_roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from organization_members
                 where org_id = p_org and user_id = auth.uid() and role = any(p_roles))
$$;

grant insert, update, delete on public.organization_members to authenticated;
create policy members_admin on public.organization_members for all to authenticated
  using (public.is_admin(org_id)) with check (public.is_admin(org_id));

alter table public.organizations drop column if exists print_logo;
alter table public.organization_members drop column if exists disabled;
commit;
