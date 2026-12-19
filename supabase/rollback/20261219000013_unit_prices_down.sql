-- Rollback of 20261219000013_unit_prices.sql
-- WARNING: removes all selling prices and buy prices entered per xe/cont. History rows (audit_logs) are kept.
begin;
drop policy if exists audit_read on public.audit_logs;
create policy audit_read on public.audit_logs for select to authenticated using (public.is_member(org_id));
drop function if exists public.set_unit_buy_price(uuid, uuid, numeric);
drop table if exists public.unit_buy_prices;
alter table public.booking_units drop constraint if exists booking_units_sell_price_nonneg;
alter table public.booking_units drop column if exists sell_price;
commit;
