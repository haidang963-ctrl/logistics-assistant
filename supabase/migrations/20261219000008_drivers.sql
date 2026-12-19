-- =====================================================================
-- Gói 2D (Dang duyệt 19/12/2026 00:48, docs/GOI-1-VA-GOI-2.md): danh sách Tài xế.
-- * public.drivers: tên, SĐT, biển số, nhà vận tải (theo tên + liên kết nếu có trong danh sách nhà vận tải).
-- * Chọn tài xế trong app tự điền SĐT + biển số (app only). Bookings / containers / trips are NOT changed:
--   they keep storing the driver as text, exactly as before.
-- * Same rules as the other master lists: read = any member; add/edit = owner/admin/staff; no anonymous access.
--   Nobody deletes a driver (untick "Đang sử dụng" instead), so there is no DELETE grant.
-- Rollback: supabase/rollback/20261219000008_drivers_down.sql
-- =====================================================================
begin;

create table public.drivers (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  name          text not null check (btrim(name) <> '' and char_length(name) <= 100),
  phone         text check (phone is null or char_length(phone) <= 30),
  truck_plate   text check (truck_plate is null or char_length(truck_plate) <= 20),
  supplier_id   uuid references public.suppliers(id) on delete set null,
  supplier_name text check (supplier_name is null or char_length(supplier_name) <= 200),
  notes         text,
  active        boolean not null default true,
  version       integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) default auth.uid(),
  updated_by    uuid references public.profiles(id) default auth.uid()
);
-- one driver per name + phone in an organization (two drivers may share a name)
create unique index drivers_org_name_phone_uq on public.drivers (org_id, lower(btrim(name)), coalesce(btrim(phone), ''));
create index drivers_org_idx on public.drivers (org_id, active);

-- Plate in capitals; supplier link must stay inside the organization (filled from the name when it matches)
create function public.drivers_before_write() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.org_id := old.org_id; new.created_at := old.created_at; new.created_by := old.created_by;
  end if;
  new.name := btrim(new.name);
  new.phone := nullif(btrim(new.phone), '');
  new.truck_plate := nullif(upper(btrim(new.truck_plate)), '');
  new.supplier_name := nullif(btrim(new.supplier_name), '');
  new.supplier_id := (select s.id from suppliers s where s.org_id = new.org_id
                      and lower(btrim(s.name)) = lower(new.supplier_name) limit 1);
  return new;
end $$;
create trigger drivers_before_write before insert or update on public.drivers
for each row execute function public.drivers_before_write();
create trigger drivers_touch before update on public.drivers for each row execute function public.touch_row();
create trigger drivers_audit after insert or update or delete on public.drivers for each row execute function public.audit_changes();
revoke execute on function public.drivers_before_write() from public, anon, authenticated;

alter table public.drivers enable row level security;
create policy drivers_read on public.drivers for select to authenticated using (public.is_member(org_id));
create policy drivers_insert on public.drivers for insert to authenticated with check (public.can_edit(org_id));
create policy drivers_update on public.drivers for update to authenticated
  using (public.can_edit(org_id)) with check (public.can_edit(org_id));
revoke all on public.drivers from public, anon, authenticated;
grant select, insert, update on public.drivers to authenticated;

commit;
