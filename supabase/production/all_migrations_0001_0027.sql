-- TẤT CẢ migration 0001 → 0027 trong MỘT file, chỉ dùng cho database MỚI (Production).
-- Tạo tự động từ supabase/migrations (kiểm tra trong supabase/tests/run_db_tests.sh). Không sửa tay.
-- Không chạy trên DEV (DEV đã có) và không chạy trên HUESA SMART FARM.

-- ===== 20261217000001_foundation.sql =====
-- =====================================================================
-- Logistics Assistant v1.1 — Phase 0 foundation schema
-- All timestamps are timestamptz (stored in UTC). The UI displays Asia/Ho_Chi_Minh.
-- Every business table carries org_id and is protected by Row Level Security.
-- Rollback: see supabase/rollback/20261217000001_foundation_down.sql
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Organizations, profiles, members --------------------------------

create table public.organizations (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text,
  full_name  text,
  created_at timestamptz not null default now()
);

create table public.organization_members (
  org_id     uuid not null references public.organizations(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  -- owner/admin: everything incl. backup & restore; staff: day-to-day edits; viewer: read only
  role       text not null default 'staff' check (role in ('owner','admin','staff','viewer')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index on public.organization_members (user_id);

-- Create a profile automatically for every new auth user
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------- Access helpers (used by RLS) ---------------------------------

create function public.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from organization_members where org_id = p_org and user_id = auth.uid())
$$;

create function public.has_role(p_org uuid, p_roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from organization_members
                 where org_id = p_org and user_id = auth.uid() and role = any(p_roles))
$$;

create function public.can_edit(p_org uuid) returns boolean
language sql stable as $$ select public.has_role(p_org, array['owner','admin','staff']) $$;

create function public.is_admin(p_org uuid) returns boolean
language sql stable as $$ select public.has_role(p_org, array['owner','admin']) $$;

-- Generic updated_at / updated_by / version maintenance
create function public.touch_row() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  if tg_op = 'UPDATE' then new.version := old.version + 1; end if;
  return new;
end $$;

-- ---------- Master data ---------------------------------------------------

create table public.customers (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  name       text not null check (btrim(name) <> ''),
  phone      text,
  email      text,
  address    text,
  tax_code   text,
  notes      text,
  active     boolean not null default true,
  version    integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) default auth.uid(),
  updated_by uuid references public.profiles(id) default auth.uid()
);
create unique index customers_org_name_uq on public.customers (org_id, lower(btrim(name)));

create table public.suppliers (like public.customers including defaults including constraints);
alter table public.suppliers add primary key (id),
  add foreign key (org_id) references public.organizations(id) on delete cascade,
  add foreign key (created_by) references public.profiles(id),
  add foreign key (updated_by) references public.profiles(id);
create unique index suppliers_org_name_uq on public.suppliers (org_id, lower(btrim(name)));

create table public.locations (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  name       text not null check (btrim(name) <> ''),
  address    text,
  notes      text,
  active     boolean not null default true,
  version    integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) default auth.uid(),
  updated_by uuid references public.profiles(id) default auth.uid()
);
create unique index locations_org_name_uq on public.locations (org_id, lower(btrim(name)));

create table public.vehicle_types (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  name       text not null check (btrim(name) <> ''),
  notes      text,
  active     boolean not null default true,
  version    integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) default auth.uid(),
  updated_by uuid references public.profiles(id) default auth.uid()
);
create unique index vehicle_types_org_name_uq on public.vehicle_types (org_id, lower(btrim(name)));

-- ---------- Bookings ------------------------------------------------------

create table public.booking_counters (
  org_id uuid not null references public.organizations(id) on delete cascade,
  period text not null,          -- YYMM in Vietnam time
  last_no integer not null default 0,
  primary key (org_id, period)
);

-- Text columns keep what the user typed (so a value can be used without saving it to
-- master data, and history stays readable). The *_id columns link to master data when known.
create table public.bookings (
  id                    uuid primary key default gen_random_uuid(),
  org_id                uuid not null references public.organizations(id) on delete cascade,
  booking_code          text not null,
  booking_date          date not null default (now() at time zone 'Asia/Ho_Chi_Minh')::date,
  transport_type        text not null check (transport_type in ('Import','Export','Domestic')),
  customer_id           uuid references public.customers(id) on delete set null,
  customer_name         text not null check (btrim(customer_name) <> ''),
  pickup_location_id    uuid references public.locations(id) on delete set null,
  pickup_location       text,
  delivery_location_id  uuid references public.locations(id) on delete set null,
  delivery_location     text,
  transport_at          timestamptz,
  vehicle_type_id       uuid references public.vehicle_types(id) on delete set null,
  vehicle_type          text,
  unit_count            integer not null default 1 check (unit_count >= 0),
  supplier_id           uuid references public.suppliers(id) on delete set null,
  supplier_name         text,
  status                text not null default 'New'
                        check (status in ('New','Pending','Confirmed','Dispatched','In Transit','Delivered','Completed','Cancelled')),
  special_instructions  text,
  internal_notes        text,
  version               integer not null default 1,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references public.profiles(id) default auth.uid(),
  updated_by            uuid references public.profiles(id) default auth.uid(),
  unique (org_id, booking_code)
);
create index on public.bookings (org_id, booking_date desc);
create index on public.bookings (org_id, status);
create index on public.bookings (org_id, transport_at);
create index on public.bookings (org_id, updated_at desc);
create index on public.bookings (org_id, lower(customer_name));

-- Booking code: BK-YYMM-0001 (per organization, per month, Vietnam time)
create function public.assign_booking_code() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_period text; v_no integer;
begin
  if new.booking_code is null or btrim(new.booking_code) = '' then
    v_period := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYMM');
    insert into booking_counters (org_id, period, last_no) values (new.org_id, v_period, 1)
    on conflict (org_id, period) do update set last_no = booking_counters.last_no + 1
    returning last_no into v_no;
    new.booking_code := 'BK-' || v_period || '-' || lpad(v_no::text, 4, '0');
  end if;
  return new;
end $$;

create trigger bookings_code before insert on public.bookings
for each row execute function public.assign_booking_code();

create table public.booking_units (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations(id) on delete cascade,
  booking_id       uuid not null references public.bookings(id) on delete cascade,
  seq              integer not null default 1,
  vehicle_type_id  uuid references public.vehicle_types(id) on delete set null,
  vehicle_type     text,
  driver_name      text,
  driver_phone     text,
  truck_plate      text,
  trailer_plate    text,
  container_no     text,
  seal_no          text,
  pickup_at        timestamptz,
  delivery_at      timestamptz,
  status           text not null default 'New'
                   check (status in ('New','Pending','Confirmed','Dispatched','In Transit','Delivered','Completed','Cancelled')),
  notes            text,
  version          integer not null default 1,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  created_by       uuid references public.profiles(id) default auth.uid(),
  updated_by       uuid references public.profiles(id) default auth.uid()
);
create index on public.booking_units (booking_id, seq);
create index on public.booking_units (org_id, pickup_at);

-- Units must belong to the same organization as their booking
create function public.check_unit_org() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.bookings b where b.id = new.booking_id and b.org_id = new.org_id) then
    raise exception 'Booking unit organization mismatch';
  end if;
  return new;
end $$;
create trigger booking_units_org before insert or update on public.booking_units
for each row execute function public.check_unit_org();

-- ---------- Attachments, reminders ----------------------------------------

create table public.attachments (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  booking_id    uuid references public.bookings(id) on delete cascade,
  file_name     text not null,
  storage_path  text not null unique,      -- path inside the private "attachments" bucket
  mime_type     text,
  size_bytes    bigint,
  created_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) default auth.uid()
);
create index on public.attachments (booking_id);

create table public.reminders (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  booking_id  uuid references public.bookings(id) on delete cascade,
  title       text not null,
  due_at      timestamptz,
  done        boolean not null default false,
  notes       text,
  assigned_to uuid references public.profiles(id),
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) default auth.uid(),
  updated_by  uuid references public.profiles(id) default auth.uid()
);
create index on public.reminders (org_id, done, due_at);

-- ---------- Quotations (versioned: a change inserts a new version row) ------

create table public.supplier_rates (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references public.organizations(id) on delete cascade,
  rate_group_id        uuid not null default gen_random_uuid(), -- same for all versions of one rate
  version_no           integer not null default 1,
  is_current           boolean not null default true,
  supplier_id          uuid references public.suppliers(id) on delete set null,
  supplier_name        text not null,
  route_from           text,
  route_to             text,
  vehicle_type         text,
  currency             text not null default 'VND',
  base_price           numeric(16,2) not null default 0,
  free_waiting_hours   numeric(8,2),
  waiting_charge       numeric(16,2),
  loading_charge       numeric(16,2),
  inspection_charge    numeric(16,2),
  other_surcharges     numeric(16,2),
  vat_percent          numeric(5,2),
  conditions           text,
  effective_date       date,
  expiry_date          date,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  created_by           uuid references public.profiles(id) default auth.uid(),
  unique (rate_group_id, version_no)
);

create table public.customer_rates (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  rate_group_id   uuid not null default gen_random_uuid(),
  version_no      integer not null default 1,
  is_current      boolean not null default true,
  customer_id     uuid references public.customers(id) on delete set null,
  customer_name   text not null,
  route_from      text,
  route_to        text,
  vehicle_type    text,
  currency        text not null default 'VND',
  selling_price   numeric(16,2) not null default 0,
  conditions      text,
  effective_date  date,
  expiry_date     date,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references public.profiles(id) default auth.uid(),
  unique (rate_group_id, version_no)
);

-- ---------- Export templates, export history, audit log ---------------------

create table public.export_templates (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  name       text not null,
  dataset    text not null,
  columns    jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) default auth.uid()
);

create table public.export_history (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  user_id      uuid references public.profiles(id) default auth.uid(),
  file_name    text not null,
  file_type    text not null,              -- xlsx / zip
  scope        text not null,              -- e.g. full_backup, bookings_filtered, one_booking
  scope_detail jsonb,
  record_count integer,
  status       text not null check (status in ('success','failed')),
  error        text,
  created_at   timestamptz not null default now()
);
create index on public.export_history (org_id, created_at desc);

create table public.audit_logs (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references public.organizations(id) on delete cascade,
  table_name  text not null,
  record_id   uuid not null,
  booking_id  uuid,                         -- set for bookings and booking_units (booking history)
  action      text not null check (action in ('INSERT','UPDATE','DELETE','RESTORE')),
  field       text,
  old_value   text,
  new_value   text,
  changed_by  uuid references public.profiles(id),
  changed_at  timestamptz not null default now()
);
create index on public.audit_logs (booking_id, changed_at desc);
create index on public.audit_logs (org_id, changed_at desc);

-- Field-level audit trigger: one row per changed field. Rows cannot be edited by users.
create function public.audit_changes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) else '{}'::jsonb end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) else '{}'::jsonb end;
  v_row jsonb := case when tg_op = 'DELETE' then v_old else v_new end;
  v_booking uuid;
  k text;
  skip text[] := array['id','org_id','version','created_at','updated_at','created_by','updated_by'];
begin
  v_booking := case tg_table_name
                 when 'bookings' then (v_row->>'id')::uuid
                 when 'booking_units' then (v_row->>'booking_id')::uuid
               end;
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if k <> all(skip) and (v_old->k) is distinct from (v_new->k) then
        insert into audit_logs (org_id, table_name, record_id, booking_id, action, field, old_value, new_value, changed_by)
        values ((v_row->>'org_id')::uuid, tg_table_name, (v_row->>'id')::uuid, v_booking, 'UPDATE', k,
                v_old->>k, v_new->>k, auth.uid());
      end if;
    end loop;
  else
    insert into audit_logs (org_id, table_name, record_id, booking_id, action, field, old_value, new_value, changed_by)
    values ((v_row->>'org_id')::uuid, tg_table_name, (v_row->>'id')::uuid, v_booking, tg_op,
            null, case when tg_op = 'DELETE' then v_old::text end, null, auth.uid());
  end if;
  return null;
end $$;

-- ---------- Triggers ------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['customers','suppliers','locations','vehicle_types','bookings','booking_units','reminders'] loop
    execute format('create trigger %1$s_touch before update on public.%1$s for each row execute function public.touch_row()', t);
  end loop;
  foreach t in array array['customers','suppliers','locations','vehicle_types','bookings','booking_units',
                           'supplier_rates','customer_rates','reminders','attachments'] loop
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$s for each row execute function public.audit_changes()', t);
  end loop;
end $$;

-- ---------- Row Level Security ---------------------------------------------

alter table public.organizations        enable row level security;
alter table public.profiles             enable row level security;
alter table public.organization_members enable row level security;
alter table public.booking_counters     enable row level security;

create policy org_read on public.organizations for select to authenticated using (public.is_member(id));
create policy org_update on public.organizations for update to authenticated
  using (public.has_role(id, array['owner'])) with check (public.has_role(id, array['owner']));

create policy profile_read on public.profiles for select to authenticated using (
  id = auth.uid() or exists (
    select 1 from public.organization_members m
    where m.user_id = profiles.id and public.is_member(m.org_id)));
create policy profile_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy members_read on public.organization_members for select to authenticated using (public.is_member(org_id));
create policy members_admin on public.organization_members for all to authenticated
  using (public.is_admin(org_id)) with check (public.is_admin(org_id));
-- booking_counters: no policies -> only the security-definer trigger touches it.

