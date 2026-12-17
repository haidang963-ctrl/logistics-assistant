-- Logistics Assistant: initial schema
-- Run in the Supabase SQL editor (or `supabase db push`) for BOTH the dev and prod projects.

create extension if not exists "pgcrypto";

create table if not exists public.bookings (
  id              uuid primary key default gen_random_uuid(),
  booking_no      text not null unique,
  booking_date    date not null default current_date,
  status          text not null default 'Pending'
                  check (status in ('Pending','Confirmed','In Transit','Delivered','Cancelled')),
  customer        text not null,
  shipper         text,
  consignee       text,
  carrier         text,
  vessel_voyage   text,
  pol             text,
  pod             text,
  etd             date,
  eta             date,
  container_type  text,
  container_qty   integer check (container_qty is null or container_qty >= 0),
  container_no    text,
  commodity       text,
  gross_weight_kg numeric(14,2),
  volume_cbm      numeric(14,3),
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references auth.users(id) default auth.uid(),
  updated_by      uuid references auth.users(id) default auth.uid()
);

create index if not exists bookings_booking_date_idx on public.bookings (booking_date desc);
create index if not exists bookings_status_idx on public.bookings (status);
create index if not exists bookings_customer_idx on public.bookings (lower(customer));

-- Keep updated_at / updated_by current on every edit
create or replace function public.touch_booking()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;

drop trigger if exists bookings_touch on public.bookings;
create trigger bookings_touch before update on public.bookings
for each row execute function public.touch_booking();

-- Row Level Security: only signed-in users can see or change data.
-- Sign-ups should be disabled in Supabase Auth settings so only invited users get in.
alter table public.bookings enable row level security;

drop policy if exists "auth read"   on public.bookings;
drop policy if exists "auth insert" on public.bookings;
drop policy if exists "auth update" on public.bookings;
drop policy if exists "auth delete" on public.bookings;

create policy "auth read"   on public.bookings for select to authenticated using (true);
create policy "auth insert" on public.bookings for insert to authenticated with check (true);
create policy "auth update" on public.bookings for update to authenticated using (true) with check (true);
create policy "auth delete" on public.bookings for delete to authenticated using (true);
