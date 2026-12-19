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
