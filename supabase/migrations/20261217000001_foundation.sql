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
