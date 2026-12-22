-- KIỂM TRA sau khi chạy migration 0021 (20261222000021_laptop_booking_board.sql). Chỉ ĐỌC. Kết quả đúng: mọi dòng PASS.
select '0. Project đang mở' as "Mục kiểm tra", 'INFO' as "Kết quả",
       current_database() || ' · ' || (select count(*) from public.bookings)::text || ' booking' as "Chi tiết"
union all
select '1. Có cột mới của từng xe / cont', case when count(*) = 5 then 'PASS' else 'FAIL' end, count(*)::text || '/5 cột'
from information_schema.columns where table_schema = 'public' and table_name = 'booking_units'
  and column_name in ('need_co', 'need_quarantine', 'cutoff_at', 'empty_return_at', 'order_expiry_at')
union all
select '2. Có loại hình Khác', case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'transport_type_other')
  and (select pg_get_constraintdef(oid) like '%Other%' from pg_constraint where conname = 'bookings_transport_type_check') then 'PASS' else 'FAIL' end, ''
union all
select '3. Có loại phí mới', case when (select pg_get_constraintdef(oid) like '%cont_deposit%' from pg_constraint where conname = 'port_fees_fee_kind_check') then 'PASS' else 'FAIL' end, ''
union all
select '4. Có phần tự khớp mốc xe với booking', case when count(*) = 3 then 'PASS' else 'FAIL' end, count(*)::text || '/3 trigger'
from pg_trigger where not tgisinternal and tgname in ('booking_units_deadlines', 'booking_units_deadlines_delete', 'bookings_deadlines_to_units')
union all
select '5. Mốc chung mọi booking = mốc sớm nhất của xe', case when count(*) = 0 then 'PASS' else 'FAIL' end, count(*)::text || ' booking lệch'
from (select b.id from public.bookings b join public.booking_units u on u.booking_id = b.id and u.status <> 'Cancelled'
      group by b.id, b.cutoff_at, b.empty_return_at, b.order_expiry_at
      having (min(u.cutoff_at) is not null and min(u.cutoff_at) is distinct from b.cutoff_at)
          or (min(u.empty_return_at) is not null and min(u.empty_return_at) is distinct from b.empty_return_at)
          or (min(u.order_expiry_at) is not null and min(u.order_expiry_at) is distinct from b.order_expiry_at)) t;
