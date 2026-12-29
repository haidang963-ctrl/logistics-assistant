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
