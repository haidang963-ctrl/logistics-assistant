-- Rollback of 20261219000011_supplier_rates.sql
-- WARNING: removes PT xăng dầu, PT hạ trái tuyến, "đã gồm VAT" and the cancelled flag of every price. Price rows and
-- their other values (đơn giá, kiểm hoá, neo xe, nâng hạ, versions) are KEPT. Access goes back to the 0001 rules
-- (every member reads; owner/admin/staff write directly). The list of people allowed to see buy prices is removed.
begin;
drop function if exists public.save_supplier_rate(uuid, uuid, integer, jsonb);
drop function if exists public.cancel_supplier_rate(uuid, integer, text);
drop policy if exists supplier_rates_read on public.supplier_rates;
drop function if exists public.set_buy_price_viewer(uuid, uuid, boolean);
drop function if exists public.can_see_buy_price(uuid);
drop table if exists public.buy_price_viewers;
create policy supplier_rates_read on public.supplier_rates for select to authenticated using (public.is_member(org_id));
create policy supplier_rates_insert on public.supplier_rates for insert to authenticated with check (public.can_edit(org_id));
create policy supplier_rates_update on public.supplier_rates for update to authenticated using (public.can_edit(org_id)) with check (public.can_edit(org_id));
create policy supplier_rates_delete on public.supplier_rates for delete to authenticated using (public.can_edit(org_id));
grant insert, update, delete on public.supplier_rates to authenticated;
drop index if exists public.supplier_rates_one_current;
drop index if exists public.supplier_rates_lookup;
alter table public.supplier_rates drop constraint if exists supplier_rates_money_nonneg;
alter table public.supplier_rates drop constraint if exists supplier_rates_dates;
alter table public.supplier_rates
  drop column if exists fuel_pct, drop column if exists off_route_charge, drop column if exists vat_included,
  drop column if exists cancelled, drop column if exists cancel_reason, drop column if exists updated_by;
commit;
