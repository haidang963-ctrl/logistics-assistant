-- KIỂM TRA sau khi chạy migration 0027. Chỉ ĐỌC. Kết quả đúng: mọi dòng PASS.
select '0. Tổng phí cảng đang có' as "Mục kiểm tra", 'INFO' as "Kết quả", (select to_char(coalesce(sum(amount), 0), 'FM999,999,999,999,990.00') from public.port_fees) as "Chi tiết"
union all
select '1. Các cột tiền giữ được 2 số lẻ', case when count(*) = 12 then 'PASS' else 'FAIL' end, count(*)::text || '/12 cột'
from information_schema.columns where table_schema = 'public' and numeric_scale = 2 and (table_name, column_name) in (
  ('booking_units', 'sell_price'), ('unit_buy_prices', 'buy_price'), ('supplier_rates', 'base_price'), ('customer_quote_lines', 'price'),
  ('customer_quote_lines', 'off_route_charge'), ('customer_quote_lines', 'inspection_charge'), ('customer_quote_lines', 'waiting_charge'), ('customer_quote_lines', 'loading_charge'),
  ('port_fees', 'amount'), ('quarantine_lots', 'fee_kd'), ('quarantine_lots', 'fee_ops'), ('quarantine_lots', 'fee_advance'))
union all
select '2. Tổng phí kiểm dịch đúng', case when count(*) = 0 then 'PASS' else 'FAIL' end, count(*)::text || ' dòng lệch'
from public.quarantine_lots where total is distinct from coalesce(fee_kd, 0) + coalesce(fee_ops, 0) + coalesce(fee_advance, 0);
