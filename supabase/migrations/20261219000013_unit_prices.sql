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