do $$
declare t text;
begin
  -- Read: any member. Write: owner/admin/staff.
  foreach t in array array['customers','suppliers','locations','vehicle_types','bookings','booking_units',
                           'attachments','reminders','supplier_rates','customer_rates','export_templates'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %1$s_read on public.%1$I for select to authenticated using (public.is_member(org_id))', t);
    execute format('create policy %1$s_insert on public.%1$I for insert to authenticated with check (public.can_edit(org_id))', t);
    execute format('create policy %1$s_update on public.%1$I for update to authenticated using (public.can_edit(org_id)) with check (public.can_edit(org_id))', t);
    execute format('create policy %1$s_delete on public.%1$I for delete to authenticated using (public.can_edit(org_id))', t);
  end loop;
end $$;

-- Export history: members can read and add their own entries; nobody edits or deletes.
alter table public.export_history enable row level security;
create policy export_history_read on public.export_history for select to authenticated using (public.is_member(org_id));
create policy export_history_insert on public.export_history for insert to authenticated
  with check (public.is_member(org_id) and user_id = auth.uid());

-- Audit log: read-only for members; written only by the security-definer trigger.
alter table public.audit_logs enable row level security;
create policy audit_read on public.audit_logs for select to authenticated using (public.is_member(org_id));

-- Nothing is available to anonymous visitors.
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;
revoke all on public.audit_logs from authenticated;
grant select on public.audit_logs to authenticated;
revoke all on public.booking_counters from authenticated;

-- ---------- First-time setup (run from the SQL editor only) ----------------

-- select public.bootstrap_organization('Công ty ABC', 'you@example.com');
create function public.bootstrap_organization(p_name text, p_owner_email text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_user uuid;
begin
  select id into v_user from auth.users where lower(email) = lower(p_owner_email);
  if v_user is null then raise exception 'No auth user with email %', p_owner_email; end if;
  insert into profiles (id, email) values (v_user, p_owner_email) on conflict (id) do nothing;
  insert into organizations (name) values (p_name) returning id into v_org;
  insert into organization_members (org_id, user_id, role) values (v_org, v_user, 'owner');
  return v_org;
end $$;
revoke execute on function public.bootstrap_organization(text, text) from public, anon, authenticated;

-- ===== 20261217000002_booking_save.sql =====
-- =====================================================================
-- Phase 1: save a booking and its units in ONE transaction.
-- * Runs as the calling user (security invoker), so RLS still applies.
-- * Optimistic locking (errcode PT409 -> HTTP 409; NOT 40001, which PostgREST retries): if someone else saved
--   in the meantime the whole save is rejected (nothing is overwritten silently).
-- * Master data links (*_id) are resolved from the typed names. New names are added to
--   master data only when the caller asks for it (p_new_master).
-- Rollback: see supabase/rollback/20261217000002_booking_save_down.sql
-- =====================================================================

create function public.resolve_master(p_org uuid, p_kind text, p_name text) returns uuid
language plpgsql stable as $$
declare v uuid;
begin
  if p_name is null or btrim(p_name) = '' then return null; end if;
  execute format('select id from public.%I where org_id = $1 and lower(btrim(name)) = lower(btrim($2))',
                 case p_kind when 'customer' then 'customers' when 'supplier' then 'suppliers'
                             when 'location' then 'locations' when 'vehicle_type' then 'vehicle_types' end)
    into v using p_org, p_name;
  return v;
end $$;

create function public.save_booking(
  p_org uuid,
  p_booking jsonb,           -- booking fields; include "id" and "version" when editing
  p_units jsonb default '[]'::jsonb,   -- full list of units; existing ones carry "id" and "version"
  p_new_master jsonb default '[]'::jsonb -- [{ "kind": "customer|supplier|location|vehicle_type", "name": "..." }]
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid := nullif(p_booking->>'id', '')::uuid;
  v_ver integer := (p_booking->>'version')::integer;
  v_row bookings;
  m jsonb;
  u jsonb;
  v_keep uuid[] := '{}';
  v_seq integer := 0;
  v_uid uuid;
  v_n integer;
  t text;
begin
  if not public.can_edit(p_org) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;

  -- 1. Optional: add new names to master data
  for m in select * from jsonb_array_elements(coalesce(p_new_master, '[]'::jsonb)) loop
    t := case m->>'kind' when 'customer' then 'customers' when 'supplier' then 'suppliers'
                         when 'location' then 'locations' when 'vehicle_type' then 'vehicle_types' end;
    if t is not null and btrim(coalesce(m->>'name', '')) <> '' then
      execute format('insert into public.%I (org_id, name) values ($1, btrim($2)) on conflict do nothing', t)
        using p_org, m->>'name';
    end if;
  end loop;

  -- 2. Insert or update the booking
  if v_id is null then
    insert into bookings (org_id, booking_code, booking_date, transport_type,
      customer_name, pickup_location, delivery_location, transport_at, vehicle_type, unit_count,
      supplier_name, status, special_instructions, internal_notes)
    values (p_org, null,
      coalesce((p_booking->>'booking_date')::date, (now() at time zone 'Asia/Ho_Chi_Minh')::date),
      p_booking->>'transport_type',
      btrim(p_booking->>'customer_name'),
      nullif(btrim(p_booking->>'pickup_location'), ''),
      nullif(btrim(p_booking->>'delivery_location'), ''),
      (p_booking->>'transport_at')::timestamptz,
      nullif(btrim(p_booking->>'vehicle_type'), ''),
      coalesce((p_booking->>'unit_count')::integer, jsonb_array_length(p_units), 1),
      nullif(btrim(p_booking->>'supplier_name'), ''),
      coalesce(p_booking->>'status', 'New'),
      nullif(p_booking->>'special_instructions', ''),
      nullif(p_booking->>'internal_notes', ''))
    returning * into v_row;
  else
    update bookings set
      booking_date         = (p_booking->>'booking_date')::date,
      transport_type       = p_booking->>'transport_type',
      customer_name        = btrim(p_booking->>'customer_name'),
      pickup_location      = nullif(btrim(p_booking->>'pickup_location'), ''),
      delivery_location    = nullif(btrim(p_booking->>'delivery_location'), ''),
      transport_at         = (p_booking->>'transport_at')::timestamptz,
      vehicle_type         = nullif(btrim(p_booking->>'vehicle_type'), ''),
      unit_count           = coalesce((p_booking->>'unit_count')::integer, 0),
      supplier_name        = nullif(btrim(p_booking->>'supplier_name'), ''),
      status               = p_booking->>'status',
      special_instructions = nullif(p_booking->>'special_instructions', ''),
      internal_notes       = nullif(p_booking->>'internal_notes', '')
    where id = v_id and org_id = p_org and version = v_ver
    returning * into v_row;
    if not found then
      raise exception 'CONFLICT: Booking đã được người khác cập nhật hoặc không còn tồn tại. Hãy tải lại trang.'
        using errcode = 'PT409';
    end if;
  end if;

  -- 3. Link master data by name (only writes when the link actually changes)
  update bookings b set
    customer_id          = public.resolve_master(p_org, 'customer', b.customer_name),
    supplier_id          = public.resolve_master(p_org, 'supplier', b.supplier_name),
    pickup_location_id   = public.resolve_master(p_org, 'location', b.pickup_location),
    delivery_location_id = public.resolve_master(p_org, 'location', b.delivery_location),
    vehicle_type_id      = public.resolve_master(p_org, 'vehicle_type', b.vehicle_type)
  where b.id = v_row.id and (
    b.customer_id          is distinct from public.resolve_master(p_org, 'customer', b.customer_name) or
    b.supplier_id          is distinct from public.resolve_master(p_org, 'supplier', b.supplier_name) or
    b.pickup_location_id   is distinct from public.resolve_master(p_org, 'location', b.pickup_location) or
    b.delivery_location_id is distinct from public.resolve_master(p_org, 'location', b.delivery_location) or
    b.vehicle_type_id      is distinct from public.resolve_master(p_org, 'vehicle_type', b.vehicle_type));

  -- 4. Units: update existing (version-checked), insert new, delete removed
  for u in select * from jsonb_array_elements(coalesce(p_units, '[]'::jsonb)) loop
    v_seq := v_seq + 1;
    v_uid := nullif(u->>'id', '')::uuid;
    if v_uid is null then
      insert into booking_units (org_id, booking_id, seq, vehicle_type, vehicle_type_id, driver_name, driver_phone,
        truck_plate, trailer_plate, container_no, seal_no, pickup_at, delivery_at, status, notes)
      values (p_org, v_row.id, v_seq,
        nullif(btrim(u->>'vehicle_type'), ''), public.resolve_master(p_org, 'vehicle_type', u->>'vehicle_type'),
        nullif(btrim(u->>'driver_name'), ''), nullif(btrim(u->>'driver_phone'), ''),
        nullif(upper(btrim(u->>'truck_plate')), ''), nullif(upper(btrim(u->>'trailer_plate')), ''),
        nullif(upper(btrim(u->>'container_no')), ''), nullif(upper(btrim(u->>'seal_no')), ''),
        (u->>'pickup_at')::timestamptz, (u->>'delivery_at')::timestamptz,
        coalesce(nullif(u->>'status', ''), 'New'), nullif(u->>'notes', ''))
      returning id into v_uid;
    else
      -- Version check first so a stale form cannot overwrite a newer dispatch update
      perform 1 from booking_units where id = v_uid and booking_id = v_row.id and version = (u->>'version')::integer;
      if not found then
        raise exception 'CONFLICT: Một xe/container của booking này vừa được cập nhật ở nơi khác. Hãy tải lại trang.'
          using errcode = 'PT409';
      end if;
      update booking_units x set
        seq = v_seq,
        vehicle_type = nullif(btrim(u->>'vehicle_type'), ''),
        vehicle_type_id = public.resolve_master(p_org, 'vehicle_type', u->>'vehicle_type'),
        driver_name = nullif(btrim(u->>'driver_name'), ''),
        driver_phone = nullif(btrim(u->>'driver_phone'), ''),
        truck_plate = nullif(upper(btrim(u->>'truck_plate')), ''),
        trailer_plate = nullif(upper(btrim(u->>'trailer_plate')), ''),
        container_no = nullif(upper(btrim(u->>'container_no')), ''),
        seal_no = nullif(upper(btrim(u->>'seal_no')), ''),
        pickup_at = (u->>'pickup_at')::timestamptz,
        delivery_at = (u->>'delivery_at')::timestamptz,
        status = coalesce(nullif(u->>'status', ''), 'New'),
        notes = nullif(u->>'notes', '')
      where x.id = v_uid and (
        x.seq, x.vehicle_type, x.driver_name, x.driver_phone, x.truck_plate, x.trailer_plate, x.container_no,
        x.seal_no, x.pickup_at, x.delivery_at, x.status, x.notes
      ) is distinct from (
        v_seq, nullif(btrim(u->>'vehicle_type'), ''), nullif(btrim(u->>'driver_name'), ''),
        nullif(btrim(u->>'driver_phone'), ''), nullif(upper(btrim(u->>'truck_plate')), ''),
        nullif(upper(btrim(u->>'trailer_plate')), ''), nullif(upper(btrim(u->>'container_no')), ''),
        nullif(upper(btrim(u->>'seal_no')), ''), (u->>'pickup_at')::timestamptz, (u->>'delivery_at')::timestamptz,
        coalesce(nullif(u->>'status', ''), 'New'), nullif(u->>'notes', ''));
    end if;
    v_keep := v_keep || v_uid;
  end loop;

  delete from booking_units where booking_id = v_row.id and id <> all(v_keep);

  select * into v_row from bookings where id = v_row.id;
  return to_jsonb(v_row);
end $$;

revoke execute on function public.save_booking(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_booking(uuid, jsonb, jsonb, jsonb) to authenticated;
revoke execute on function public.resolve_master(uuid, text, text) from public, anon;
grant execute on function public.resolve_master(uuid, text, text) to authenticated;

-- ===== 20261218000003_reminders.sql =====
-- =====================================================================
-- Phase 2A: Nhắc việc (reminders) + hộp thông báo trong ứng dụng (notifications)
-- Design: docs/PHASE2-NHAC-VIEC.md (bản 3, duyệt 17/12/2026)
-- * Upgrades the existing (unused) public.reminders table. No Phase 1 table or row is changed.
-- * Deadline (due_at) and reminder time (remind_at) are separate. Snoozing changes remind_at ONLY.
-- * Status: open / done / cancelled. "Quá hạn" is derived (open and due_at < now()), never stored.
-- * Old reminders without a deadline keep due_at NULL ("Chưa thiết lập Deadline", derived, never overdue,
--   never notified) until someone sets one. New reminders always need a deadline.
-- * Reminders are never deleted (no DELETE policy).
-- * Notifications are created by check_my_reminders(), called by the app on open/focus/every 60 s.
--   A unique key (reminder_id, user_id, kind, trigger_at) makes repeated or concurrent checks harmless.
-- Rollback: supabase/rollback/20261218000003_reminders_down.sql
-- Runs as ONE transaction: an error anywhere changes nothing.
-- =====================================================================
begin;

-- ---------- 1. reminders: new columns ------------------------------------------

alter table public.reminders
  add column kind              text not null default 'other'
    check (kind in ('book_truck','confirm_supplier','cutoff','stuffing','container_drop',
                    'empty_return','delivery','free_time','other')),
  add column unit_id           uuid references public.booking_units(id) on delete set null,
  add column customer_id       uuid references public.customers(id) on delete set null,
  add column remind_at         timestamptz,
  add column remind_before_min integer check (remind_before_min is null or remind_before_min >= 0),
  add column source            text not null default 'manual'
    check (source in ('manual','booking_transport','unit_pickup','unit_delivery')),
  add column priority          text not null default 'normal' check (priority in ('low','normal','high')),
  add column status            text not null default 'open' check (status in ('open','done','cancelled')),
  add column snooze_count      integer not null default 0,
  add column snoozed_at        timestamptz,
  add column completed_at      timestamptz,
  add column completed_by      uuid references public.profiles(id),
  add column cancelled_at      timestamptz,
  add column cancelled_by      uuid references public.profiles(id),
  add column cancel_reason     text,
  add column unit_removed      text;   -- "Xe 3 · TSTU1234567" when that unit was removed from the booking

-- Existing rows (none expected): keep their meaning. A missing deadline stays missing:
-- it is NOT replaced by the creation date (that would wrongly make the reminder overdue).
update public.reminders set status = case when done then 'done' else 'open' end,
                            completed_at = case when done then updated_at end;
update public.reminders set remind_at = due_at;

alter table public.reminders
  add constraint reminders_title_not_blank check (btrim(title) <> ''),
  add constraint reminders_remind_needs_deadline check (due_at is not null or remind_at is null);
drop index if exists public.reminders_org_id_done_due_at_idx;
alter table public.reminders drop column done;

-- Deleting a booking must not delete its reminders
alter table public.reminders drop constraint reminders_booking_id_fkey;
alter table public.reminders add constraint reminders_booking_id_fkey
  foreign key (booking_id) references public.bookings(id) on delete set null;

create index reminders_org_status_due_idx    on public.reminders (org_id, status, due_at);
create index reminders_org_status_remind_idx on public.reminders (org_id, status, remind_at);
create index reminders_assignee_idx          on public.reminders (assigned_to, status);
create index reminders_booking_idx           on public.reminders (booking_id);
create index reminders_unit_idx              on public.reminders (unit_id);

-- ---------- 2. reminders: integrity trigger -------------------------------------
-- Runs as the calling user, so the lookups below only see rows the user may see (same organization).

create function public.reminders_before_write() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.assigned_to := coalesce(new.assigned_to, new.created_by);
    new.status := coalesce(new.status, 'open');
    new.snooze_count := 0;
    new.snoozed_at := null;
  else
    -- Fixed after creation
    new.org_id := old.org_id;
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  end if;
  -- Deadline: required for every new reminder; an old reminder without one keeps it empty until it is set,
  -- and once set it cannot be cleared again.
  if new.due_at is null and (tg_op = 'INSERT' or old.due_at is not null) then
    raise exception 'Cần nhập Deadline.' using errcode = '23514';
  end if;
  new.remind_at := coalesce(new.remind_at, new.due_at);

  -- Links must stay inside the organization (and a unit inside its booking)
  if new.unit_id is not null then
    select booking_id into new.booking_id from booking_units where id = new.unit_id and org_id = new.org_id
      and (new.booking_id is null or booking_id = new.booking_id);
    if new.booking_id is null then
      raise exception 'Xe/container không thuộc booking hoặc tổ chức này.' using errcode = '23514';
    end if;
  end if;
  if new.booking_id is not null and not exists (select 1 from bookings where id = new.booking_id and org_id = new.org_id) then
    raise exception 'Booking không thuộc tổ chức này.' using errcode = '23514';
  end if;
  if new.customer_id is not null and not exists (select 1 from customers where id = new.customer_id and org_id = new.org_id) then
    raise exception 'Khách hàng không thuộc tổ chức này.' using errcode = '23514';
  end if;
  if new.assigned_to is not null and not exists (
      select 1 from organization_members where org_id = new.org_id and user_id = new.assigned_to) then
    raise exception 'Người phụ trách không thuộc tổ chức này.' using errcode = '23514';
  end if;

  -- Who/when of completion and cancellation always come from the server, never from the client
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    new.completed_at := case when new.status = 'done' then now() end;
    new.completed_by := case when new.status = 'done' then auth.uid() end;
    new.cancelled_at := case when new.status = 'cancelled' then now() end;
    new.cancelled_by := case when new.status = 'cancelled' then auth.uid() end;
    if new.status <> 'cancelled' then new.cancel_reason := null; end if;
  else
    new.completed_at := old.completed_at;  new.completed_by := old.completed_by;
    new.cancelled_at := old.cancelled_at;  new.cancelled_by := old.cancelled_by;
  end if;
  if tg_op = 'INSERT' then
    new.unit_removed := null;
  elsif new.unit_id is not null and new.unit_id is distinct from old.unit_id then
    new.unit_removed := null;   -- linked to a unit again
  elsif current_setting('app.unit_removing', true) is distinct from 'on' then
    new.unit_removed := old.unit_removed;  -- only reminders_unit_removed() writes it
  end if;
  if tg_op = 'UPDATE' and (new.snooze_count is distinct from old.snooze_count or new.snoozed_at is distinct from old.snoozed_at)
     and current_setting('app.snoozing', true) is distinct from 'on' then
    new.snooze_count := old.snooze_count;  -- only snooze_reminder() may change these
    new.snoozed_at := old.snoozed_at;
  end if;
  return new;
end $$;

create trigger reminders_before_write before insert or update on public.reminders
for each row execute function public.reminders_before_write();

-- A unit removed from its booking: the reminder stays (now on the whole booking) but remembers which unit it
-- was for, so nobody mistakes it for a reminder about another unit. Security definer: the person editing the
-- booking may not be allowed to edit someone else's reminder, but this note must always be written.
create function public.reminders_unit_removed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.unit_removing', 'on', true);
  update reminders set unit_removed = 'Xe ' || old.seq || coalesce(' · ' || old.container_no, '')
  where unit_id = old.id;
  perform set_config('app.unit_removing', 'off', true);
  return old;
end $$;
create trigger booking_units_reminders_unit_removed before delete on public.booking_units
for each row execute function public.reminders_unit_removed();

-- ---------- 3. reminders: RLS (replace the generic Phase 0 write policies) ------

drop policy reminders_insert on public.reminders;
drop policy reminders_update on public.reminders;
drop policy reminders_delete on public.reminders;   -- nobody deletes reminders: cancel instead
-- reminders_read (any member of the organization) is kept as is.

create policy reminders_insert on public.reminders for insert to authenticated
  with check (public.can_edit(org_id));
-- owner/admin: any reminder of the org; staff: reminders they created or are assigned to; viewer: none
create policy reminders_update on public.reminders for update to authenticated
  using (public.is_admin(org_id) or (public.can_edit(org_id) and auth.uid() in (created_by, assigned_to)))
  with check (public.can_edit(org_id));
revoke delete on public.reminders from anon, authenticated;

-- ---------- 4. notifications ------------------------------------------------------

create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  reminder_id uuid not null references public.reminders(id) on delete cascade,
  kind        text not null check (kind in ('remind','overdue','assigned')),
  trigger_at  timestamptz not null,   -- remind_at / due_at / assignment time that caused it
  title       text not null,
  body        text,
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  constraint notifications_once unique (reminder_id, user_id, kind, trigger_at)
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

alter table public.notifications enable row level security;
create policy notifications_read on public.notifications for select to authenticated
  using (user_id = auth.uid() and public.is_member(org_id));
create policy notifications_mark_read on public.notifications for update to authenticated
  using (user_id = auth.uid() and public.is_member(org_id))
  with check (user_id = auth.uid() and public.is_member(org_id));
-- Users may only set read_at; rows are created by the security-definer functions below.
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------- 5. Functions -----------------------------------------------------------

create function public.reminder_kind_label(p_kind text) returns text language sql immutable as $$
  select case p_kind
    when 'book_truck' then 'Đặt xe' when 'confirm_supplier' then 'Xác nhận nhà vận tải / tài xế'
    when 'cutoff' then 'Cut-off' when 'stuffing' then 'Hạn đóng hàng' when 'container_drop' then 'Hạn hạ container'
    when 'empty_return' then 'Hạn trả container rỗng' when 'delivery' then 'Hạn giao hàng'
    when 'free_time' then 'Hết miễn phí neo container' else 'Nhắc việc' end
$$;

create function public.vn_time(p timestamptz) returns text language sql stable as $$
  select to_char(p at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI')
$$;

-- Creates the missing notifications for the CURRENT user (incl. everything that became due while the
-- app was closed) and returns counts + the notifications created by this call. Idempotent.
create function public.check_my_reminders(p_org uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_new jsonb;
begin
  if v_uid is null or not public.is_member(p_org) then
    raise exception 'Bạn không có quyền truy cập tổ chức này.' using errcode = '42501';
  end if;

  with mine as (
    select r.* from reminders r
    where r.org_id = p_org and r.status = 'open' and coalesce(r.assigned_to, r.created_by) = v_uid
  ), due as (
    -- reminder time reached (only while the deadline has not passed yet: otherwise "overdue" says it all)
    select m.id, 'remind'::text as kind, m.remind_at as trigger_at,
           'Nhắc việc: ' || m.title as title, 'Deadline ' || vn_time(m.due_at) as body
    from mine m where m.remind_at <= now() and m.due_at > now()   -- no deadline: never notified
    union all
    select m.id, 'overdue', m.due_at, 'Quá hạn: ' || m.title, 'Deadline ' || vn_time(m.due_at)
    from mine m where m.due_at <= now()
  ), ins as (
    insert into notifications (org_id, user_id, reminder_id, kind, trigger_at, title, body)
    select p_org, v_uid, d.id, d.kind, d.trigger_at, d.title, d.body from due d
    on conflict on constraint notifications_once do nothing
    returning id, reminder_id, kind, title, body, created_at
  )
  select coalesce(jsonb_agg(to_jsonb(ins) order by ins.created_at), '[]'::jsonb) into v_new from ins;

  return jsonb_build_object(
    'new', v_new,
    'unread', (select count(*) from notifications where user_id = v_uid and org_id = p_org and read_at is null),
    'overdue', (select count(*) from reminders where org_id = p_org and status = 'open' and due_at < now()
                  and coalesce(assigned_to, created_by) = v_uid)
  );
end $$;

-- Snooze: moves the reminder time only. The deadline is never touched here.
create function public.snooze_reminder(p_id uuid, p_version integer, p_until timestamptz) returns public.reminders
language plpgsql security invoker set search_path = public as $$
declare v reminders;
begin
  if p_until is null or p_until <= now() then
    raise exception 'Giờ nhắc lại phải ở tương lai.' using errcode = '22023';
  end if;
  if exists (select 1 from reminders where id = p_id and due_at is null) then
    raise exception 'Nhắc việc chưa có Deadline: hãy đặt Deadline trước khi hoãn.' using errcode = '22023';
  end if;
  perform set_config('app.snoozing', 'on', true);
  update reminders set remind_at = p_until, snooze_count = snooze_count + 1, snoozed_at = now()
  where id = p_id and version = p_version and status = 'open'
  returning * into v;
  perform set_config('app.snoozing', 'off', true);  -- note: PERFORM resets FOUND, so test the row itself
  if v.id is null then
    raise exception 'CONFLICT: Nhắc việc đã được cập nhật ở nơi khác hoặc không còn mở. Hãy tải lại.' using errcode = 'PT409';
  end if;
  return v;
end $$;

-- Complete / cancel / reopen with optimistic locking. Who and when are set by the trigger.
create function public.set_reminder_status(p_id uuid, p_version integer, p_status text, p_reason text default null)
returns public.reminders
language plpgsql security invoker set search_path = public as $$
declare v reminders;
begin
  if p_status not in ('open','done','cancelled') then
    raise exception 'Trạng thái không hợp lệ.' using errcode = '22023';
  end if;
  update reminders set status = p_status,
    cancel_reason = case when p_status = 'cancelled' then nullif(btrim(p_reason), '') end
  where id = p_id and version = p_version and status <> p_status
  returning * into v;
  if not found then
    raise exception 'CONFLICT: Nhắc việc đã được cập nhật ở nơi khác. Hãy tải lại.' using errcode = 'PT409';
  end if;
  return v;
end $$;

-- "Được giao việc" notification for the new assignee (not when you assign yourself)
create function public.reminders_notify_assignee() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.assigned_to is not null and new.assigned_to is distinct from auth.uid() and new.status = 'open'
     and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    insert into notifications (org_id, user_id, reminder_id, kind, trigger_at, title, body)
    values (new.org_id, new.assigned_to, new.id, 'assigned', new.updated_at,
            'Bạn được giao: ' || new.title, coalesce('Deadline ' || vn_time(new.due_at), 'Chưa thiết lập Deadline'))
    on conflict on constraint notifications_once do nothing;
  end if;
  return null;
end $$;

create trigger reminders_notify_assignee after insert or update of assigned_to on public.reminders
for each row execute function public.reminders_notify_assignee();

-- ---------- 6. History: reminder changes also appear in the related booking's history ------
-- Same as Phase 0 except the booking_id mapping for 'reminders'.

create or replace function public.audit_changes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) else '{}'::jsonb end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) else '{}'::jsonb end;
  v_row jsonb := case when tg_op = 'DELETE' then v_old else v_new end;
  v_booking uuid;
  k text;
  skip text[] := array['id','org_id','version','created_at','updated_at','created_by','updated_by'];
begin
  v_booking := case tg_table_name
                 when 'bookings' then (v_row->>'id')::uuid
                 when 'booking_units' then (v_row->>'booking_id')::uuid
                 when 'reminders' then (v_row->>'booking_id')::uuid
               end;
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if k <> all(skip) and (v_old->k) is distinct from (v_new->k) then
        insert into audit_logs (org_id, table_name, record_id, booking_id, action, field, old_value, new_value, changed_by)
        values ((v_row->>'org_id')::uuid, tg_table_name, (v_row->>'id')::uuid, v_booking, 'UPDATE', k,
                v_old->>k, v_new->>k, auth.uid());
      end if;
    end loop;
  else
    insert into audit_logs (org_id, table_name, record_id, booking_id, action, field, old_value, new_value, changed_by)
    values ((v_row->>'org_id')::uuid, tg_table_name, (v_row->>'id')::uuid, v_booking, tg_op,
            null, case when tg_op = 'DELETE' then v_old::text end, null, auth.uid());
  end if;
  return null;
end $$;

-- ---------- 7. Grants ----------------------------------------------------------------

revoke execute on function public.check_my_reminders(uuid) from public, anon;
grant execute on function public.check_my_reminders(uuid) to authenticated;
revoke execute on function public.snooze_reminder(uuid, integer, timestamptz) from public, anon;
grant execute on function public.snooze_reminder(uuid, integer, timestamptz) to authenticated;
revoke execute on function public.set_reminder_status(uuid, integer, text, text) from public, anon;
grant execute on function public.set_reminder_status(uuid, integer, text, text) to authenticated;
revoke execute on function public.reminders_notify_assignee() from public, anon, authenticated;
revoke execute on function public.reminders_unit_removed() from public, anon, authenticated;

commit;

-- ===== 20261218000004_revoke_truncate_anon_sequences.sql =====
-- =====================================================================
-- Phase 2A hardening (C10 + C3 of the DEV acceptance check). Grants only: no table, column, row or policy changes.
-- * TRUNCATE empties a whole table and ignores RLS. The app never uses it (PostgREST cannot send it); Supabase grants
--   it to "authenticated" by default. Revoked from anon, authenticated and PUBLIC on every table of schema public.
-- * Sequences: anonymous visitors have no business with id counters (the only one, audit_logs_id_seq, is used by the
--   security-definer history trigger, which runs as the table owner). Revoked from anon and PUBLIC.
-- * Same for objects created later by this role (default privileges), so new tables do not bring them back.
-- Business rights (SELECT / INSERT / UPDATE / DELETE as decided in Phase 1 and 2A) are NOT touched.
-- service_role and the table owner keep everything.
-- Rollback: supabase/rollback/20261218000004_revoke_truncate_anon_sequences_down.sql
-- =====================================================================
begin;

revoke truncate on all tables in schema public from anon, authenticated, public;
revoke all on all sequences in schema public from anon, public;

alter default privileges in schema public revoke truncate on tables from anon, authenticated, public;
alter default privileges in schema public revoke all on sequences from anon, public;

commit;

-- ===== 20261218000005_brotex.sql =====
-- =====================================================================
-- Brotex KCN Phước Đông (xuất nội địa bông phế): container stages, dispatch trips, anchor days.
-- Design: docs/BROTEX-THIET-KE-DA-DUYET.md (duyệt 18/12/2026).
-- * Old tables keep their structure: only optional columns are added (empty for every other customer).
-- * One new table unit_trips (lần điều xe). History is never deleted or rewritten.
-- * Anchor days are never stored: anchor_days() computes them in Asia/Ho_Chi_Minh from the two saved times.
-- Rollback: supabase/rollback/20261218000005_brotex_down.sql
-- =====================================================================

begin;

-- ---------- 1. Customers: which business flow ---------------------------------------
alter table public.customers
  add column flow text not null default 'standard' check (flow in ('standard', 'brotex_cotton'));

-- A booking follows the Brotex flow only when it is Domestic and its customer is flagged brotex_cotton.
create function public.is_brotex_booking(p_booking uuid) returns boolean
language sql stable security invoker set search_path = public as $$
  select exists (
    select 1 from public.bookings b join public.customers c on c.id = b.customer_id
    where b.id = p_booking and b.transport_type = 'Domestic' and c.flow = 'brotex_cotton')
$$;

-- ---------- 2. booking_units: container stage + real packing / delivery times ----------
alter table public.booking_units
  add column cont_stage   text check (cont_stage in ('waiting_pack', 'packed', 'waiting_co', 'waiting_delivery', 'delivered')),
  add column packed_at    timestamptz,
  add column delivered_at timestamptz,
  -- times only exist together with a stage (other customers: all three stay empty)
  add constraint booking_units_stage_times_need_stage
    check (cont_stage is not null or (packed_at is null and delivered_at is null)),
  -- Chờ đóng hàng: not packed yet. Every later stage: packing time required.
  add constraint booking_units_stage_packed
    check (cont_stage is null or (cont_stage = 'waiting_pack') = (packed_at is null)),
  -- Đã giao hàng <-> delivery time
  add constraint booking_units_stage_delivered
    check (cont_stage is null or (cont_stage = 'delivered') = (delivered_at is not null)),
  add constraint booking_units_delivered_after_packed
    check (delivered_at is null or packed_at is null or delivered_at >= packed_at);

-- Only Brotex bookings may carry a container stage (checked when the stage or its times change).
create function public.booking_units_brotex_check() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if new.cont_stage is not null and (tg_op = 'INSERT'
      or (new.cont_stage, new.packed_at, new.delivered_at) is distinct from (old.cont_stage, old.packed_at, old.delivered_at))
     and not public.is_brotex_booking(new.booking_id) then
    raise exception 'Chỉ booking nội địa của khách Brotex mới có trạng thái container.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger booking_units_brotex_check before insert or update on public.booking_units
for each row execute function public.booking_units_brotex_check();

-- ---------- 3. Dispatch trips ----------------------------------------------------------
create table public.unit_trips (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  unit_id       uuid not null references public.booking_units(id),
  booking_id    uuid not null references public.bookings(id),
  trip_no       integer not null,
  purpose       text not null check (purpose in ('pack', 'deliver')),
  trip_at       timestamptz not null,
  supplier_id   uuid references public.suppliers(id),
  supplier_name text,
  driver_name   text,
  driver_phone  text,
  truck_plate   text,
  notes         text,
  state         text not null default 'active' check (state in ('active', 'replaced', 'cancelled')),
  replaced_by   uuid references public.unit_trips(id) deferrable initially deferred,
  version       integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) default auth.uid(),
  updated_by    uuid references public.profiles(id) default auth.uid(),
  constraint unit_trips_trip_no_unique unique (unit_id, trip_no),
  constraint unit_trips_replaced_needs_link check ((state = 'replaced') = (replaced_by is not null)),
  -- one active trip per container and purpose; checked at commit so replace_trip can add the new row first
  constraint unit_trips_one_active exclude using btree (unit_id with =, purpose with =)
    where (state = 'active') deferrable initially deferred
);
create index on public.unit_trips (booking_id);
create index on public.unit_trips (org_id, trip_at);

-- Before insert: lock the container row, number the trip, fill booking / supplier links.
create function public.unit_trips_before_insert() returns trigger
language plpgsql security invoker set search_path = public as $$
declare u record;
begin
  select id, org_id, booking_id into u from public.booking_units where id = new.unit_id for update;
  if not found or u.org_id <> new.org_id then
    raise exception 'Không tìm thấy container.' using errcode = '23503';
  end if;
  if not public.is_brotex_booking(u.booking_id) then
    raise exception 'Lần điều xe chỉ dùng cho booking nội địa của khách Brotex.' using errcode = '23514';
  end if;
  if new.state <> 'active' or new.replaced_by is not null then
    raise exception 'Lần điều xe mới phải ở trạng thái Đang thực hiện.' using errcode = '23514';
  end if;
  new.booking_id    := u.booking_id;
  new.trip_no       := coalesce((select max(trip_no) from public.unit_trips where unit_id = new.unit_id), 0) + 1;
  new.supplier_name := nullif(btrim(new.supplier_name), '');
  new.supplier_id   := public.resolve_master(new.org_id, 'supplier', new.supplier_name);
  new.driver_name   := nullif(btrim(new.driver_name), '');
  new.driver_phone  := nullif(btrim(new.driver_phone), '');
  new.truck_plate   := nullif(upper(btrim(new.truck_plate)), '');
  new.notes         := nullif(btrim(new.notes), '');
  return new;
end $$;
create trigger unit_trips_before_insert before insert on public.unit_trips
for each row execute function public.unit_trips_before_insert();

-- Before update: history rows are frozen; on an active row only notes, trip time or ending it may change.
create function public.unit_trips_guard() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if old.state <> 'active' then
    raise exception 'Lần điều xe đã thay hoặc đã huỷ, không sửa được.' using errcode = '23514';
  end if;
  if (new.org_id, new.unit_id, new.booking_id, new.trip_no, new.purpose, new.supplier_id, new.supplier_name,
      new.driver_name, new.driver_phone, new.truck_plate, new.created_at, new.created_by)
     is distinct from
     (old.org_id, old.unit_id, old.booking_id, old.trip_no, old.purpose, old.supplier_id, old.supplier_name,
      old.driver_name, old.driver_phone, old.truck_plate, old.created_at, old.created_by) then
    raise exception 'Muốn đổi nhà vận tải, tài xế hoặc xe, hãy dùng "Đổi tài xế/xe".' using errcode = '23514';
  end if;
  if new.state = 'replaced' and not exists (
       select 1 from public.unit_trips t
       where t.id = new.replaced_by and t.unit_id = old.unit_id and t.purpose = old.purpose
         and t.trip_no > old.trip_no and t.state = 'active') then
    raise exception 'Lần điều xe thay thế không hợp lệ.' using errcode = '23514';
  end if;
  new.notes := nullif(btrim(new.notes), '');
  return new;
end $$;
create trigger unit_trips_guard before update on public.unit_trips
for each row execute function public.unit_trips_guard();

create function public.unit_trips_no_delete() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'Không được xoá lịch sử điều xe. Hãy dùng "Huỷ".' using errcode = '42501';
end $$;
create trigger unit_trips_no_delete before delete on public.unit_trips
for each row execute function public.unit_trips_no_delete();

-- After insert / state change: copy driver, phone, plate of the newest active trip onto the container,
-- so the existing Dispatch page keeps showing the right driver.
create function public.unit_trips_sync_unit() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  update public.booking_units u set driver_name = t.driver_name, driver_phone = t.driver_phone, truck_plate = t.truck_plate
  from (select driver_name, driver_phone, truck_plate from public.unit_trips
        where unit_id = new.unit_id and state = 'active' order by trip_no desc limit 1) t
  where u.id = new.unit_id
    and (u.driver_name, u.driver_phone, u.truck_plate) is distinct from (t.driver_name, t.driver_phone, t.truck_plate);
  return null;
end $$;
create trigger unit_trips_sync_unit after insert or update of state on public.unit_trips
for each row execute function public.unit_trips_sync_unit();

create trigger unit_trips_touch before update on public.unit_trips
for each row execute function public.touch_row();
create trigger unit_trips_audit after insert or update or delete on public.unit_trips
for each row execute function public.audit_changes();

-- A container with dispatch history cannot be removed from its booking (history would be lost).
create function public.booking_units_keep_trips() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if exists (select 1 from public.unit_trips where unit_id = old.id) then
    raise exception 'Container % đã có lịch sử điều xe, không xoá khỏi booking được.', coalesce(old.container_no, '#' || old.seq)
      using errcode = '23503';
  end if;
  return old;
end $$;
create trigger booking_units_keep_trips before delete on public.booking_units
for each row execute function public.booking_units_keep_trips();

alter table public.unit_trips enable row level security;
create policy unit_trips_read on public.unit_trips for select to authenticated using (public.is_member(org_id));
create policy unit_trips_insert on public.unit_trips for insert to authenticated with check (public.can_edit(org_id));
create policy unit_trips_update on public.unit_trips for update to authenticated
  using (public.can_edit(org_id)) with check (public.can_edit(org_id));
-- no delete policy
revoke all on public.unit_trips from public, anon, authenticated;
grant select, insert, update on public.unit_trips to authenticated;

-- ---------- 4. Anchor days (Asia/Ho_Chi_Minh, never stored) ----------------------------
-- MAX(0, delivery day - packing day - 1), counted in Vietnamese calendar days. Not delivered yet:
-- counted up to today (database clock), shown as "tạm tính". No packing time: empty.
create function public.anchor_days(p_packed timestamptz, p_delivered timestamptz) returns integer
language sql stable security invoker set search_path = public as $$
  select case when p_packed is null then null else greatest(0,
    (coalesce(p_delivered, now()) at time zone 'Asia/Ho_Chi_Minh')::date
    - (p_packed at time zone 'Asia/Ho_Chi_Minh')::date - 1) end
$$;

-- One row per Brotex container. Screens and Excel read from here (no recalculation in JavaScript).
create view public.brotex_containers_v with (security_invoker = true) as
select u.id as unit_id, u.org_id, u.booking_id, b.booking_code, b.booking_date, b.customer_name,
       u.seq, u.container_no, u.seal_no, u.vehicle_type,
       coalesce(u.cont_stage, 'waiting_pack') as stage, u.packed_at, u.delivered_at,
       public.anchor_days(u.packed_at, u.delivered_at) as anchor_days,
       (u.packed_at is not null and u.delivered_at is null) as anchor_provisional,
       (select count(*) from public.unit_trips t where t.unit_id = u.id and t.state = 'active')::integer as trip_count,
       u.version
from public.booking_units u
join public.bookings b on b.id = u.booking_id
join public.customers c on c.id = b.customer_id
where b.transport_type = 'Domestic' and c.flow = 'brotex_cotton';
revoke all on public.brotex_containers_v from public, anon, authenticated;
grant select on public.brotex_containers_v to authenticated;

-- ---------- 5. App functions (security invoker: RLS still applies) ---------------------

-- Container stage + times, version-checked.
create function public.set_unit_stage(p_unit uuid, p_version integer, p_stage text,
  p_packed_at timestamptz default null, p_delivered_at timestamptz default null) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare u booking_units; v_packed timestamptz; v_delivered timestamptz;
begin
  select * into u from booking_units where id = p_unit;
  if not found or not public.can_edit(u.org_id) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;
  if p_stage not in ('waiting_pack', 'packed', 'waiting_co', 'waiting_delivery', 'delivered') then
    raise exception 'Trạng thái container không hợp lệ.' using errcode = '22023';
  end if;
  v_packed    := case when p_stage = 'waiting_pack' then null else coalesce(p_packed_at, u.packed_at) end;
  v_delivered := case when p_stage = 'delivered' then coalesce(p_delivered_at, u.delivered_at) end;
  if p_stage <> 'waiting_pack' and v_packed is null then
    raise exception 'Cần nhập ngày giờ đóng hàng.' using errcode = '23514';
  end if;
  if p_stage = 'delivered' and v_delivered is null then
    raise exception 'Cần nhập ngày giờ giao hàng.' using errcode = '23514';
  end if;
  if v_delivered < v_packed then
    raise exception 'Ngày giờ giao hàng không được trước ngày giờ đóng hàng.' using errcode = '23514';
  end if;
  update booking_units set cont_stage = p_stage, packed_at = v_packed, delivered_at = v_delivered
  where id = p_unit and version = p_version returning * into u;
  if not found then
    raise exception 'CONFLICT: Đã có người thay đổi container này, vui lòng tải lại.' using errcode = 'PT409';
  end if;
  return to_jsonb(u);
end $$;

-- New trip. The before-insert trigger locks the container and numbers the trip.
create function public.add_trip(p_unit uuid, p_purpose text, p_trip_at timestamptz, p_supplier_name text,
  p_driver_name text, p_driver_phone text, p_truck_plate text, p_notes text default null) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare v_org uuid; t unit_trips;
begin
  select org_id into v_org from booking_units where id = p_unit;
  if v_org is null or not public.can_edit(v_org) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;
  perform 1 from booking_units where id = p_unit for update;
  if exists (select 1 from unit_trips where unit_id = p_unit and purpose = p_purpose and state = 'active') then
    raise exception 'Container đã có lần điều xe "%" đang thực hiện. Hãy dùng "Đổi tài xế/xe" hoặc huỷ lần đó trước.',
      case p_purpose when 'pack' then 'Đóng hàng' else 'Giao hàng' end using errcode = 'PT409';
  end if;
  insert into unit_trips (org_id, unit_id, booking_id, trip_no, purpose, trip_at, supplier_name,
                          driver_name, driver_phone, truck_plate, notes)
  values (v_org, p_unit, (select booking_id from booking_units where id = p_unit), 0, p_purpose, p_trip_at,
          p_supplier_name, p_driver_name, p_driver_phone, p_truck_plate, p_notes)
  returning * into t;
  return to_jsonb(t);
end $$;

-- Change driver / truck: all or nothing. The old row is kept unchanged except "Đã thay" + link.
create function public.replace_trip(p_trip uuid, p_version integer, p_supplier_name text, p_driver_name text,
  p_driver_phone text, p_truck_plate text, p_trip_at timestamptz default null, p_notes text default null) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare v_unit uuid; v_org uuid; o unit_trips; n unit_trips;
begin
  select unit_id, org_id into v_unit, v_org from unit_trips where id = p_trip;
  if v_unit is null or not public.can_edit(v_org) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;
  perform 1 from booking_units where id = v_unit for update;          -- 1. lock the container
  select * into o from unit_trips where id = p_trip for update;        -- 2. lock the old trip
  if o.state <> 'active' or o.version <> p_version then
    raise exception 'CONFLICT: Đã có người thay đổi, vui lòng tải lại.' using errcode = 'PT409';
  end if;
  insert into unit_trips (org_id, unit_id, booking_id, trip_no, purpose, trip_at, supplier_name,
                          driver_name, driver_phone, truck_plate, notes)      -- 3. new trip, number = max + 1
  values (o.org_id, o.unit_id, o.booking_id, 0, o.purpose, coalesce(p_trip_at, o.trip_at), p_supplier_name,
          p_driver_name, p_driver_phone, p_truck_plate, p_notes)
  returning * into n;
  update unit_trips set state = 'replaced', replaced_by = n.id where id = o.id;  -- 4. old -> Đã thay
  -- 5. driver / truck copied onto the container by unit_trips_sync_unit
  return to_jsonb(n);
end $$;

create function public.cancel_trip(p_trip uuid, p_version integer, p_reason text default null) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare v_unit uuid; v_org uuid; t unit_trips;
begin
  select unit_id, org_id into v_unit, v_org from unit_trips where id = p_trip;
  if v_unit is null or not public.can_edit(v_org) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;
  perform 1 from booking_units where id = v_unit for update;
  update unit_trips set state = 'cancelled',
    notes = concat_ws(E'\n', notes, 'Lý do huỷ: ' || nullif(btrim(p_reason), ''))
  where id = p_trip and state = 'active' and version = p_version returning * into t;
  if not found then
    raise exception 'CONFLICT: Đã có người thay đổi, vui lòng tải lại.' using errcode = 'PT409';
  end if;
  return to_jsonb(t);
end $$;

-- ---------- 6. Grants -----------------------------------------------------------------
revoke execute on function public.is_brotex_booking(uuid) from public, anon;
grant execute on function public.is_brotex_booking(uuid) to authenticated;
revoke execute on function public.anchor_days(timestamptz, timestamptz) from public, anon;
grant execute on function public.anchor_days(timestamptz, timestamptz) to authenticated;
revoke execute on function public.set_unit_stage(uuid, integer, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.set_unit_stage(uuid, integer, text, timestamptz, timestamptz) to authenticated;
revoke execute on function public.add_trip(uuid, text, timestamptz, text, text, text, text, text) from public, anon;
grant execute on function public.add_trip(uuid, text, timestamptz, text, text, text, text, text) to authenticated;
revoke execute on function public.replace_trip(uuid, integer, text, text, text, text, timestamptz, text) from public, anon;
grant execute on function public.replace_trip(uuid, integer, text, text, text, text, timestamptz, text) to authenticated;
revoke execute on function public.cancel_trip(uuid, integer, text) from public, anon;
grant execute on function public.cancel_trip(uuid, integer, text) to authenticated;
revoke execute on function public.booking_units_brotex_check() from public, anon, authenticated;
revoke execute on function public.unit_trips_before_insert() from public, anon, authenticated;
revoke execute on function public.unit_trips_guard() from public, anon, authenticated;
revoke execute on function public.unit_trips_no_delete() from public, anon, authenticated;
revoke execute on function public.unit_trips_sync_unit() from public, anon, authenticated;
revoke execute on function public.booking_units_keep_trips() from public, anon, authenticated;

commit;

-- ===== 20261219000006_unit_packing_area_inspection.sql =====
-- =====================================================================
-- Gói 1 (Dang duyệt 19/12/2026 00:34): 2 optional fields per vehicle/container.
-- * packing_area: khu vực đóng hàng (free text, used for Brotex for now).
-- * inspection:   kiểm hoá (tick per container; details go in the remark).
-- Old rows: packing_area stays empty, inspection = false. Nothing else changes.
-- Rollback: supabase/rollback/20261219000006_unit_packing_area_inspection_down.sql
-- =====================================================================
begin;

alter table public.booking_units
  add column packing_area text,
  add column inspection boolean not null default false;

alter table public.booking_units
  add constraint booking_units_packing_area_len check (packing_area is null or char_length(packing_area) <= 100);

comment on column public.booking_units.packing_area is 'Khu vực đóng hàng (Brotex), gõ tự do';
comment on column public.booking_units.inspection is 'Kiểm hoá: true nếu container này bị kiểm hoá';

commit;

-- ===== 20261219000007_booking_deadlines_reminders.sql =====
-- =====================================================================
-- Gói 2A (Dang duyệt 19/12/2026 00:48, docs/GOI-1-VA-GOI-2.md): Nhắc việc tinh gọn.
-- * bookings: 3 optional dates entered in the booking form –
--     cutoff_at (Giao hàng trước cut-off), empty_return_at (Hạn trả rỗng), order_expiry_at (Hết hạn lệnh / miễn phí neo).
-- * Each date automatically keeps ONE open reminder of the booking up to date (no manual reminder needed):
--     date set → reminder created (Deadline = date, nhắc trước 1 ngày); date changed → same reminder moved;
--     date cleared → that reminder cancelled ("Đã xoá mốc ngày trong booking"). Completed reminders are never touched.
-- * Fixed "nhắc trước" for reminders made with remind_before_min = 1440: one notification 1 day before
--   (remind_at, as before) and a second one 2 hours before the deadline.
-- * Kind labels in notifications: "Giao hàng trước cut-off", "Hạn trả rỗng", "Hết hạn lệnh / hết miễn phí neo".
-- * save_booking_v2 = save_booking (0002, unchanged) + the 3 dates, in ONE transaction.
-- Nothing is deleted. Old reminders (all 9 kinds) stay as they are.
-- NOTE: check_my_reminders and reminder_kind_label are replaced, so supabase/acceptance/2a_2_verify_after.sql
--       (Phase 2A md5 check) will report those 2 functions as changed after this migration: expected.
-- Rollback: supabase/rollback/20261219000007_booking_deadlines_reminders_down.sql
-- =====================================================================
begin;

-- ---------- 1. bookings: 3 dates ---------------------------------------------------
alter table public.bookings
  add column cutoff_at       timestamptz,
  add column empty_return_at timestamptz,
  add column order_expiry_at timestamptz;
comment on column public.bookings.cutoff_at is 'Giao hàng trước cut-off (tự tạo nhắc việc)';
comment on column public.bookings.empty_return_at is 'Hạn trả rỗng (tự tạo nhắc việc)';
comment on column public.bookings.order_expiry_at is 'Hết hạn lệnh / hết miễn phí neo (tự tạo nhắc việc)';

-- ---------- 2. reminders: sources of the automatic reminders ------------------------
alter table public.reminders drop constraint reminders_source_check;
alter table public.reminders add constraint reminders_source_check
  check (source in ('manual','booking_transport','unit_pickup','unit_delivery',
                    'booking_cutoff','booking_empty_return','booking_order_expiry'));
-- at most one OPEN automatic reminder per booking and date
create unique index reminders_one_open_auto on public.reminders (booking_id, source)
  where status = 'open' and source in ('booking_cutoff','booking_empty_return','booking_order_expiry');

-- ---------- 3. Booking dates → reminders --------------------------------------------
-- Security definer: whoever edits the booking may not be allowed to edit a reminder assigned to someone else,
-- but the automatic reminder must always follow the booking. Who/when still come from auth.uid() (trigger 0003).
create function public.bookings_auto_reminders() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  d record;
  r reminders;
begin
  for d in
    select * from (values
      ('booking_cutoff', 'cutoff', 'Giao hàng trước cut-off', new.cutoff_at,
         case when tg_op = 'UPDATE' then old.cutoff_at end),
      ('booking_empty_return', 'empty_return', 'Hạn trả rỗng', new.empty_return_at,
         case when tg_op = 'UPDATE' then old.empty_return_at end),
      ('booking_order_expiry', 'free_time', 'Hết hạn lệnh / miễn phí neo', new.order_expiry_at,
         case when tg_op = 'UPDATE' then old.order_expiry_at end)
    ) x(src, kind, label, new_at, old_at)
  loop
    continue when d.new_at is not distinct from d.old_at;
    select * into r from reminders where booking_id = new.id and source = d.src and status = 'open' for update;
    if d.new_at is null then
      if r.id is not null then
        update reminders set status = 'cancelled', cancel_reason = 'Đã xoá mốc ngày trong booking' where id = r.id;
      end if;
    elsif r.id is not null then
      update reminders set due_at = d.new_at, remind_at = d.new_at - interval '1 day', remind_before_min = 1440
      where id = r.id;
    else
      insert into reminders (org_id, booking_id, customer_id, kind, title, due_at, remind_at, remind_before_min, source)
      values (new.org_id, new.id, new.customer_id, d.kind, d.label || ' · ' || new.booking_code,
              d.new_at, d.new_at - interval '1 day', 1440, d.src);
    end if;
  end loop;
  return null;
end $$;
revoke execute on function public.bookings_auto_reminders() from public, anon, authenticated;
create trigger bookings_auto_reminders after insert or update of cutoff_at, empty_return_at, order_expiry_at
on public.bookings for each row execute function public.bookings_auto_reminders();

-- ---------- 4. save_booking_v2: booking + units + 3 dates in one transaction ---------
create function public.save_booking_v2(p_org uuid, p_booking jsonb, p_units jsonb default '[]'::jsonb,
  p_new_master jsonb default '[]'::jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v jsonb;
  b bookings;
  v_cut timestamptz := nullif(p_booking->>'cutoff_at', '')::timestamptz;
  v_ret timestamptz := nullif(p_booking->>'empty_return_at', '')::timestamptz;
  v_exp timestamptz := nullif(p_booking->>'order_expiry_at', '')::timestamptz;
begin
  v := public.save_booking(p_org, p_booking, p_units, p_new_master);
  update bookings set cutoff_at = v_cut, empty_return_at = v_ret, order_expiry_at = v_exp
  where id = (v->>'id')::uuid
    and (cutoff_at, empty_return_at, order_expiry_at) is distinct from (v_cut, v_ret, v_exp)
  returning * into b;
  if b.id is not null then return to_jsonb(b); end if;
  return v;
end $$;
revoke execute on function public.save_booking_v2(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_booking_v2(uuid, jsonb, jsonb, jsonb) to authenticated;

-- ---------- 5. Labels + second notification 2 hours before the deadline ------------
create or replace function public.reminder_kind_label(p_kind text) returns text language sql immutable as $$
  select case p_kind
    when 'book_truck' then 'Đặt xe' when 'confirm_supplier' then 'Xác nhận nhà vận tải / tài xế'
    when 'cutoff' then 'Giao hàng trước cut-off' when 'stuffing' then 'Hạn đóng hàng' when 'container_drop' then 'Hạn hạ container'
    when 'empty_return' then 'Hạn trả rỗng' when 'delivery' then 'Hạn giao hàng'
    when 'free_time' then 'Hết hạn lệnh / hết miễn phí neo' else 'Nhắc việc' end
$$;

create or replace function public.check_my_reminders(p_org uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_new jsonb;
begin
  if v_uid is null or not public.is_member(p_org) then
    raise exception 'Bạn không có quyền truy cập tổ chức này.' using errcode = '42501';
  end if;

  with mine as (
    select r.* from reminders r
    where r.org_id = p_org and r.status = 'open' and coalesce(r.assigned_to, r.created_by) = v_uid
  ), due as (
    -- reminder time reached (only while the deadline has not passed yet: otherwise "overdue" says it all)
    select m.id, 'remind'::text as kind, m.remind_at as trigger_at,
           'Nhắc việc: ' || m.title as title, 'Deadline ' || vn_time(m.due_at) as body
    from mine m where m.remind_at <= now() and m.due_at > now()   -- no deadline: never notified
    union all
    -- Gói 2A: fixed "1 ngày + 2 giờ": second reminder 2 hours before the deadline (unless already reminded later)
    select m.id, 'remind', m.due_at - interval '2 hours',
           'Nhắc việc (còn 2 giờ): ' || m.title, 'Deadline ' || vn_time(m.due_at)
    from mine m where m.remind_before_min = 1440 and m.due_at - interval '2 hours' <= now() and m.due_at > now()
      and m.remind_at < m.due_at - interval '2 hours'
    union all
    select m.id, 'overdue', m.due_at, 'Quá hạn: ' || m.title, 'Deadline ' || vn_time(m.due_at)
    from mine m where m.due_at <= now()
  ), ins as (
    insert into notifications (org_id, user_id, reminder_id, kind, trigger_at, title, body)
    select p_org, v_uid, d.id, d.kind, d.trigger_at, d.title, d.body from due d
    on conflict on constraint notifications_once do nothing
    returning id, reminder_id, kind, title, body, created_at
  )
  select coalesce(jsonb_agg(to_jsonb(ins) order by ins.created_at), '[]'::jsonb) into v_new from ins;

  return jsonb_build_object(
    'new', v_new,
    'unread', (select count(*) from notifications where user_id = v_uid and org_id = p_org and read_at is null),
    'overdue', (select count(*) from reminders where org_id = p_org and status = 'open' and due_at < now()
                  and coalesce(assigned_to, created_by) = v_uid)
  );
end $$;

commit;

-- ===== 20261219000008_drivers.sql =====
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

-- ===== 20261219000009_booking_packing_area.sql =====
-- Gói 1 follow-up (Dang 19/12/2026 08:36): "Khu vực đóng hàng" of the whole booking, next to "Điểm lấy hàng".
-- Adds ONE optional column; existing data unchanged. A xe/cont can still have its own value (booking_units.packing_area,
-- migration 0006); exports use the xe/cont value first, else the booking value.
-- Saved by the app right after save_booking / save_booking_v2 (plain UPDATE under the existing RLS + audit triggers).
-- Rollback: supabase/rollback/20261219000009_booking_packing_area_down.sql
begin;
alter table public.bookings
  add column if not exists packing_area text
  constraint bookings_packing_area_len check (packing_area is null or char_length(packing_area) <= 100);
comment on column public.bookings.packing_area is 'Khu vực đóng hàng của booking (gõ tự do, ≤ 100 ký tự)';
commit;

-- ===== 20261219000010_driver_papers_customer_contact.sql =====
-- Dang 19/12/2026 09:01: more details in Dữ liệu.
--  * Tài xế: Số CCCD + Ngày cấp, Số GPLX + Ngày hết hạn.
--  * Khách hàng: Tên công ty (đầy đủ), Người liên hệ + SĐT người liên hệ.
-- Only ADDS optional columns; existing rows unchanged. Same RLS, grants (table level) and audit triggers as before.
-- Rollback: supabase/rollback/20261219000010_driver_papers_customer_contact_down.sql
begin;
alter table public.drivers
  add column if not exists id_number text constraint drivers_id_number_len check (id_number is null or char_length(id_number) <= 20),
  add column if not exists id_issued_on date,
  add column if not exists license_no text constraint drivers_license_no_len check (license_no is null or char_length(license_no) <= 20),
  add column if not exists license_expires_on date;
comment on column public.drivers.id_number is 'Số CCCD';
comment on column public.drivers.id_issued_on is 'Ngày cấp CCCD';
comment on column public.drivers.license_no is 'Số giấy phép lái xe';
comment on column public.drivers.license_expires_on is 'Ngày hết hạn GPLX';

alter table public.customers
  add column if not exists company_name text constraint customers_company_name_len check (company_name is null or char_length(company_name) <= 200),
  add column if not exists contact_name text constraint customers_contact_name_len check (contact_name is null or char_length(contact_name) <= 100),
  add column if not exists contact_phone text constraint customers_contact_phone_len check (contact_phone is null or char_length(contact_phone) <= 30);
comment on column public.customers.company_name is 'Tên công ty đầy đủ (tên ngắn dùng trong booking là cột name)';
comment on column public.customers.contact_name is 'Người liên hệ';
comment on column public.customers.contact_phone is 'SĐT người liên hệ';
commit;

-- ===== 20261219000011_supplier_rates.sql =====
-- Phase 3A (Dang duyệt 19/12/2026): Giá nhà vận tải (giá mua) + Tra giá.
-- The table supplier_rates already exists since 0001 (versioned: a price change inserts a new version row, the old one
-- stays with is_current = false) but was never used. This migration only ADDS columns, an index, two functions and
-- tightens access. Existing rows (normally none) keep their values.
--   * Phụ thu as separate columns (Dang 19/12 10:09): fuel_pct (PT xăng dầu, % of base price), off_route_charge
--     (PT hạ trái tuyến /chuyến), inspection_charge (PT kiểm hoá /lần, existing), waiting_charge (Neo xe /ngày,
--     existing), loading_charge (Nâng hạ /lần, existing). NULL = not applicable.
--   * vat_included: price already includes VAT (default: price is before VAT).
--   * Never deleted: "Cập nhật giá" inserts a new version, "Huỷ" sets cancelled. One current row per rate group.
--   * Giá mua (Dang 19/12 12:19): ONLY the owner and the members the owner allows ("người được tôi chấp nhận") can
--     see or change buy prices: table buy_price_viewers, changed only by the owner via set_buy_price_viewer.
--     Everybody else (admin, staff, viewer) cannot read supplier_rates at all (RLS), not only hidden on screen.
--   * Writes only through save_supplier_rate / cancel_supplier_rate (security definer, same check).
-- Rollback: supabase/rollback/20261219000011_supplier_rates_down.sql
begin;

alter table public.supplier_rates
  add column if not exists fuel_pct numeric(5,2) constraint supplier_rates_fuel_pct_range check (fuel_pct is null or (fuel_pct >= 0 and fuel_pct <= 100)),
  add column if not exists off_route_charge numeric(16,2),
  add column if not exists vat_included boolean not null default false,
  add column if not exists cancelled boolean not null default false,
  add column if not exists cancel_reason text,
  add column if not exists updated_by uuid references public.profiles(id) default auth.uid();
alter table public.supplier_rates
  add constraint supplier_rates_money_nonneg check (
    base_price >= 0 and coalesce(off_route_charge, 0) >= 0 and coalesce(inspection_charge, 0) >= 0
    and coalesce(waiting_charge, 0) >= 0 and coalesce(loading_charge, 0) >= 0) not valid;
alter table public.supplier_rates
  add constraint supplier_rates_dates check (expiry_date is null or effective_date is null or expiry_date >= effective_date) not valid;
create unique index if not exists supplier_rates_one_current on public.supplier_rates (rate_group_id) where is_current;
create index if not exists supplier_rates_lookup on public.supplier_rates (org_id, vehicle_type, route_from, route_to) where is_current;

comment on column public.supplier_rates.fuel_pct is 'PT xăng dầu: % trên đơn giá';
comment on column public.supplier_rates.off_route_charge is 'PT hạ trái tuyến (VND/chuyến)';
comment on column public.supplier_rates.inspection_charge is 'PT kiểm hoá (VND/lần)';
comment on column public.supplier_rates.waiting_charge is 'Neo xe (VND/ngày)';
comment on column public.supplier_rates.loading_charge is 'Nâng hạ (VND/lần)';

-- Who may see buy prices: the owner + members listed here (owner decides).
create table public.buy_price_viewers (
  org_id     uuid not null references public.organizations(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  granted_by uuid references public.profiles(id) default auth.uid(),
  granted_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
alter table public.buy_price_viewers enable row level security;
create policy buy_price_viewers_read on public.buy_price_viewers for select to authenticated using (public.is_member(org_id));
revoke all on public.buy_price_viewers from public, anon, authenticated;
grant select on public.buy_price_viewers to authenticated;

create function public.can_see_buy_price(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_role(p_org, array['owner'])
      or (public.is_member(p_org) and exists (select 1 from buy_price_viewers v where v.org_id = p_org and v.user_id = auth.uid()))
$$;
revoke execute on function public.can_see_buy_price(uuid) from public, anon;
grant execute on function public.can_see_buy_price(uuid) to authenticated;

-- Owner only: allow / stop a member seeing buy prices.
create function public.set_buy_price_viewer(p_org uuid, p_user uuid, p_allow boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(p_org, array['owner']) then
    raise exception 'Chỉ chủ tổ chức được cấp quyền xem giá mua.' using errcode = '42501';
  end if;
  if p_allow then
    if not exists (select 1 from organization_members where org_id = p_org and user_id = p_user) then
      raise exception 'Người này không thuộc tổ chức.' using errcode = '22023';
    end if;
    insert into buy_price_viewers (org_id, user_id) values (p_org, p_user) on conflict do nothing;
  else
    delete from buy_price_viewers where org_id = p_org and user_id = p_user;
  end if;
end $$;
revoke execute on function public.set_buy_price_viewer(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_buy_price_viewer(uuid, uuid, boolean) to authenticated;

-- Access to buy prices: read only with can_see_buy_price; no direct insert/update/delete (functions below write).
drop policy if exists supplier_rates_read on public.supplier_rates;
drop policy if exists supplier_rates_insert on public.supplier_rates;
drop policy if exists supplier_rates_update on public.supplier_rates;
drop policy if exists supplier_rates_delete on public.supplier_rates;
create policy supplier_rates_read on public.supplier_rates for select to authenticated using (public.can_see_buy_price(org_id));
revoke insert, update, delete on public.supplier_rates from authenticated;

-- Save a price. p_group null = new rate (version 1). Otherwise "Cập nhật giá": p_expected_version must be the current
-- version_no of that group (else PT409); the old row becomes is_current = false and, when the new price has a start
-- date, its expiry is cut to the day before. Returns the new row.
create function public.save_supplier_rate(p_org uuid, p_group uuid, p_expected_version integer, p_rate jsonb)
returns public.supplier_rates
language plpgsql security definer set search_path = public as $$
declare
  v_old public.supplier_rates;
  v_new public.supplier_rates;
  v_name text := nullif(btrim(p_rate->>'supplier_name'), '');
  v_eff date := nullif(p_rate->>'effective_date', '')::date;
  v_num numeric;
begin
  if not public.can_see_buy_price(p_org) then
    raise exception 'Bạn không có quyền xem / sửa giá nhà vận tải.' using errcode = '42501';
  end if;
  if v_name is null then raise exception 'Chưa chọn nhà vận tải.' using errcode = '22023'; end if;
  v_num := nullif(p_rate->>'base_price', '')::numeric;
  if v_num is null or v_num < 0 then raise exception 'Đơn giá không hợp lệ.' using errcode = '22023'; end if;

  if p_group is not null then
    select * into v_old from supplier_rates where org_id = p_org and rate_group_id = p_group and is_current for update;
    if not found or v_old.version_no <> p_expected_version then
      raise exception 'CONFLICT: Giá này vừa được người khác cập nhật, vui lòng tải lại.' using errcode = 'PT409';
    end if;
    update supplier_rates set is_current = false, updated_by = auth.uid(), updated_at = now(),
      expiry_date = case when v_eff is not null and v_old.effective_date is not null and v_eff > v_old.effective_date
                              and (v_old.expiry_date is null or v_old.expiry_date >= v_eff)
                         then v_eff - 1 else v_old.expiry_date end
    where id = v_old.id;
  end if;

  insert into supplier_rates (org_id, rate_group_id, version_no, is_current, supplier_id, supplier_name, route_from, route_to,
    vehicle_type, base_price, fuel_pct, off_route_charge, inspection_charge, waiting_charge, loading_charge, vat_included,
    conditions, effective_date, expiry_date, created_by, updated_by)
  values (p_org, coalesce(p_group, gen_random_uuid()), coalesce(v_old.version_no, 0) + 1, true,
    (select s.id from suppliers s where s.org_id = p_org and lower(btrim(s.name)) = lower(v_name) limit 1), v_name,
    nullif(btrim(p_rate->>'route_from'), ''), nullif(btrim(p_rate->>'route_to'), ''), nullif(btrim(p_rate->>'vehicle_type'), ''),
    v_num, nullif(p_rate->>'fuel_pct', '')::numeric, nullif(p_rate->>'off_route_charge', '')::numeric,
    nullif(p_rate->>'inspection_charge', '')::numeric, nullif(p_rate->>'waiting_charge', '')::numeric,
    nullif(p_rate->>'loading_charge', '')::numeric, coalesce((p_rate->>'vat_included')::boolean, false),
    nullif(btrim(p_rate->>'conditions'), ''), v_eff, nullif(p_rate->>'expiry_date', '')::date, auth.uid(), auth.uid())
  returning * into v_new;
  return v_new;
end $$;

-- "Huỷ" a price (kept for history, no longer offered in Tra giá).
create function public.cancel_supplier_rate(p_id uuid, p_expected_version integer, p_reason text)
returns public.supplier_rates
language plpgsql security definer set search_path = public as $$
declare v public.supplier_rates;
begin
  select * into v from supplier_rates where id = p_id for update;
  if not found or not public.can_see_buy_price(v.org_id) then
    raise exception 'Bạn không có quyền xem / sửa giá nhà vận tải.' using errcode = '42501';
  end if;
  if not v.is_current or v.version_no <> p_expected_version or v.cancelled then
    raise exception 'CONFLICT: Giá này vừa được người khác cập nhật, vui lòng tải lại.' using errcode = 'PT409';
  end if;
  update supplier_rates set cancelled = true, cancel_reason = nullif(btrim(p_reason), ''), updated_by = auth.uid(), updated_at = now()
  where id = p_id returning * into v;
  return v;
end $$;

revoke execute on function public.save_supplier_rate(uuid, uuid, integer, jsonb) from public, anon;
revoke execute on function public.cancel_supplier_rate(uuid, integer, text) from public, anon;
grant execute on function public.save_supplier_rate(uuid, uuid, integer, jsonb) to authenticated;
grant execute on function public.cancel_supplier_rate(uuid, integer, text) to authenticated;

commit;

-- ===== 20261219000012_customer_quotes.sql =====
-- Phase 3B (Dang duyệt mockup 19/12/2026 12:18, docs/PHASE3-BAO-GIA-DE-XUAT.md + docs/phase3-mau/): Báo giá khách hàng.
--   * customer_quotes: one quotation (phiếu) per customer, code BG-YYMM-0001 (per organization and month, VN time),
--     quote date, valid until, VAT text, conditions (printed), internal notes (NEVER printed / exported), status
--     Nháp / Đã gửi / Khách đồng ý / Khách từ chối / Đã huỷ ("Hết hạn" is derived from valid_to, not stored).
--   * customer_quote_lines: route + vehicle type + selling price + the same 5 surcharge columns as supplier_rates
--     (PT xăng dầu %, PT hạ trái tuyến, PT kiểm hoá, Neo xe /ngày, Nâng hạ /lần). NULL = not applicable.
--   * Never deleted: status 'cancelled' instead. Read = any member (selling prices are not secret inside the company);
--     writes ONLY through save_customer_quote / set_customer_quote_status (owner/admin/staff), with version check.
--     Buy prices are not stored here: the screen reads them from supplier_rates, which stays owner + allowed only.
--   * organizations: print header fields (company name, address, tax code, phone, email), changed by the owner
--     (existing org_update policy). Logo comes later.
-- Rollback: supabase/rollback/20261219000012_customer_quotes_down.sql
begin;

alter table public.organizations
  add column if not exists print_name text check (print_name is null or char_length(print_name) <= 200),
  add column if not exists print_address text check (print_address is null or char_length(print_address) <= 300),
  add column if not exists print_tax_code text check (print_tax_code is null or char_length(print_tax_code) <= 30),
  add column if not exists print_phone text check (print_phone is null or char_length(print_phone) <= 50),
  add column if not exists print_email text check (print_email is null or char_length(print_email) <= 100);

create table public.quote_counters (
  org_id  uuid not null references public.organizations(id) on delete cascade,
  period  text not null,
  last_no integer not null default 0,
  primary key (org_id, period)
);
alter table public.quote_counters enable row level security; -- no policies: only the security-definer function writes
revoke all on public.quote_counters from public, anon, authenticated;

create table public.customer_quotes (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  quote_code     text not null,
  customer_id    uuid references public.customers(id) on delete set null,
  customer_name  text not null check (btrim(customer_name) <> '' and char_length(customer_name) <= 200),
  quote_date     date not null default (now() at time zone 'Asia/Ho_Chi_Minh')::date,
  valid_to       date,
  vat_text       text check (vat_text is null or char_length(vat_text) <= 100),
  terms          text check (terms is null or char_length(terms) <= 4000),
  internal_notes text check (internal_notes is null or char_length(internal_notes) <= 4000),
  status         text not null default 'draft' check (status in ('draft','sent','accepted','rejected','cancelled')),
  cancel_reason  text,
  copied_from    uuid references public.customer_quotes(id) on delete set null,
  version        integer not null default 1,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  created_by     uuid references public.profiles(id) default auth.uid(),
  updated_by     uuid references public.profiles(id) default auth.uid(),
  unique (org_id, quote_code),
  check (valid_to is null or valid_to >= quote_date)
);
create index customer_quotes_org_idx on public.customer_quotes (org_id, quote_date desc);

create table public.customer_quote_lines (
  id                uuid primary key default gen_random_uuid(),
  quote_id          uuid not null references public.customer_quotes(id) on delete cascade,
  org_id            uuid not null references public.organizations(id) on delete cascade,
  seq               integer not null,
  route_from        text check (route_from is null or char_length(route_from) <= 200),
  route_to          text check (route_to is null or char_length(route_to) <= 200),
  vehicle_type      text check (vehicle_type is null or char_length(vehicle_type) <= 50),
  price             numeric(16,0) not null check (price >= 0),
  fuel_pct          numeric(5,2) check (fuel_pct is null or (fuel_pct >= 0 and fuel_pct <= 100)),
  off_route_charge  numeric(16,0) check (off_route_charge is null or off_route_charge >= 0),
  inspection_charge numeric(16,0) check (inspection_charge is null or inspection_charge >= 0),
  waiting_charge    numeric(16,0) check (waiting_charge is null or waiting_charge >= 0),
  loading_charge    numeric(16,0) check (loading_charge is null or loading_charge >= 0),
  notes             text check (notes is null or char_length(notes) <= 500),
  unique (quote_id, seq)
);
create index customer_quote_lines_lookup on public.customer_quote_lines (org_id, lower(route_from), lower(route_to));

create trigger customer_quotes_touch before update on public.customer_quotes for each row execute function public.touch_row();
create trigger customer_quotes_audit after insert or update or delete on public.customer_quotes for each row execute function public.audit_changes();

alter table public.customer_quotes enable row level security;
alter table public.customer_quote_lines enable row level security;
create policy customer_quotes_read on public.customer_quotes for select to authenticated using (public.is_member(org_id));
create policy customer_quote_lines_read on public.customer_quote_lines for select to authenticated using (public.is_member(org_id));
revoke all on public.customer_quotes, public.customer_quote_lines from public, anon, authenticated;
grant select on public.customer_quotes, public.customer_quote_lines to authenticated;

-- Save a quotation with all its lines. p_id null = new (code assigned here). Otherwise p_expected_version must match
-- (else PT409). Lines are replaced as a whole. A cancelled quotation cannot be edited. Returns the quotation row.
create function public.save_customer_quote(p_org uuid, p_id uuid, p_expected_version integer, p_quote jsonb, p_lines jsonb)
returns public.customer_quotes
language plpgsql security definer set search_path = public as $$
declare
  v_q public.customer_quotes;
  v_name text := nullif(btrim(p_quote->>'customer_name'), '');
  v_period text;
  v_no integer;
  v_cust uuid;
  l jsonb;
  i integer := 0;
begin
  if not public.can_edit(p_org) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;
  if v_name is null then raise exception 'Chưa chọn khách hàng.' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_lines, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Phiếu báo giá cần ít nhất một tuyến có giá.' using errcode = '22023';
  end if;

  v_cust := (select c.id from customers c where c.org_id = p_org and lower(btrim(c.name)) = lower(v_name) limit 1);
  if p_id is null then
    v_period := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYMM');
    insert into quote_counters (org_id, period, last_no) values (p_org, v_period, 1)
    on conflict (org_id, period) do update set last_no = quote_counters.last_no + 1
    returning last_no into v_no;
    insert into customer_quotes (org_id, quote_code, customer_id, customer_name, quote_date, valid_to, vat_text, terms, internal_notes,
      copied_from)
    values (p_org, 'BG-' || v_period || '-' || lpad(v_no::text, 4, '0'), v_cust, v_name,
      coalesce(nullif(p_quote->>'quote_date', '')::date, (now() at time zone 'Asia/Ho_Chi_Minh')::date),
      nullif(p_quote->>'valid_to', '')::date, nullif(btrim(p_quote->>'vat_text'), ''), nullif(btrim(p_quote->>'terms'), ''),
      nullif(btrim(p_quote->>'internal_notes'), ''),
      (select q.id from customer_quotes q where q.org_id = p_org and q.id = nullif(p_quote->>'copied_from', '')::uuid))
    returning * into v_q;
  else
    select * into v_q from customer_quotes where id = p_id and org_id = p_org for update;
    if not found or v_q.version <> p_expected_version then
      raise exception 'CONFLICT: Phiếu này vừa được người khác cập nhật, vui lòng tải lại.' using errcode = 'PT409';
    end if;
    if v_q.status = 'cancelled' then raise exception 'Phiếu đã huỷ, không sửa được.' using errcode = '22023'; end if;
    update customer_quotes set customer_name = v_name, customer_id = v_cust,
      quote_date = coalesce(nullif(p_quote->>'quote_date', '')::date, v_q.quote_date),
      valid_to = nullif(p_quote->>'valid_to', '')::date, vat_text = nullif(btrim(p_quote->>'vat_text'), ''),
      terms = nullif(btrim(p_quote->>'terms'), ''), internal_notes = nullif(btrim(p_quote->>'internal_notes'), '')
    where id = p_id returning * into v_q;
    delete from customer_quote_lines where quote_id = p_id;
  end if;

  for l in select * from jsonb_array_elements(p_lines) loop
    if nullif(l->>'price', '') is null then continue; end if;
    i := i + 1;
    insert into customer_quote_lines (quote_id, org_id, seq, route_from, route_to, vehicle_type, price, fuel_pct,
      off_route_charge, inspection_charge, waiting_charge, loading_charge, notes)
    values (v_q.id, p_org, i, nullif(btrim(l->>'route_from'), ''), nullif(btrim(l->>'route_to'), ''),
      nullif(btrim(l->>'vehicle_type'), ''), (l->>'price')::numeric, nullif(l->>'fuel_pct', '')::numeric,
      nullif(l->>'off_route_charge', '')::numeric, nullif(l->>'inspection_charge', '')::numeric,
      nullif(l->>'waiting_charge', '')::numeric, nullif(l->>'loading_charge', '')::numeric, nullif(btrim(l->>'notes'), ''));
  end loop;
  if i = 0 then raise exception 'Phiếu báo giá cần ít nhất một tuyến có giá.' using errcode = '22023'; end if;
  return v_q;
end $$;

-- Change status (Đã gửi, Khách đồng ý, Khách từ chối, Đã huỷ, back to Nháp). Cancelling needs a reason.
create function public.set_customer_quote_status(p_id uuid, p_expected_version integer, p_status text, p_reason text default null)
returns public.customer_quotes
language plpgsql security definer set search_path = public as $$
declare v_q public.customer_quotes;
begin
  select * into v_q from customer_quotes where id = p_id for update;
  if not found or not public.can_edit(v_q.org_id) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;
  if v_q.version <> p_expected_version then
    raise exception 'CONFLICT: Phiếu này vừa được người khác cập nhật, vui lòng tải lại.' using errcode = 'PT409';
  end if;
  if p_status not in ('draft','sent','accepted','rejected','cancelled') then
    raise exception 'Trạng thái không hợp lệ.' using errcode = '22023';
  end if;
  if v_q.status = 'cancelled' then raise exception 'Phiếu đã huỷ.' using errcode = '22023'; end if;
  if p_status = 'cancelled' and nullif(btrim(p_reason), '') is null then
    raise exception 'Cần ghi lý do huỷ.' using errcode = '22023';
  end if;
  update customer_quotes set status = p_status,
    cancel_reason = case when p_status = 'cancelled' then btrim(p_reason) else cancel_reason end
  where id = p_id returning * into v_q;
  return v_q;
end $$;

revoke execute on function public.save_customer_quote(uuid, uuid, integer, jsonb, jsonb) from public, anon;
revoke execute on function public.set_customer_quote_status(uuid, integer, text, text) from public, anon;
grant execute on function public.save_customer_quote(uuid, uuid, integer, jsonb, jsonb) to authenticated;
grant execute on function public.set_customer_quote_status(uuid, integer, text, text) to authenticated;

commit;

-- ===== 20261219000013_unit_prices.sql =====
-- Phase 3C (docs/PHASE3-BAO-GIA-DE-XUAT.md mục 3, Dang duyệt Phase 3 19/12/2026): giá bán / giá mua theo xe/cont.
--   * booking_units.sell_price: giá bán cho khách của xe/cont này (VND, chưa VAT như phiếu báo giá). Same access as the
--     rest of booking_units (read = member, write = owner/admin/staff). NULL = chưa nhập.
--   * unit_buy_prices: giá mua (giá nhà vận tải) of a xe/cont, or of one Brotex trip (lần Đóng hàng / Giao hàng, which
--     can be different carriers). Kept in a SEPARATE table because buy prices are visible ONLY to the owner and the
--     members the owner allows (can_see_buy_price, migration 0011): RLS cannot hide one column of booking_units.
--     Written only through set_unit_buy_price (same check). Clearing = price NULL (row kept, history in audit_logs).
--   * History (audit_logs) of the buy-price tables (supplier_rates, unit_buy_prices) is readable only by people who may
--     see buy prices: the audit_read policy (0001) gets that extra condition. Other history rows: unchanged.
--   * Nothing else existing is changed; the app works before this migration (the price fields just are not shown).
-- Needs migration 0011 (can_see_buy_price). Rollback: supabase/rollback/20261219000013_unit_prices_down.sql
begin;

alter table public.booking_units
  add column if not exists sell_price numeric(16,0) constraint booking_units_sell_price_nonneg check (sell_price is null or sell_price >= 0);

create table public.unit_buy_prices (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  booking_id  uuid not null references public.bookings(id) on delete cascade,
  unit_id     uuid not null references public.booking_units(id) on delete cascade,
  trip_id     uuid references public.unit_trips(id) on delete cascade,
  buy_price   numeric(16,0) check (buy_price is null or buy_price >= 0),
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id) default auth.uid(),
  updated_by  uuid references public.profiles(id) default auth.uid()
);
create unique index unit_buy_prices_unit_uq on public.unit_buy_prices (unit_id) where trip_id is null;
create unique index unit_buy_prices_trip_uq on public.unit_buy_prices (trip_id) where trip_id is not null;
create index unit_buy_prices_booking_idx on public.unit_buy_prices (org_id, booking_id);
create trigger unit_buy_prices_touch before update on public.unit_buy_prices for each row execute function public.touch_row();
create trigger unit_buy_prices_audit after insert or update or delete on public.unit_buy_prices for each row execute function public.audit_changes();

alter table public.unit_buy_prices enable row level security;
create policy unit_buy_prices_read on public.unit_buy_prices for select to authenticated using (public.can_see_buy_price(org_id));
revoke all on public.unit_buy_prices from public, anon, authenticated;
grant select on public.unit_buy_prices to authenticated;

-- Set (or clear with NULL) the buy price of a xe/cont (p_trip NULL) or of one Brotex trip of that xe/cont.
create function public.set_unit_buy_price(p_unit uuid, p_trip uuid, p_price numeric)
returns public.unit_buy_prices
language plpgsql security definer set search_path = public as $$
declare
  v_u public.booking_units;
  v_row public.unit_buy_prices;
begin
  select * into v_u from booking_units where id = p_unit;
  if not found or not public.can_see_buy_price(v_u.org_id) or not public.can_edit(v_u.org_id) then
    raise exception 'Bạn không có quyền nhập giá mua.' using errcode = '42501';
  end if;
  if p_trip is not null and not exists (select 1 from unit_trips t where t.id = p_trip and t.unit_id = p_unit) then
    raise exception 'Lần điều xe không thuộc xe/cont này.' using errcode = '22023';
  end if;
  if p_price is not null and p_price < 0 then raise exception 'Giá mua không hợp lệ.' using errcode = '22023'; end if;
  if p_trip is null then
    select * into v_row from unit_buy_prices where unit_id = p_unit and trip_id is null for update;
  else
    select * into v_row from unit_buy_prices where trip_id = p_trip for update;
  end if;
  if found then
    if v_row.buy_price is not distinct from p_price then return v_row; end if;
    update unit_buy_prices set buy_price = p_price where id = v_row.id returning * into v_row;
  elsif p_price is not null then
    insert into unit_buy_prices (org_id, booking_id, unit_id, trip_id, buy_price)
    values (v_u.org_id, v_u.booking_id, p_unit, p_trip, p_price) returning * into v_row;
  end if;
  return v_row;
end $$;
drop policy audit_read on public.audit_logs;
create policy audit_read on public.audit_logs for select to authenticated using (
  public.is_member(org_id) and (table_name not in ('supplier_rates', 'unit_buy_prices') or public.can_see_buy_price(org_id)));

revoke execute on function public.set_unit_buy_price(uuid, uuid, numeric) from public, anon;
grant execute on function public.set_unit_buy_price(uuid, uuid, numeric) to authenticated;

commit;

-- ===== 20261220000014_backup_restore.sql =====
-- Phase 4B (docs/DE-XUAT-PHASE4-5-PRODUCTION.md): khôi phục dữ liệu từ file sao lưu Excel.
-- One function, restore_backup(), called by the app after it has read the backup file:
--   * only the organization OWNER may call it;
--   * p_dry_run = true: does everything, collects counts + every row error, then rolls ALL of it back (preview);
--   * p_dry_run = false: one transaction; the first error cancels everything (data unchanged);
--   * mode 'merge': add missing rows, update rows that are older in the database than in the file;
--     mode 'full': make the data like the file; rows missing from the file are NEVER deleted:
--     bookings → "Cancelled", danh mục / tài xế → ngưng dùng, nhắc việc mở → đã huỷ, báo giá → đã huỷ.
--   * restored rows always land in p_org (org_id from the file is ignored); an id that belongs to another
--     organization is refused; links (customer, booking, unit…) must point inside p_org.
-- No new table, no change to existing data or functions. Rollback: 20261220000014_backup_restore_down.sql.
begin;

-- One row: insert, or update (merge: only when the file is newer, compared to the minute).
-- Never writes org_id (forced to p_org), version / updated_at / created_by / updated_by (set by the server).
create function public.restore_upsert_row(p_table text, p_org uuid, p_row jsonb, p_mode text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_rel regclass := ('public.' || quote_ident(p_table))::regclass;
  v_id uuid;
  v_org uuid;
  v_upd timestamptz;
  v_has_upd boolean;
  v_cols text[];
  v_ucols text[];
  v_list text;
  v_n integer;
  v_old jsonb;
  k text;
begin
  if p_row->>'id' is null then raise exception 'Thiếu cột ID.' using errcode = '22023'; end if;
  v_id := (p_row->>'id')::uuid;
  select exists (select 1 from pg_attribute where attrelid = v_rel and attname = 'updated_at' and not attisdropped) into v_has_upd;
  execute format('select org_id, %s from %s where id = $1', case when v_has_upd then 'updated_at' else 'null::timestamptz' end, v_rel)
    into v_org, v_upd using v_id;
  if v_org is not null and v_org <> p_org then
    raise exception 'ID % đã thuộc tổ chức khác.', v_id using errcode = '42501';
  end if;
  select array_agg(quote_ident(attname) order by attnum) into v_cols from pg_attribute
  where attrelid = v_rel and attnum > 0 and not attisdropped and p_row ? attname
    and attname not in ('org_id', 'version', 'updated_at', 'created_by', 'updated_by');
  v_list := array_to_string(v_cols, ', ');
  if v_org is null then
    execute format('insert into %1$s (org_id, %2$s) select $1, %2$s from jsonb_populate_record(null::%1$s, $2)', v_rel, v_list)
      using p_org, p_row;
    return 'insert';
  end if;
  if p_mode = 'merge' and v_upd is not null and p_row ? 'updated_at'
     and date_trunc('minute', v_upd) >= date_trunc('minute', (p_row->>'updated_at')::timestamptz) then
    return 'keep';
  end if;
  -- The file shows times to the minute: a time equal to the minute keeps the database's exact value (no false change)
  execute format('select to_jsonb(t) from %s t where id = $1', v_rel) into v_old using v_id;
  for k in select attname from pg_attribute where attrelid = v_rel and atttypid = 'timestamptz'::regtype and not attisdropped and p_row ? attname loop
    if v_old->>k is not null and p_row->>k is not null
       and date_trunc('minute', (v_old->>k)::timestamptz) = date_trunc('minute', (p_row->>k)::timestamptz) then
      p_row := jsonb_set(p_row, array[k], v_old->k);
    end if;
  end loop;
  v_ucols := array(select c from unnest(v_cols) c where c not in ('id', 'created_at'));
  if coalesce(array_length(v_ucols, 1), 0) = 0 then return 'keep'; end if;
  v_list := array_to_string(v_ucols, ', ');
  execute format('update %1$s t set (%2$s) = (select %2$s from jsonb_populate_record(null::%1$s, $2)) where t.id = $1 '
    'and not exists (select 1 from jsonb_populate_record(null::%1$s, $2) x where (%3$s) is not distinct from (%4$s))',
    v_rel, v_list, (select string_agg('x.' || c, ', ') from unnest(v_ucols) c), (select string_agg('t.' || c, ', ') from unnest(v_ucols) c))
    using v_id, p_row;
  get diagnostics v_n = row_count;
  return case when v_n > 0 then 'update' else 'keep' end;
end $$;
revoke execute on function public.restore_upsert_row(text, uuid, jsonb, text) from public, anon, authenticated;

-- Does all the work; p_collect = collect row errors instead of stopping (preview only).
create function public.restore_backup_run(p_org uuid, p_mode text, p_data jsonb, p_collect boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t record;
  r jsonb;
  res text;
  v_rows jsonb;
  v_tables jsonb := '[]'::jsonb;
  v_errors jsonb := '[]'::jsonb;
  c_ins integer; c_upd integer; c_keep integer; c_skip integer; c_off integer;
  v_ids uuid[];
  v_quotes uuid[] := '{}';
  v_other uuid;
  v_n integer;
  v_reason constant text := 'Khôi phục toàn bộ: không có trong file sao lưu';
  fk record;
begin
  -- Restored rows keep their own reminders / statuses: no automatic reminders, no "được giao" notifications,
  -- completion / cancellation data taken from the file. Undone automatically at the end of the transaction
  -- (also on error), so nothing else ever runs without these triggers.
  alter table public.bookings disable trigger bookings_auto_reminders;
  alter table public.reminders disable trigger reminders_before_write;
  alter table public.reminders disable trigger reminders_notify_assignee;

  for t in select * from (values
      (1, 'customers', 'Khách hàng'), (2, 'suppliers', 'Nhà vận tải'), (3, 'locations', 'Địa điểm'),
      (4, 'vehicle_types', 'Loại xe'), (5, 'drivers', 'Tài xế'), (6, 'bookings', 'Booking'),
      (7, 'booking_units', 'Xe - Container'), (8, 'reminders', 'Nhắc việc'), (9, 'supplier_rates', 'Giá NVT'),
      (10, 'customer_quotes', 'Phiếu báo giá'), (11, 'customer_quote_lines', 'Dòng báo giá'),
      (12, 'unit_buy_prices', 'Giá mua theo xe')) x(n, tbl, label) order by n
  loop
    continue when jsonb_typeof(p_data->t.tbl) is distinct from 'array';
    c_ins := 0; c_upd := 0; c_keep := 0; c_skip := 0; c_off := 0;
    if t.tbl = 'customer_quote_lines' and cardinality(v_quotes) > 0 then
      -- lines of every inserted / updated quote are replaced by the file's lines
      delete from customer_quote_lines where org_id = p_org and quote_id = any(v_quotes);
    end if;
    for r in select value from jsonb_array_elements(p_data->t.tbl) loop
      begin
        res := null;
        if t.tbl = 'reminders' then
          -- a person who is not a member of this organization cannot be in charge / have completed it
          if r->>'assigned_to' is not null and not exists (select 1 from organization_members
                where org_id = p_org and user_id = (r->>'assigned_to')::uuid) then r := r || '{"assigned_to": null}'; end if;
            if r->>'completed_by' is not null and not exists (select 1 from organization_members
                where org_id = p_org and user_id = (r->>'completed_by')::uuid) then r := r || '{"completed_by": null}'; end if;
            if r->>'cancelled_by' is not null and not exists (select 1 from organization_members
                where org_id = p_org and user_id = (r->>'cancelled_by')::uuid) then r := r || '{"cancelled_by": null}'; end if;
          -- an automatic reminder (cut-off / trả rỗng / hết hạn lệnh): one open per booking and type
          if r->>'status' = 'open' and r->>'source' in ('booking_cutoff', 'booking_empty_return', 'booking_order_expiry') then
            select id into v_other from reminders where org_id = p_org and booking_id = (r->>'booking_id')::uuid
              and source = r->>'source' and status = 'open' and id <> (r->>'id')::uuid;
            if v_other is not null then
              if p_mode = 'merge' then res := 'keep';
              else
                update reminders set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
                where id = v_other;
              end if;
            end if;
          end if;
        elsif t.tbl = 'supplier_rates' then
          -- price history is never rewritten: only missing versions are added
          if exists (select 1 from supplier_rates where id = (r->>'id')::uuid) then
            if (select org_id from supplier_rates where id = (r->>'id')::uuid) <> p_org then
              raise exception 'ID % đã thuộc tổ chức khác.', r->>'id' using errcode = '42501';
            end if;
            res := 'keep';
          elsif coalesce((r->>'is_current')::boolean, false) and exists (select 1 from supplier_rates
              where rate_group_id = (r->>'rate_group_id')::uuid and is_current) then
            r := r || '{"is_current": false}';
          end if;
        elsif t.tbl = 'customer_quote_lines' then
          if not ((r->>'quote_id')::uuid = any(v_quotes)) then res := 'keep'; end if;
        elsif t.tbl = 'unit_buy_prices' then
          if r->>'trip_id' is not null and not exists (select 1 from unit_trips where id = (r->>'trip_id')::uuid and org_id = p_org) then
            res := 'skip';
          end if;
        end if;
        if res is null then res := public.restore_upsert_row(t.tbl, p_org, r, p_mode); end if;
        if t.tbl = 'customer_quotes' and res in ('insert', 'update') then v_quotes := v_quotes || (r->>'id')::uuid; end if;
        case res when 'insert' then c_ins := c_ins + 1; when 'update' then c_upd := c_upd + 1;
                 when 'skip' then c_skip := c_skip + 1; else c_keep := c_keep + 1; end case;
      exception when others then
        if not p_collect then
          raise exception '%, dòng %: %', t.label, coalesce(r->>'_row', '?'), sqlerrm using errcode = 'P0001';
        end if;
        v_errors := v_errors || jsonb_build_object('sheet', t.label, 'row', r->'_row', 'message', sqlerrm);
      end;
    end loop;

    -- "Toàn bộ": rows of this sheet missing from the file are switched off, never deleted
    if p_mode = 'full' then
      v_ids := array(select (e->>'id')::uuid from jsonb_array_elements(p_data->t.tbl) e where e->>'id' is not null);
      if t.tbl in ('customers', 'suppliers', 'locations', 'vehicle_types', 'drivers') then
        execute format('update public.%I set active = false where org_id = $1 and active and not (id = any($2))', t.tbl) using p_org, v_ids;
        get diagnostics c_off = row_count;
      elsif t.tbl = 'bookings' then
        update bookings set status = 'Cancelled' where org_id = p_org and status <> 'Cancelled' and not (id = any(v_ids));
        get diagnostics c_off = row_count;
      elsif t.tbl = 'reminders' then
        update reminders set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
        where org_id = p_org and status = 'open' and not (id = any(v_ids));
        get diagnostics c_off = row_count;
      elsif t.tbl = 'customer_quotes' then
        update customer_quotes set status = 'cancelled', cancel_reason = v_reason
        where org_id = p_org and status <> 'cancelled' and not (id = any(v_ids));
        get diagnostics c_off = row_count;
      end if;
    end if;
    v_tables := v_tables || jsonb_build_object('table', t.tbl, 'label', t.label, 'rows', jsonb_array_length(p_data->t.tbl),
      'insert', c_ins, 'update', c_upd, 'keep', c_keep, 'skip', c_skip, 'off', c_off);
  end loop;

  -- Every link must stay inside this organization
  for fk in select * from (values
      ('bookings', 'customer_id', 'customers'), ('bookings', 'supplier_id', 'suppliers'),
      ('bookings', 'pickup_location_id', 'locations'), ('bookings', 'delivery_location_id', 'locations'),
      ('bookings', 'vehicle_type_id', 'vehicle_types'), ('booking_units', 'vehicle_type_id', 'vehicle_types'),
      ('drivers', 'supplier_id', 'suppliers'), ('reminders', 'booking_id', 'bookings'), ('reminders', 'unit_id', 'booking_units'),
      ('reminders', 'customer_id', 'customers'), ('supplier_rates', 'supplier_id', 'suppliers'),
      ('customer_quotes', 'customer_id', 'customers'), ('customer_quote_lines', 'quote_id', 'customer_quotes'),
      ('unit_buy_prices', 'booking_id', 'bookings'), ('unit_buy_prices', 'unit_id', 'booking_units')) x(tbl, col, ref)
  loop
    execute format('select count(*) from public.%1$I a where a.org_id = $1 and a.%2$I is not null and not exists '
      '(select 1 from public.%3$I b where b.id = a.%2$I and b.org_id = $1)', fk.tbl, fk.col, fk.ref) into v_n using p_org;
    if v_n > 0 then
      if not p_collect then
        raise exception 'Có % dòng % liên kết tới dữ liệu ngoài tổ chức (%).', v_n, fk.tbl, fk.col using errcode = 'P0001';
      end if;
      v_errors := v_errors || jsonb_build_object('sheet', fk.tbl, 'row', null,
        'message', format('%s dòng liên kết tới dữ liệu ngoài tổ chức (%s)', v_n, fk.col));
    end if;
  end loop;

  alter table public.bookings enable trigger bookings_auto_reminders;
  alter table public.reminders enable trigger reminders_before_write;
  alter table public.reminders enable trigger reminders_notify_assignee;
  return jsonb_build_object('mode', p_mode, 'tables', v_tables, 'errors', v_errors);
end $$;
revoke execute on function public.restore_backup_run(uuid, text, jsonb, boolean) from public, anon, authenticated;

create function public.restore_backup(p_org uuid, p_mode text, p_data jsonb, p_dry_run boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
  v_total integer := 0;
begin
  if not public.has_role(p_org, array['owner']) then
    raise exception 'Chỉ chủ tổ chức được khôi phục dữ liệu.' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('merge', 'full') then
    raise exception 'Cách khôi phục không hợp lệ.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'Dữ liệu khôi phục không hợp lệ.' using errcode = '22023';
  end if;
  if p_dry_run then
    begin
      v := public.restore_backup_run(p_org, p_mode, p_data, true);
      raise exception 'preview' using errcode = 'P0R01';  -- undo everything: this was only the preview
    exception when sqlstate 'P0R01' then
      return v || '{"dry_run": true}';
    end;
  end if;
  v := public.restore_backup_run(p_org, p_mode, p_data, false);
  select coalesce(sum((e->>'insert')::int + (e->>'update')::int + (e->>'off')::int), 0) into v_total from jsonb_array_elements(v->'tables') e;
  insert into export_history (org_id, user_id, file_name, file_type, scope, scope_detail, record_count, status)
  values (p_org, auth.uid(), coalesce(nullif(p_data->>'file_name', ''), 'khong-ten.xlsx'), 'xlsx',
          'restore_' || p_mode, v->'tables', v_total, 'success');
  return v || '{"dry_run": false}';
end $$;
revoke execute on function public.restore_backup(uuid, text, jsonb, boolean) from public, anon;
grant execute on function public.restore_backup(uuid, text, jsonb, boolean) to authenticated;

commit;

-- ===== 20261220000015_members_logo.sql =====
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

-- ===== 20261221000016_contacts_stages.sql =====
-- =====================================================================
-- 0016 (Dang duyệt 21/12/2026):
--  1. Nhà vận tải: Tên công ty, Người liên hệ, SĐT người liên hệ (giống Khách hàng, migration 0010).
--  2. Địa điểm: Người liên hệ, SĐT, Vị trí (link bản đồ).
--  3. Giai đoạn xe / cont cho MỌI booking (trước chỉ Brotex nội địa) + giai đoạn mới "Chờ kiểm hoá":
--     Chờ đóng hàng · Đã đóng hàng · Chờ kiểm hoá · Đang neo chờ CO · Đang giao hàng · Đã giao hàng
--     (kiểm hoá và neo chờ CO là tuỳ chọn). Lần điều xe (unit_trips) vẫn chỉ cho Brotex.
--     set_unit_stage giữ trạng thái xe khớp giai đoạn (Đang giao hàng -> Đang vận chuyển, Đã giao hàng -> Đã giao).
-- * Chỉ thêm cột tuỳ chọn; không đổi / xoá dữ liệu cũ.
-- Rollback: supabase/rollback/20261221000016_contacts_stages_down.sql
-- =====================================================================

begin;

-- ---------- 1. Nhà vận tải ------------------------------------------------------------
alter table public.suppliers
  add column company_name text constraint suppliers_company_name_len check (company_name is null or char_length(company_name) <= 200),
  add column contact_name text constraint suppliers_contact_name_len check (contact_name is null or char_length(contact_name) <= 100),
  add column contact_phone text constraint suppliers_contact_phone_len check (contact_phone is null or char_length(contact_phone) <= 30);
comment on column public.suppliers.company_name is 'Tên công ty đầy đủ (tên ngắn dùng trong booking là cột name)';
comment on column public.suppliers.contact_name is 'Người liên hệ';
comment on column public.suppliers.contact_phone is 'SĐT người liên hệ';

-- ---------- 2. Địa điểm ---------------------------------------------------------------
alter table public.locations
  add column contact_name text constraint locations_contact_name_len check (contact_name is null or char_length(contact_name) <= 100),
  add column contact_phone text constraint locations_contact_phone_len check (contact_phone is null or char_length(contact_phone) <= 30),
  add column map_url text constraint locations_map_url_ok
    check (map_url is null or (char_length(map_url) <= 500 and map_url ~* '^https?://[^[:space:]]+$'));
comment on column public.locations.contact_name is 'Người liên hệ tại địa điểm';
comment on column public.locations.contact_phone is 'SĐT người liên hệ tại địa điểm';
comment on column public.locations.map_url is 'Vị trí: link bản đồ (Google Maps…)';

-- ---------- 2b. Khách hàng: vị trí (link bản đồ) -------------------------------------
alter table public.customers
  add column map_url text constraint customers_map_url_ok
    check (map_url is null or (char_length(map_url) <= 500 and map_url ~* '^https?://[^[:space:]]+$'));
comment on column public.customers.map_url is 'Vị trí khách hàng: link bản đồ (Google Maps…)';

-- ---------- 3. Giai đoạn cho mọi xe / cont --------------------------------------------
alter table public.booking_units drop constraint booking_units_cont_stage_check;
alter table public.booking_units add constraint booking_units_cont_stage_check
  check (cont_stage in ('waiting_pack', 'packed', 'waiting_inspection', 'waiting_co', 'waiting_delivery', 'delivered'));

-- Before 0016 only Brotex Domestic bookings could carry a stage.
drop trigger booking_units_brotex_check on public.booking_units;
drop function public.booking_units_brotex_check();

-- Stage + times, version-checked; the vehicle status follows the stage.
create or replace function public.set_unit_stage(p_unit uuid, p_version integer, p_stage text,
  p_packed_at timestamptz default null, p_delivered_at timestamptz default null) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare u booking_units; v_packed timestamptz; v_delivered timestamptz; v_status text;
begin
  select * into u from booking_units where id = p_unit;
  if not found or not public.can_edit(u.org_id) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;
  if p_stage is null or p_stage not in ('waiting_pack', 'packed', 'waiting_inspection', 'waiting_co', 'waiting_delivery', 'delivered') then
    raise exception 'Giai đoạn không hợp lệ.' using errcode = '22023';
  end if;
  if u.status = 'Cancelled' then
    raise exception 'Xe / cont đã huỷ, không đổi giai đoạn được.' using errcode = '23514';
  end if;
  v_packed    := case when p_stage = 'waiting_pack' then null else coalesce(p_packed_at, u.packed_at) end;
  v_delivered := case when p_stage = 'delivered' then coalesce(p_delivered_at, u.delivered_at) end;
  if p_stage <> 'waiting_pack' and v_packed is null then
    raise exception 'Cần nhập ngày giờ đóng hàng.' using errcode = '23514';
  end if;
  if p_stage = 'delivered' and v_delivered is null then
    raise exception 'Cần nhập ngày giờ giao hàng.' using errcode = '23514';
  end if;
  if v_delivered < v_packed then
    raise exception 'Ngày giờ giao hàng không được trước ngày giờ đóng hàng.' using errcode = '23514';
  end if;
  v_status := case
    when p_stage = 'delivered' then case when u.status = 'Completed' then u.status else 'Delivered' end
    when p_stage = 'waiting_delivery' then 'In Transit'
    when u.status in ('In Transit', 'Delivered', 'Completed')
      then case when u.driver_name is not null or u.truck_plate is not null then 'Dispatched' else 'Confirmed' end
    else u.status end;
  update booking_units set cont_stage = p_stage, packed_at = v_packed, delivered_at = v_delivered, status = v_status
  where id = p_unit and version = p_version returning * into u;
  if not found then
    raise exception 'CONFLICT: Đã có người thay đổi xe / cont này, vui lòng tải lại.' using errcode = 'PT409';
  end if;
  return to_jsonb(u);
end $$;
revoke execute on function public.set_unit_stage(uuid, integer, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.set_unit_stage(uuid, integer, text, timestamptz, timestamptz) to authenticated;

commit;

-- ===== 20261222000017_quarantine_lots.sql =====
-- =====================================================================
-- Trang Kiểm dịch (Dang duyệt 22/12/2026): mỗi dòng là một lần nộp hồ sơ kiểm dịch của một khách (VD Beauty).
-- * public.quarantine_lots: ngày nộp KD, mã số lô KD, số lô, phí KD (có hoá đơn), phí DV OPS, phí chi hộ, ghi chú,
--   done = đã kiểm dịch xong (Dang 22/12: tick Xong → xuống nhóm Đã hoàn thành, tổng riêng).
--   Cột "total" = tổng 3 loại phí, database tự tính.
-- * Bảng mới, KHÔNG đổi bảng nào đang có.
-- * Quyền như các danh sách khác: đọc = mọi thành viên; thêm / sửa / xoá = chủ, quản trị, nhân viên (không phải "chỉ xem");
--   người chưa đăng nhập không có quyền gì. Mọi thay đổi có lịch sử (audit_logs).
-- Rollback: supabase/rollback/20261222000017_quarantine_lots_down.sql
-- =====================================================================
begin;

create table public.quarantine_lots (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  customer_name text not null check (btrim(customer_name) <> '' and char_length(customer_name) <= 200),
  filed_on      date not null,
  lot_code      text check (lot_code is null or char_length(lot_code) <= 100),
  lot_count     integer check (lot_count is null or lot_count between 0 and 100000),
  fee_kd        numeric(14,0) check (fee_kd is null or fee_kd >= 0),
  fee_ops       numeric(14,0) check (fee_ops is null or fee_ops >= 0),
  fee_advance   numeric(14,0) check (fee_advance is null or fee_advance >= 0),
  total         numeric(15,0) generated always as (coalesce(fee_kd, 0) + coalesce(fee_ops, 0) + coalesce(fee_advance, 0)) stored,
  notes         text check (notes is null or char_length(notes) <= 1000),
  done          boolean not null default false,
  version       integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) default auth.uid(),
  updated_by    uuid references public.profiles(id) default auth.uid()
);
create index quarantine_lots_org_idx on public.quarantine_lots (org_id, customer_name, filed_on desc);

create function public.quarantine_lots_before_write() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.org_id := old.org_id; new.created_at := old.created_at; new.created_by := old.created_by;
  end if;
  new.customer_name := btrim(new.customer_name);
  new.lot_code := nullif(btrim(new.lot_code), '');
  new.notes := nullif(btrim(new.notes), '');
  return new;
end $$;
create trigger quarantine_lots_before_write before insert or update on public.quarantine_lots
for each row execute function public.quarantine_lots_before_write();
create trigger quarantine_lots_touch before update on public.quarantine_lots for each row execute function public.touch_row();
create trigger quarantine_lots_audit after insert or update or delete on public.quarantine_lots for each row execute function public.audit_changes();
revoke execute on function public.quarantine_lots_before_write() from public, anon, authenticated;

alter table public.quarantine_lots enable row level security;
create policy quarantine_lots_read on public.quarantine_lots for select to authenticated using (public.is_member(org_id));
create policy quarantine_lots_insert on public.quarantine_lots for insert to authenticated with check (public.can_edit(org_id));
create policy quarantine_lots_update on public.quarantine_lots for update to authenticated
  using (public.can_edit(org_id)) with check (public.can_edit(org_id));
create policy quarantine_lots_delete on public.quarantine_lots for delete to authenticated using (public.can_edit(org_id));
revoke all on public.quarantine_lots from public, anon, authenticated;
grant select, insert, update, delete on public.quarantine_lots to authenticated;

commit;

-- ===== 20261222000018_port_fees.sql =====
-- =====================================================================
-- Phí cảng & cược cont (Dang duyệt 22/12/2026, mock /mnt/project-files/mock-mobile/phi-cang-cuoc.html).
-- * public.port_fees: mỗi dòng là một khoản phí của booking (thường là hàng nhập khẩu): ngày chi, cont (trống = hàng lẻ CFS),
--   loại phí, nơi thu (cảng / depot), ai trả (Mình chi = có hoá đơn, thu lại khách / Khách tự trả = chỉ ghi để biết),
--   số tiền, số hoá đơn, đã thu khách, trạng thái cược (Đang giữ / Đã hoàn + ngày hoàn), ghi chú.
-- * Loại phí: import_delivery = Phí giao cont hàng nhập (gộp lưu bãi + nâng hạ), repair_deposit = Cược sửa chữa cont,
--   repair_fee = Phí sửa chữa cont, other = Phí khác. Cược bị trừ (hiếm) ghi ở Ghi chú.
-- * Bảng mới, KHÔNG đổi bảng nào đang có. Quyền như quarantine_lots: đọc = thành viên; thêm / sửa / xoá = can_edit; audit; version.
-- Rollback: supabase/rollback/20261222000018_port_fees_down.sql
-- =====================================================================
begin;

create table public.port_fees (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  booking_id    uuid not null references public.bookings(id) on delete cascade,
  unit_id       uuid references public.booking_units(id) on delete set null,
  paid_on       date not null,
  fee_kind      text not null default 'import_delivery'
                check (fee_kind in ('import_delivery', 'repair_deposit', 'repair_fee', 'other')),
  place         text check (place is null or char_length(place) <= 200),
  payer         text not null default 'us' check (payer in ('us', 'customer')),
  amount        numeric(14,0) check (amount is null or amount >= 0),
  invoice_no    text check (invoice_no is null or char_length(invoice_no) <= 100),
  collected     boolean not null default false,
  deposit_state text check (deposit_state is null or deposit_state in ('holding', 'refunded')),
  refunded_on   date,
  notes         text check (notes is null or char_length(notes) <= 1000),
  version       integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) default auth.uid(),
  updated_by    uuid references public.profiles(id) default auth.uid()
);
create index port_fees_org_idx on public.port_fees (org_id, paid_on desc);
create index port_fees_booking_idx on public.port_fees (booking_id);

create function public.port_fees_before_write() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.org_id := old.org_id; new.booking_id := old.booking_id; new.created_at := old.created_at; new.created_by := old.created_by;
  end if;
  if not exists (select 1 from bookings b where b.id = new.booking_id and b.org_id = new.org_id) then
    raise exception 'Booking không thuộc tổ chức này' using errcode = '23514';
  end if;
  if new.unit_id is not null and not exists (select 1 from booking_units u where u.id = new.unit_id and u.booking_id = new.booking_id) then
    raise exception 'Cont không thuộc booking này' using errcode = '23514';
  end if;
  new.place := nullif(btrim(new.place), '');
  new.invoice_no := nullif(btrim(new.invoice_no), '');
  new.notes := nullif(btrim(new.notes), '');
  -- Khách tự trả: chỉ ghi để biết, không có "đã thu khách"
  if new.payer = 'customer' then new.collected := false; end if;
  -- Chỉ cược mới có trạng thái; cược mới mặc định Đang giữ; ngày hoàn chỉ khi Đã hoàn
  if new.fee_kind <> 'repair_deposit' then new.deposit_state := null;
  elsif new.deposit_state is null then new.deposit_state := 'holding';
  end if;
  if new.deposit_state is distinct from 'refunded' then new.refunded_on := null; end if;
  return new;
end $$;
create trigger port_fees_before_write before insert or update on public.port_fees
for each row execute function public.port_fees_before_write();
create trigger port_fees_touch before update on public.port_fees for each row execute function public.touch_row();
create trigger port_fees_audit after insert or update or delete on public.port_fees for each row execute function public.audit_changes();
revoke execute on function public.port_fees_before_write() from public, anon, authenticated;

alter table public.port_fees enable row level security;
create policy port_fees_read on public.port_fees for select to authenticated using (public.is_member(org_id));
create policy port_fees_insert on public.port_fees for insert to authenticated with check (public.can_edit(org_id));
create policy port_fees_update on public.port_fees for update to authenticated
  using (public.can_edit(org_id)) with check (public.can_edit(org_id));
create policy port_fees_delete on public.port_fees for delete to authenticated using (public.can_edit(org_id));
revoke all on public.port_fees from public, anon, authenticated;
grant select, insert, update, delete on public.port_fees to authenticated;

commit;

-- ===== 20261222000019_sync_booking_dates.sql =====
-- Migration 0019 (Dang 22/12/2026): ngày đóng / giao của booking, của từng xe và của lần điều xe Brotex luôn khớp nhau.
--
-- Trước đây ngày đóng nằm ở 3 chỗ và có thể lệch:
--   bookings.transport_at        ngày đóng (Pickup với hàng nhập) chung của booking
--   booking_units.pickup_at      ngày đóng của từng xe / cont;  booking_units.delivery_at  ngày giao của từng xe
--   unit_trips.trip_at           ngày của lần điều xe Brotex đang thực hiện (đóng = pack, giao = deliver)
-- Từ migration này, database tự giữ khớp:
--   1. Đổi ngày của lần điều xe đang thực hiện  -> ngày đóng / giao của cont đổi theo.
--   2. Đổi ngày đóng / giao của xe               -> ngày của lần điều xe đang thực hiện (mới nhất) đổi theo;
--      lần đã thay / đã huỷ giữ nguyên như lịch sử.
--   3. Thêm / sửa / huỷ / xoá xe                 -> ngày đóng chung của booking = ngày đóng SỚM NHẤT của các xe chưa huỷ.
--      Booking chưa có xe nào có ngày đóng thì giữ nguyên ngày của booking.
-- Và sửa MỘT LẦN các dòng đang lệch (xem trước bằng acceptance/0019_0020_xem_truoc.sql):
--   a. Cont Brotex: ngày của xe khác ngày của lần điều xe đang thực hiện -> lấy bên được sửa SAU CÙNG (updated_at).
--   b. Booking: ngày đóng chung khác ngày đóng sớm nhất của các xe chưa huỷ -> lấy ngày của xe.
-- Dang 22/12 thêm: rà các trường khác cũng lưu ở nhiều nơi:
--   4. Nhắc việc lấy hạn từ giờ của booking / xe (chưa xong) -> hạn và giờ nhắc dời theo khi giờ đó đổi.
--   5. Đổi tên khách / nhà vận tải / địa điểm / loại xe trong Danh mục -> tên chép trong booking và xe đổi theo
--      (trước đây tên cũ ở lại, lần sửa booking sau mất luôn liên kết, booking Brotex có thể mất luồng Brotex).
--      Lần điều xe Brotex giữ nguyên tên nhà vận tải như lịch sử.
--   c. Cont Brotex: tài xế / SĐT / biển số của cont khác lần điều xe đang thực hiện mới nhất -> lấy theo lần điều xe.
--   d. Nhắc việc chưa xong lấy hạn từ giờ booking / xe mà đang lệch -> theo giờ hiện tại của booking / xe.
--   e. Booking / xe có liên kết Danh mục mà tên chép khác tên trong Danh mục (khác chữ, không tính hoa / thường) -> theo Danh mục.
-- Mọi thay đổi đều ghi vào lịch sử (audit_logs) và tăng version như sửa tay. Không đổi cột, không xoá dữ liệu.
-- Rollback (rollback/20261222000019_sync_booking_dates_down.sql) gỡ phần tự đồng bộ; ngày đã sửa ở bước a/b giữ nguyên
-- (muốn trả lại đúng như cũ thì khôi phục bản sao lưu pg_dump chụp trước khi chạy).

begin;

-- ---------- 1. Hàm tính ngày đóng của booking từ các xe ----------
create function public.booking_pack_at(p_booking uuid) returns timestamptz
language sql stable security invoker set search_path = public as $$
  select min(u.pickup_at) from public.booking_units u
  where u.booking_id = p_booking and u.status <> 'Cancelled' and u.pickup_at is not null
$$;
revoke execute on function public.booking_pack_at(uuid) from public, anon;
grant execute on function public.booking_pack_at(uuid) to authenticated;

-- Đặt ngày đóng chung = ngày đóng sớm nhất của xe; không có xe nào có ngày thì giữ nguyên.
-- security definer: chạy trong trigger sau khi người dùng đã sửa xe hợp lệ; chỉ đụng đúng booking của xe đó.
create function public.sync_booking_pack_at(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v timestamptz;
begin
  if p_booking is null then return; end if;
  v := public.booking_pack_at(p_booking);
  if v is null then return; end if;
  update public.bookings set transport_at = v where id = p_booking and transport_at is distinct from v;
end $$;
revoke execute on function public.sync_booking_pack_at(uuid) from public, anon, authenticated;

-- ---------- 2. Xe đổi -> lần điều xe đang thực hiện + booking ----------
create function public.booking_units_sync_dates() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'DELETE' then
    if tg_op = 'UPDATE' and new.pickup_at is not null and new.pickup_at is distinct from old.pickup_at then
      update public.unit_trips set trip_at = new.pickup_at
      where unit_id = new.id and purpose = 'pack' and state = 'active' and trip_at is distinct from new.pickup_at
        and trip_no = (select max(trip_no) from public.unit_trips where unit_id = new.id and purpose = 'pack' and state = 'active');
    end if;
    if tg_op = 'UPDATE' and new.delivery_at is not null and new.delivery_at is distinct from old.delivery_at then
      update public.unit_trips set trip_at = new.delivery_at
      where unit_id = new.id and purpose = 'deliver' and state = 'active' and trip_at is distinct from new.delivery_at
        and trip_no = (select max(trip_no) from public.unit_trips where unit_id = new.id and purpose = 'deliver' and state = 'active');
    end if;
    if tg_op = 'UPDATE' and new.pickup_at is distinct from old.pickup_at then
      perform public.reminders_follow_time('unit_pickup', new.booking_id, new.id, new.pickup_at);
    end if;
    if tg_op = 'UPDATE' and new.delivery_at is distinct from old.delivery_at then
      perform public.reminders_follow_time('unit_delivery', new.booking_id, new.id, new.delivery_at);
    end if;
    perform public.sync_booking_pack_at(new.booking_id);
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.booking_id is distinct from new.booking_id) then
    perform public.sync_booking_pack_at(old.booking_id);
  end if;
  return null;
end $$;
revoke execute on function public.booking_units_sync_dates() from public, anon, authenticated;
create trigger booking_units_sync_dates
after insert or delete or update of pickup_at, delivery_at, status, booking_id on public.booking_units
for each row execute function public.booking_units_sync_dates();

-- ---------- 3. Lần điều xe đang thực hiện đổi / mới -> ngày của cont ----------
create function public.unit_trips_sync_dates() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.state <> 'active' then return null; end if;
  if new.purpose = 'pack' then
    update public.booking_units set pickup_at = new.trip_at where id = new.unit_id and pickup_at is distinct from new.trip_at;
  else
    update public.booking_units set delivery_at = new.trip_at where id = new.unit_id and delivery_at is distinct from new.trip_at;
  end if;
  return null;
end $$;
revoke execute on function public.unit_trips_sync_dates() from public, anon, authenticated;
create trigger unit_trips_sync_dates after insert or update of trip_at, state on public.unit_trips
for each row execute function public.unit_trips_sync_dates();

-- ---------- 3b. Nhắc việc lấy hạn từ giờ của booking / xe: dời theo ----------
create function public.reminders_follow_time(p_source text, p_booking uuid, p_unit uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_at is null then return; end if;
  update public.reminders r
     set remind_at = case when r.remind_at is not null and r.due_at is not null then r.remind_at + (p_at - r.due_at) else r.remind_at end,
         due_at = p_at
   where r.status = 'open' and r.source = p_source and r.due_at is distinct from p_at
     and case when p_unit is null then r.booking_id = p_booking else r.unit_id = p_unit end;
end $$;
revoke execute on function public.reminders_follow_time(text, uuid, uuid, timestamptz) from public, anon, authenticated;

create function public.bookings_follow_time() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.reminders_follow_time('booking_transport', new.id, null, new.transport_at);
  return null;
end $$;
revoke execute on function public.bookings_follow_time() from public, anon, authenticated;
create trigger bookings_follow_time after update of transport_at on public.bookings
for each row when (new.transport_at is distinct from old.transport_at) execute function public.bookings_follow_time();

-- ---------- 3c. Đổi tên trong Danh mục -> tên chép trong booking / xe đổi theo ----------
create function public.master_rename_follow() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'customers' then
    update public.bookings set customer_name = new.name where customer_id = new.id and customer_name is distinct from new.name;
  elsif tg_table_name = 'suppliers' then
    update public.bookings set supplier_name = new.name where supplier_id = new.id and supplier_name is distinct from new.name;
  elsif tg_table_name = 'locations' then
    update public.bookings set pickup_location = new.name where pickup_location_id = new.id and pickup_location is distinct from new.name;
    update public.bookings set delivery_location = new.name where delivery_location_id = new.id and delivery_location is distinct from new.name;
  elsif tg_table_name = 'vehicle_types' then
    update public.bookings set vehicle_type = new.name where vehicle_type_id = new.id and vehicle_type is distinct from new.name;
    update public.booking_units set vehicle_type = new.name where vehicle_type_id = new.id and vehicle_type is distinct from new.name;
  end if;
  return null;
end $$;
revoke execute on function public.master_rename_follow() from public, anon, authenticated;
create trigger customers_rename_follow after update of name on public.customers
for each row when (new.name is distinct from old.name) execute function public.master_rename_follow();
create trigger suppliers_rename_follow after update of name on public.suppliers
for each row when (new.name is distinct from old.name) execute function public.master_rename_follow();
create trigger locations_rename_follow after update of name on public.locations
for each row when (new.name is distinct from old.name) execute function public.master_rename_follow();
create trigger vehicle_types_rename_follow after update of name on public.vehicle_types
for each row when (new.name is distinct from old.name) execute function public.master_rename_follow();

-- ---------- 4. Sửa một lần các dòng đang lệch ----------
-- a. Cont Brotex: lấy bên được sửa sau cùng. Bên thắng là lần điều xe -> sửa xe (trigger 2 thấy đã khớp, không vòng lại).
update public.booking_units u set pickup_at = t.trip_at
from public.unit_trips t
where t.unit_id = u.id and t.purpose = 'pack' and t.state = 'active'
  and u.pickup_at is distinct from t.trip_at and (u.pickup_at is null or t.updated_at > u.updated_at);
update public.booking_units u set delivery_at = t.trip_at
from public.unit_trips t
where t.unit_id = u.id and t.purpose = 'deliver' and t.state = 'active'
  and u.delivery_at is distinct from t.trip_at and (u.delivery_at is null or t.updated_at > u.updated_at);
update public.unit_trips t set trip_at = u.pickup_at
from public.booking_units u
where t.unit_id = u.id and t.purpose = 'pack' and t.state = 'active' and u.pickup_at is not null and t.trip_at is distinct from u.pickup_at;
update public.unit_trips t set trip_at = u.delivery_at
from public.booking_units u
where t.unit_id = u.id and t.purpose = 'deliver' and t.state = 'active' and u.delivery_at is not null and t.trip_at is distinct from u.delivery_at;

-- b. Booking: ngày đóng chung = ngày đóng sớm nhất của xe chưa huỷ.
update public.bookings b set transport_at = m.pack_at
from (select booking_id, min(pickup_at) as pack_at from public.booking_units
      where status <> 'Cancelled' and pickup_at is not null group by booking_id) m
where m.booking_id = b.id and b.transport_at is distinct from m.pack_at;

-- c. Cont Brotex: tài xế / SĐT / biển số theo lần điều xe đang thực hiện mới nhất.
update public.booking_units u set driver_name = t.driver_name, driver_phone = t.driver_phone, truck_plate = t.truck_plate
from (select distinct on (unit_id) unit_id, driver_name, driver_phone, truck_plate from public.unit_trips
      where state = 'active' order by unit_id, trip_no desc) t
where t.unit_id = u.id and (u.driver_name, u.driver_phone, u.truck_plate) is distinct from (t.driver_name, t.driver_phone, t.truck_plate);

-- d. Nhắc việc chưa xong lấy hạn từ giờ booking / xe.
update public.reminders r
   set remind_at = case when r.remind_at is not null and r.due_at is not null then r.remind_at + (b.transport_at - r.due_at) else r.remind_at end,
       due_at = b.transport_at
  from public.bookings b
 where r.status = 'open' and r.source = 'booking_transport' and r.booking_id = b.id
   and b.transport_at is not null and r.due_at is distinct from b.transport_at;
update public.reminders r
   set remind_at = case when r.remind_at is not null and r.due_at is not null
                        then r.remind_at + ((case r.source when 'unit_pickup' then u.pickup_at else u.delivery_at end) - r.due_at) else r.remind_at end,
       due_at = case r.source when 'unit_pickup' then u.pickup_at else u.delivery_at end
  from public.booking_units u
 where r.status = 'open' and r.source in ('unit_pickup', 'unit_delivery') and r.unit_id = u.id
   and (case r.source when 'unit_pickup' then u.pickup_at else u.delivery_at end) is not null
   and r.due_at is distinct from (case r.source when 'unit_pickup' then u.pickup_at else u.delivery_at end);

-- e. Tên chép theo Danh mục (chỉ khi khác chữ; khác hoa / thường thì để nguyên).
update public.bookings b set customer_name = c.name from public.customers c
 where b.customer_id = c.id and lower(btrim(b.customer_name)) <> lower(btrim(c.name));
update public.bookings b set supplier_name = c.name from public.suppliers c
 where b.supplier_id = c.id and lower(btrim(coalesce(b.supplier_name, ''))) <> lower(btrim(c.name));
update public.bookings b set pickup_location = c.name from public.locations c
 where b.pickup_location_id = c.id and lower(btrim(coalesce(b.pickup_location, ''))) <> lower(btrim(c.name));
update public.bookings b set delivery_location = c.name from public.locations c
 where b.delivery_location_id = c.id and lower(btrim(coalesce(b.delivery_location, ''))) <> lower(btrim(c.name));
update public.bookings b set vehicle_type = c.name from public.vehicle_types c
 where b.vehicle_type_id = c.id and lower(btrim(coalesce(b.vehicle_type, ''))) <> lower(btrim(c.name));
update public.booking_units b set vehicle_type = c.name from public.vehicle_types c
 where b.vehicle_type_id = c.id and lower(btrim(coalesce(b.vehicle_type, ''))) <> lower(btrim(c.name));

commit;

-- ===== 20261222000020_booking_status_follow_units.sql =====
-- Migration 0020 (Dang 22/12/2026 "Làm luôn 0020"): trạng thái booking tự cập nhật theo xe NGAY TRONG DATABASE.
-- Trước đây quy tắc này (src/lib/status.ts autoBookingStatus) chỉ chạy khi người có quyền sửa mở trang booking,
-- nên danh sách có thể còn "Chưa giao" dù mọi xe đã giao. Quy tắc giữ y như cũ:
--   * Booking đã huỷ (tay) thì giữ nguyên.
--   * Mọi xe huỷ                         -> booking Huỷ chuyến (Cancelled).
--   * Mọi xe còn chạy đã giao / hoàn tất  -> booking Đã giao (Delivered) (đang Đã giao / Hoàn tất thì giữ).
--   * Booking đang Đã giao / Hoàn tất mà còn xe chưa giao -> về giai đoạn của xe chậm nhất.
--   * Còn lại giữ nguyên.
-- Chạy mỗi khi thêm / xoá / đổi trạng thái xe. Sửa một lần các booking đang lệch (xem trước: acceptance/0019_0020_xem_truoc.sql mục f).
-- Mọi thay đổi ghi lịch sử (audit_logs) và tăng version như sửa tay. Rollback gỡ phần tự cập nhật; trạng thái đã sửa giữ nguyên.

begin;

create function public.booking_flow_rank(p_status text) returns integer
language sql immutable set search_path = public as $$
  select array_position(array['New','Pending','Confirmed','Dispatched','In Transit','Delivered','Completed'], p_status) - 1
$$;
revoke execute on function public.booking_flow_rank(text) from public, anon;
grant execute on function public.booking_flow_rank(text) to authenticated;

-- Trạng thái booking nên có theo xe; null = không cần đổi. Giống autoBookingStatus trong src/lib/status.ts.
create function public.auto_booking_status(p_booking uuid) returns text
language plpgsql stable security invoker set search_path = public as $$
declare v_cur text; n_all int; n_active int; n_done int; v_stage text;
begin
  select status into v_cur from public.bookings where id = p_booking;
  if v_cur is null or v_cur = 'Cancelled' then return null; end if;
  select count(*), count(*) filter (where status <> 'Cancelled'),
         count(*) filter (where status <> 'Cancelled' and public.booking_flow_rank(status) >= 5)
    into n_all, n_active, n_done
    from public.booking_units where booking_id = p_booking;
  if n_all = 0 then return null; end if;
  if n_active = 0 then return 'Cancelled'; end if;
  if n_done = n_active then
    return case when public.booking_flow_rank(v_cur) >= 5 then null else 'Delivered' end;
  end if;
  if public.booking_flow_rank(v_cur) < 5 then return null; end if;
  select status into v_stage from public.booking_units
   where booking_id = p_booking and status <> 'Cancelled' order by public.booking_flow_rank(status) limit 1;
  return v_stage;
end $$;
revoke execute on function public.auto_booking_status(uuid) from public, anon;
grant execute on function public.auto_booking_status(uuid) to authenticated;

create function public.sync_booking_status(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if p_booking is null then return; end if;
  v := public.auto_booking_status(p_booking);
  if v is not null then
    update public.bookings set status = v where id = p_booking and status is distinct from v;
  end if;
end $$;
revoke execute on function public.sync_booking_status(uuid) from public, anon, authenticated;

create function public.booking_units_sync_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'DELETE' then perform public.sync_booking_status(new.booking_id); end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.booking_id is distinct from new.booking_id) then
    perform public.sync_booking_status(old.booking_id);
  end if;
  return null;
end $$;
revoke execute on function public.booking_units_sync_status() from public, anon, authenticated;
create trigger booking_units_sync_status after insert or delete or update of status, booking_id on public.booking_units
for each row execute function public.booking_units_sync_status();

-- Sửa một lần các booking đang lệch
update public.bookings b set status = x.v
  from (select id, public.auto_booking_status(id) v from public.bookings) x
 where x.id = b.id and x.v is not null and b.status is distinct from x.v;

commit;

-- ===== 20261222000021_laptop_booking_board.sql =====
-- Migration 0021 (Dang duyệt 22/12/2026 "Duyệt mẫu, sửa app", mẫu docs/mock/laptop-moi): dữ liệu cho màn hình booking mới trên laptop.
--   1. Từng xe / cont: tick Xin CO, Kiểm dịch (cạnh Kiểm hoá đã có) + mốc riêng từng xe: giờ cắt máng, hạn trả rỗng, hạn lệnh.
--   2. Mốc riêng từng xe luôn khớp với mốc chung của booking (điện thoại, Lịch, nhắc việc vẫn dùng mốc chung):
--      * mốc chung = mốc SỚM NHẤT của các xe chưa huỷ (nhắc việc tự động của booking chạy như cũ);
--      * xe có mốc TRỄ hơn mốc chung thì có thêm nhắc việc riêng của xe đó, để không sót (vd xe 1 trả rỗng 28/12, xe 2 trả 30/12);
--      * đổi mốc chung trên điện thoại -> các xe đang theo mốc chung đổi theo; xe có mốc riêng khác thì giữ.
--   3. Loại hình "Khác" + ô gõ tay (transport_type = 'Other', transport_type_other).
--   4. Phí & cược: thêm loại Phí nâng hạ (lift), Cược cont (cont_deposit), Phí phát sinh (extra). Cược cont có Đang giữ / Đã hoàn như cược sửa chữa.
-- Dữ liệu cũ: chép mốc chung của booking xuống các xe chưa huỷ; cont Brotex chưa giao được tick sẵn Xin CO. Không xoá gì.
-- Rollback: supabase/rollback/20261222000021_laptop_booking_board_down.sql

begin;

-- ---------- 1. Cột mới của xe / cont ----------
alter table public.booking_units
  add column need_co         boolean not null default false,
  add column need_quarantine boolean not null default false,
  add column cutoff_at       timestamptz,
  add column empty_return_at timestamptz,
  add column order_expiry_at timestamptz;
comment on column public.booking_units.need_co is 'Xin CO: có thêm bước Neo chờ CO';
comment on column public.booking_units.need_quarantine is 'Kiểm dịch';
comment on column public.booking_units.cutoff_at is 'Giờ cắt máng của xe / cont';
comment on column public.booking_units.empty_return_at is 'Hạn trả rỗng của cont';
comment on column public.booking_units.order_expiry_at is 'Hạn lệnh của cont';

-- ---------- 2. Loại hình Khác ----------
alter table public.bookings drop constraint bookings_transport_type_check;
alter table public.bookings add constraint bookings_transport_type_check
  check (transport_type in ('Import', 'Export', 'Domestic', 'Other'));
alter table public.bookings add column transport_type_other text
  constraint bookings_transport_type_other_len check (transport_type_other is null or char_length(transport_type_other) <= 60);
comment on column public.bookings.transport_type_other is 'Tên loại hình gõ tay khi transport_type = Other';

-- ---------- 3. Loại phí mới ----------
alter table public.port_fees drop constraint port_fees_fee_kind_check;
alter table public.port_fees add constraint port_fees_fee_kind_check
  check (fee_kind in ('import_delivery', 'lift', 'cont_deposit', 'repair_deposit', 'repair_fee', 'extra', 'other'));

create or replace function public.port_fees_before_write() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.org_id := old.org_id; new.booking_id := old.booking_id; new.created_at := old.created_at; new.created_by := old.created_by;
  end if;
  if not exists (select 1 from bookings b where b.id = new.booking_id and b.org_id = new.org_id) then
    raise exception 'Booking không thuộc tổ chức này' using errcode = '23514';
  end if;
  if new.unit_id is not null and not exists (select 1 from booking_units u where u.id = new.unit_id and u.booking_id = new.booking_id) then
    raise exception 'Cont không thuộc booking này' using errcode = '23514';
  end if;
  new.place := nullif(btrim(new.place), '');
  new.invoice_no := nullif(btrim(new.invoice_no), '');
  new.notes := nullif(btrim(new.notes), '');
  -- Khách tự trả: chỉ ghi để biết, không có "đã thu khách"
  if new.payer = 'customer' then new.collected := false; end if;
  -- Chỉ cược (cược cont, cược sửa chữa) mới có trạng thái; cược mới mặc định Đang giữ; ngày hoàn chỉ khi Đã hoàn
  if new.fee_kind not in ('cont_deposit', 'repair_deposit') then new.deposit_state := null;
  elsif new.deposit_state is null then new.deposit_state := 'holding';
  end if;
  if new.deposit_state is distinct from 'refunded' then new.refunded_on := null; end if;
  return new;
end $$;

-- ---------- 4. Nhắc việc riêng của từng xe ----------
alter table public.reminders drop constraint reminders_source_check;
alter table public.reminders add constraint reminders_source_check
  check (source in ('manual', 'booking_transport', 'unit_pickup', 'unit_delivery',
                    'booking_cutoff', 'booking_empty_return', 'booking_order_expiry',
                    'unit_cutoff', 'unit_empty_return', 'unit_order_expiry'));
create unique index reminders_one_open_auto_unit on public.reminders (unit_id, source)
  where status = 'open' and source in ('unit_cutoff', 'unit_empty_return', 'unit_order_expiry');

-- ---------- 5. Dữ liệu cũ (trước khi có trigger đồng bộ) ----------
update public.booking_units u
   set cutoff_at = b.cutoff_at, empty_return_at = b.empty_return_at, order_expiry_at = b.order_expiry_at
  from public.bookings b
 where b.id = u.booking_id and u.status <> 'Cancelled'
   and (b.cutoff_at is not null or b.empty_return_at is not null or b.order_expiry_at is not null);
update public.booking_units u set need_co = true
 where u.status not in ('Delivered', 'Completed', 'Cancelled') and public.is_brotex_booking(u.booking_id);

-- ---------- 6. Đồng bộ mốc xe <-> booking ----------
-- Khôi phục từ file sao lưu (0014) tắt trigger bookings_auto_reminders để giữ nguyên dữ liệu trong file: phần dưới cũng nghỉ theo.
create function public.deadline_sync_on() returns boolean
language sql stable set search_path = public, pg_catalog as $$
  select not exists (select 1 from pg_trigger where tgrelid = 'public.bookings'::regclass
                     and tgname = 'bookings_auto_reminders' and tgenabled = 'D')
$$;
revoke execute on function public.deadline_sync_on() from public, anon, authenticated;

-- p_cleared: mốc vừa bị xoá khỏi một xe; không còn xe nào có mốc đó thì xoá luôn mốc chung.
create function public.sync_booking_deadlines(p_booking uuid, p_cleared text[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  c_reason constant text := 'Mốc ngày của xe đã đổi hoặc đã xoá';
  m record; b bookings; d record; r reminders;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null then return; end if;
  select min(cutoff_at) as cut, min(empty_return_at) as ret, min(order_expiry_at) as exp into m
    from booking_units where booking_id = p_booking and status <> 'Cancelled';
  update bookings x set
    cutoff_at       = case when m.cut is null and not ('cutoff_at' = any(p_cleared)) then x.cutoff_at else m.cut end,
    empty_return_at = case when m.ret is null and not ('empty_return_at' = any(p_cleared)) then x.empty_return_at else m.ret end,
    order_expiry_at = case when m.exp is null and not ('order_expiry_at' = any(p_cleared)) then x.order_expiry_at else m.exp end
  where x.id = p_booking and (
    x.cutoff_at       is distinct from case when m.cut is null and not ('cutoff_at' = any(p_cleared)) then x.cutoff_at else m.cut end or
    x.empty_return_at is distinct from case when m.ret is null and not ('empty_return_at' = any(p_cleared)) then x.empty_return_at else m.ret end or
    x.order_expiry_at is distinct from case when m.exp is null and not ('order_expiry_at' = any(p_cleared)) then x.order_expiry_at else m.exp end);

  -- Nhắc việc riêng: chỉ cho xe có mốc trễ hơn mốc chung (mốc chung đã có nhắc việc của booking)
  for d in
    select u.id, u.org_id, u.seq, u.status, x.*
      from booking_units u
      cross join lateral (values
        ('unit_cutoff', 'cutoff', 'Giao hàng trước cut-off', u.cutoff_at, m.cut),
        ('unit_empty_return', 'empty_return', 'Hạn trả rỗng', u.empty_return_at, m.ret),
        ('unit_order_expiry', 'free_time', 'Hết hạn lệnh / miễn phí neo', u.order_expiry_at, m.exp)) x(src, kind, label, at, first_at)
     where u.booking_id = p_booking
  loop
    select * into r from reminders where unit_id = d.id and source = d.src and status = 'open' for update;
    if d.status = 'Cancelled' or d.at is null or d.at <= d.first_at then
      if r.id is not null then
        update reminders set status = 'cancelled', cancel_reason = c_reason where id = r.id;
      end if;
    elsif r.id is not null then
      if r.due_at is distinct from d.at then
        update reminders set due_at = d.at, remind_at = d.at - interval '1 day', remind_before_min = 1440 where id = r.id;
      end if;
    elsif not exists (select 1 from reminders where unit_id = d.id and source = d.src and due_at = d.at
                      and (status = 'done' or cancel_reason is distinct from c_reason)) then
      insert into reminders (org_id, booking_id, unit_id, customer_id, kind, title, due_at, remind_at, remind_before_min, source)
      values (d.org_id, p_booking, d.id, b.customer_id, d.kind, d.label || ' · ' || b.booking_code || ' · Xe ' || d.seq,
              d.at, d.at - interval '1 day', 1440, d.src);
    end if;
  end loop;
end $$;
revoke execute on function public.sync_booking_deadlines(uuid, text[]) from public, anon, authenticated;

create function public.booking_units_deadlines() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text[] := '{}';
begin
  if not public.deadline_sync_on() then return null; end if;
  if tg_op = 'UPDATE' and new.status <> 'Cancelled' then
    if old.cutoff_at is not null and new.cutoff_at is null then v := v || 'cutoff_at'::text; end if;
    if old.empty_return_at is not null and new.empty_return_at is null then v := v || 'empty_return_at'::text; end if;
    if old.order_expiry_at is not null and new.order_expiry_at is null then v := v || 'order_expiry_at'::text; end if;
  end if;
  perform public.sync_booking_deadlines(case when tg_op = 'DELETE' then old.booking_id else new.booking_id end, v);
  return null;
end $$;
revoke execute on function public.booking_units_deadlines() from public, anon, authenticated;
create trigger booking_units_deadlines
after insert or delete or update of cutoff_at, empty_return_at, order_expiry_at, status on public.booking_units
for each row execute function public.booking_units_deadlines();

-- Xoá xe khỏi booking: nhắc việc tự động của riêng xe đó huỷ theo (nhắc việc nhập tay giữ như cũ)
create function public.booking_units_deadlines_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update reminders set status = 'cancelled', cancel_reason = 'Xe đã xoá khỏi booking'
  where unit_id = old.id and status = 'open' and source in ('unit_cutoff', 'unit_empty_return', 'unit_order_expiry');
  return old;
end $$;
revoke execute on function public.booking_units_deadlines_delete() from public, anon, authenticated;
create trigger booking_units_deadlines_delete before delete on public.booking_units
for each row execute function public.booking_units_deadlines_delete();

-- Người dùng đổi mốc chung (điện thoại, form đầy đủ): xe đang theo mốc cũ đổi theo. pg_trigger_depth() > 1 = do phần trên gọi: bỏ qua.
create function public.bookings_deadlines_to_units() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 or not public.deadline_sync_on() then return null; end if;
  update booking_units u set
    cutoff_at       = case when u.cutoff_at is not distinct from old.cutoff_at then new.cutoff_at else u.cutoff_at end,
    empty_return_at = case when u.empty_return_at is not distinct from old.empty_return_at then new.empty_return_at else u.empty_return_at end,
    order_expiry_at = case when u.order_expiry_at is not distinct from old.order_expiry_at then new.order_expiry_at else u.order_expiry_at end
  where u.booking_id = new.id and u.status <> 'Cancelled' and (
    (u.cutoff_at is not distinct from old.cutoff_at and u.cutoff_at is distinct from new.cutoff_at) or
    (u.empty_return_at is not distinct from old.empty_return_at and u.empty_return_at is distinct from new.empty_return_at) or
    (u.order_expiry_at is not distinct from old.order_expiry_at and u.order_expiry_at is distinct from new.order_expiry_at));
  -- vẫn còn xe có mốc sớm hơn: mốc chung quay về mốc sớm nhất
  perform public.sync_booking_deadlines(new.id, '{}');
  return null;
end $$;
revoke execute on function public.bookings_deadlines_to_units() from public, anon, authenticated;
create trigger bookings_deadlines_to_units after update of cutoff_at, empty_return_at, order_expiry_at on public.bookings
for each row when ((new.cutoff_at, new.empty_return_at, new.order_expiry_at) is distinct from (old.cutoff_at, old.empty_return_at, old.order_expiry_at))
execute function public.bookings_deadlines_to_units();

commit;

-- ===== 20261223000022_shipment_code.sql =====
-- 0022 (Dang duyệt 23/12/2026): mã shipment mới HD2612-001.
-- HD = Hải Đăng 108 Co., Ltd; 2612 = năm tháng tạo (giờ VN); 001 = số thứ tự trong tháng, quá 999 thì thành 1000.
-- Mã cũ BK-2612-0001 giữ nguyên. Tháng đang dùng đếm tiếp: sau BK-2612-0015 là HD2612-016 (dùng chung booking_counters).
-- Chỉ thay một hàm, không đổi bảng, không đổi dữ liệu. Chạy lại nhiều lần được.
create or replace function public.assign_booking_code() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_period text; v_no integer;
begin
  if new.booking_code is null or btrim(new.booking_code) = '' then
    v_period := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYMM');
    loop
      insert into booking_counters (org_id, period, last_no) values (new.org_id, v_period, 1)
      on conflict (org_id, period) do update set last_no = booking_counters.last_no + 1
      returning last_no into v_no;
      new.booking_code := 'HD' || v_period || '-' || lpad(v_no::text, greatest(3, length(v_no::text)), '0');
      -- khôi phục từ file sao lưu có thể đã đưa mã này vào: lấy số kế
      exit when not exists (select 1 from bookings where org_id = new.org_id and booking_code = new.booking_code);
    end loop;
  end if;
  return new;
end $$;

-- ===== 20261223000023_old_codes_to_hd.sql =====
-- 0023 (Dang 23/12/2026: "đổi toàn bộ mã BK thành HD hết"): mã cũ BK-2612-0008 thành HD2612-008, giữ đúng số.
-- Đổi ở 3 chỗ: mã shipment, tiêu đề + ghi chú nhắc việc, nội dung thông báo. Không đụng dữ liệu khác.
-- Lịch sử thay đổi của từng shipment có ghi mã cũ. Cần chạy 0022 trước. Chạy lại nhiều lần được.
begin;
set local lock_timeout = '10s';

do $$ begin
  if pg_get_functiondef('public.assign_booking_code'::regproc) not like '%''HD''%' then
    raise exception 'Chưa chạy 0022 (20261223000022_shipment_code.sql). Chạy file đó trước.';
  end if;
end $$;

create or replace function pg_temp.hd(t text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(t, '\mBK-(\d{4})-0(\d{3})(?!\d)', 'HD\1-\2', 'g'), '\mBK-(\d{4})-([1-9]\d{3,})(?!\d)', 'HD\1-\2', 'g')
$$;

-- Mã trùng thì ràng buộc unique báo lỗi và cả file không đổi gì
update public.bookings set booking_code = pg_temp.hd(booking_code) where booking_code <> pg_temp.hd(booking_code);
-- Tắt tạm phần kiểm người phụ trách (người đã rời tổ chức vẫn có việc cũ); lỗi giữa chừng thì tự trở lại như cũ
alter table public.reminders disable trigger reminders_before_write;
update public.reminders set title = pg_temp.hd(title), notes = pg_temp.hd(notes)
  where title <> pg_temp.hd(title) or notes <> pg_temp.hd(notes);
alter table public.reminders enable trigger reminders_before_write;
update public.notifications set title = pg_temp.hd(title), body = pg_temp.hd(body)
  where title <> pg_temp.hd(title) or body <> pg_temp.hd(body);

commit;

-- ===== 20261225000024_fee_payer_name.sql =====
-- 0024 (Dang duyệt 25/12/2026): phí do người khác trả, gõ tay tên người trả ("MKN", "Tài xế Hùng"); "Phí khác" gõ được tên phí.
-- Người khác trả: chỉ ghi để biết như Khách tự trả (không tính Mình đã chi, không tính Khách còn nợ).
-- Chỉ thêm 2 cột trống + 1 lựa chọn, không đổi dữ liệu cũ. Chạy lại nhiều lần được.
begin;
set local lock_timeout = '10s';

alter table public.port_fees drop constraint if exists port_fees_payer_check;
alter table public.port_fees add constraint port_fees_payer_check check (payer in ('us', 'customer', 'other'));
alter table public.port_fees add column if not exists payer_name text
  constraint port_fees_payer_name_len check (payer_name is null or char_length(payer_name) <= 100);
alter table public.port_fees add column if not exists fee_name text
  constraint port_fees_fee_name_len check (fee_name is null or char_length(fee_name) <= 100);
comment on column public.port_fees.payer_name is 'Tên người trả gõ tay khi payer = other';
comment on column public.port_fees.fee_name is 'Tên phí gõ tay khi fee_kind = other';

create or replace function public.port_fees_before_write() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.org_id := old.org_id; new.booking_id := old.booking_id; new.created_at := old.created_at; new.created_by := old.created_by;
  end if;
  if not exists (select 1 from bookings b where b.id = new.booking_id and b.org_id = new.org_id) then
    raise exception 'Booking không thuộc tổ chức này' using errcode = '23514';
  end if;
  if new.unit_id is not null and not exists (select 1 from booking_units u where u.id = new.unit_id and u.booking_id = new.booking_id) then
    raise exception 'Cont không thuộc booking này' using errcode = '23514';
  end if;
  new.place := nullif(btrim(new.place), '');
  new.invoice_no := nullif(btrim(new.invoice_no), '');
  new.notes := nullif(btrim(new.notes), '');
  -- Tên gõ tay chỉ có khi chọn Người khác / Phí khác
  new.payer_name := case when new.payer = 'other' then nullif(btrim(new.payer_name), '') end;
  new.fee_name := case when new.fee_kind = 'other' then nullif(btrim(new.fee_name), '') end;
  -- Khách tự trả / người khác trả: chỉ ghi để biết, không có "đã thu khách"
  if new.payer <> 'us' then new.collected := false; end if;
  -- Chỉ cược (cược cont, cược sửa chữa) mới có trạng thái; cược mới mặc định Đang giữ; ngày hoàn chỉ khi Đã hoàn
  if new.fee_kind not in ('cont_deposit', 'repair_deposit') then new.deposit_state := null;
  elsif new.deposit_state is null then new.deposit_state := 'holding';
  end if;
  if new.deposit_state is distinct from 'refunded' then new.refunded_on := null; end if;
  return new;
end $$;

notify pgrst, 'reload schema';
commit;

-- ===== 20261229000025_vehicle_dimensions.sql =====
-- 0025 (Dang duyệt 29/12/2026): kích thước lòng thùng (mét) để tính CBM.
-- Loại xe: số chuẩn. Giá nhà vận tải: chỉ ghi khi xe của nhà vận tải đó khác chuẩn (để trống = theo loại xe).
-- Chỉ thêm cột trống, không đổi giá cũ. Điền sẵn số thông dụng cho Cont 20 / 40 / 40HC nếu đang trống. Chạy lại nhiều lần được.
begin;
set local lock_timeout = '10s';

alter table public.vehicle_types add column if not exists len_m numeric(5,2);
alter table public.vehicle_types add column if not exists width_m numeric(5,2);
alter table public.vehicle_types add column if not exists height_m numeric(5,2);
alter table public.supplier_rates add column if not exists len_m numeric(5,2);
alter table public.supplier_rates add column if not exists width_m numeric(5,2);
alter table public.supplier_rates add column if not exists height_m numeric(5,2);

-- Đủ cả ba hoặc trống cả ba; tính bằng mét (chặn gõ nhầm cm)
alter table public.vehicle_types drop constraint if exists vehicle_types_dims;
alter table public.vehicle_types add constraint vehicle_types_dims check (num_nonnulls(len_m, width_m, height_m) = 0
  or (num_nonnulls(len_m, width_m, height_m) = 3 and len_m > 0 and len_m <= 20 and width_m > 0 and width_m <= 5 and height_m > 0 and height_m <= 5));
alter table public.supplier_rates drop constraint if exists supplier_rates_dims;
alter table public.supplier_rates add constraint supplier_rates_dims check (num_nonnulls(len_m, width_m, height_m) = 0
  or (num_nonnulls(len_m, width_m, height_m) = 3 and len_m > 0 and len_m <= 20 and width_m > 0 and width_m <= 5 and height_m > 0 and height_m <= 5));
comment on column public.vehicle_types.len_m is 'Dài lòng thùng (m), số chuẩn của loại xe';
comment on column public.supplier_rates.len_m is 'Dài lòng thùng (m) khi xe của nhà vận tải khác chuẩn; trống = theo loại xe';

update public.vehicle_types t set len_m = d.l, width_m = 2.35, height_m = d.h
from (values ('20', 5.90, 2.39), ('40', 12.03, 2.39), ('40hc', 12.03, 2.69)) d(k, l, h)
where t.len_m is null
  and regexp_replace(regexp_replace(lower(t.name), '[^a-z0-9]', '', 'g'), '^cont(ainer)?|(dc|gp|ft)$', '', 'g') = d.k;

create or replace function public.save_supplier_rate(p_org uuid, p_group uuid, p_expected_version integer, p_rate jsonb)
returns public.supplier_rates
language plpgsql security definer set search_path = public as $$
declare
  v_old public.supplier_rates;
  v_new public.supplier_rates;
  v_name text := nullif(btrim(p_rate->>'supplier_name'), '');
  v_eff date := nullif(p_rate->>'effective_date', '')::date;
  v_num numeric;
begin
  if not public.can_see_buy_price(p_org) then
    raise exception 'Bạn không có quyền xem / sửa giá nhà vận tải.' using errcode = '42501';
  end if;
  if v_name is null then raise exception 'Chưa chọn nhà vận tải.' using errcode = '22023'; end if;
  v_num := nullif(p_rate->>'base_price', '')::numeric;
  if v_num is null or v_num < 0 then raise exception 'Đơn giá không hợp lệ.' using errcode = '22023'; end if;

  if p_group is not null then
    select * into v_old from supplier_rates where org_id = p_org and rate_group_id = p_group and is_current for update;
    if not found or v_old.version_no <> p_expected_version then
      raise exception 'CONFLICT: Giá này vừa được người khác cập nhật, vui lòng tải lại.' using errcode = 'PT409';
    end if;
    update supplier_rates set is_current = false, updated_by = auth.uid(), updated_at = now(),
      expiry_date = case when v_eff is not null and v_old.effective_date is not null and v_eff > v_old.effective_date
                              and (v_old.expiry_date is null or v_old.expiry_date >= v_eff)
                         then v_eff - 1 else v_old.expiry_date end
    where id = v_old.id;
    -- App bản cũ không gửi kích thước: giữ số của lần trước
    if not p_rate ? 'len_m' then
      p_rate := p_rate || jsonb_build_object('len_m', v_old.len_m, 'width_m', v_old.width_m, 'height_m', v_old.height_m);
    end if;
  end if;

  insert into supplier_rates (org_id, rate_group_id, version_no, is_current, supplier_id, supplier_name, route_from, route_to,
    vehicle_type, base_price, fuel_pct, off_route_charge, inspection_charge, waiting_charge, loading_charge, vat_included,
    conditions, effective_date, expiry_date, len_m, width_m, height_m, created_by, updated_by)
  values (p_org, coalesce(p_group, gen_random_uuid()), coalesce(v_old.version_no, 0) + 1, true,
    (select s.id from suppliers s where s.org_id = p_org and lower(btrim(s.name)) = lower(v_name) limit 1), v_name,
    nullif(btrim(p_rate->>'route_from'), ''), nullif(btrim(p_rate->>'route_to'), ''), nullif(btrim(p_rate->>'vehicle_type'), ''),
    v_num, nullif(p_rate->>'fuel_pct', '')::numeric, nullif(p_rate->>'off_route_charge', '')::numeric,
    nullif(p_rate->>'inspection_charge', '')::numeric, nullif(p_rate->>'waiting_charge', '')::numeric,
    nullif(p_rate->>'loading_charge', '')::numeric, coalesce((p_rate->>'vat_included')::boolean, false),
    nullif(btrim(p_rate->>'conditions'), ''), v_eff, nullif(p_rate->>'expiry_date', '')::date,
    nullif(p_rate->>'len_m', '')::numeric, nullif(p_rate->>'width_m', '')::numeric, nullif(p_rate->>'height_m', '')::numeric,
    auth.uid(), auth.uid())
  returning * into v_new;
  return v_new;
end $$;

notify pgrst, 'reload schema';
commit;

-- ===== 20261229000026_star_shipment.sql =====
-- 0026 (Dang 29/12/2026): dấu sao cho shipment quan trọng. Chung cho cả tổ chức; ai được sửa shipment thì đánh dấu được.
-- Chỉ thêm một cột, shipment cũ đều chưa có sao. Chạy lại nhiều lần được.
begin;
set local lock_timeout = '10s';

alter table public.bookings add column if not exists starred boolean not null default false;
comment on column public.bookings.starred is 'Shipment quan trọng (dấu sao)';

-- Chỉ bấm sao thì không tăng version: người khác đang sửa dở shipment đó vẫn lưu được
drop trigger if exists bookings_touch on public.bookings;
create trigger bookings_touch before update on public.bookings for each row
  when (old.starred is not distinct from new.starred or (to_jsonb(old) - 'starred') is distinct from (to_jsonb(new) - 'starred'))
  execute function public.touch_row();

notify pgrst, 'reload schema';
commit;

-- ===== 20261229000027_money_decimals.sql =====
-- 0027 (Dang 29/12/2026): số tiền giữ được 2 số lẻ (ví dụ 735,012.12). Trước đây các cột này chỉ lưu số tròn đồng.
-- Chỉ nới cột, số tiền đang có giữ nguyên. Giá nhà vận tải đã có 2 số lẻ từ trước. Chạy lại nhiều lần được.
begin;
set local lock_timeout = '10s';

alter table public.booking_units alter column sell_price type numeric(16,2);
alter table public.unit_buy_prices alter column buy_price type numeric(16,2);
alter table public.customer_quote_lines
  alter column price type numeric(16,2), alter column off_route_charge type numeric(16,2), alter column inspection_charge type numeric(16,2),
  alter column waiting_charge type numeric(16,2), alter column loading_charge type numeric(16,2);
alter table public.port_fees alter column amount type numeric(16,2);
-- Tổng là cột tự tính nên phải bỏ rồi tạo lại (tự tính lại từ 3 khoản phí)
alter table public.quarantine_lots drop column if exists total;
alter table public.quarantine_lots
  alter column fee_kd type numeric(16,2), alter column fee_ops type numeric(16,2), alter column fee_advance type numeric(16,2);
alter table public.quarantine_lots add column total numeric(17,2) generated always as (coalesce(fee_kd, 0) + coalesce(fee_ops, 0) + coalesce(fee_advance, 0)) stored;

notify pgrst, 'reload schema';
commit;
