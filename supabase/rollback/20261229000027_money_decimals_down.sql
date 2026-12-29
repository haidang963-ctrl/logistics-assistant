-- Lùi 0027: số tiền về tròn đồng (phần lẻ đã nhập bị làm tròn, không lấy lại được).
begin;
set local lock_timeout = '10s';

alter table public.booking_units alter column sell_price type numeric(16,0);
alter table public.unit_buy_prices alter column buy_price type numeric(16,0);
alter table public.customer_quote_lines
  alter column price type numeric(16,0), alter column off_route_charge type numeric(16,0), alter column inspection_charge type numeric(16,0),
  alter column waiting_charge type numeric(16,0), alter column loading_charge type numeric(16,0);
alter table public.port_fees alter column amount type numeric(14,0);
-- Tổng tự tính lại
alter table public.quarantine_lots drop column if exists total;
alter table public.quarantine_lots
  alter column fee_kd type numeric(14,0), alter column fee_ops type numeric(14,0), alter column fee_advance type numeric(14,0);
alter table public.quarantine_lots add column total numeric(15,0) generated always as (coalesce(fee_kd, 0) + coalesce(fee_ops, 0) + coalesce(fee_advance, 0)) stored;

notify pgrst, 'reload schema';
commit;
