-- KIỂM TRA sau khi chạy migration 0022 (20261223000022_shipment_code.sql). Chỉ ĐỌC. Kết quả đúng: mọi dòng PASS.
select '0. Project đang mở' as "Mục kiểm tra", 'INFO' as "Kết quả",
       current_database() || ' · ' || (select count(*) from public.bookings)::text || ' shipment' as "Chi tiết"
union all
select '1. Mã mới có dạng HD2612-001', case when pg_get_functiondef('public.assign_booking_code'::regproc) like '%''HD''%' then 'PASS' else 'FAIL' end, ''
union all
select '2. Máy vẫn tự đặt mã khi lưu', case when count(*) = 1 then 'PASS' else 'FAIL' end, count(*)::text || '/1 trigger'
from pg_trigger where tgname = 'bookings_code' and tgrelid = 'public.bookings'::regclass and tgenabled = 'O'
union all
select '3. Không có mã trùng', case when count(*) = 0 then 'PASS' else 'FAIL' end, count(*)::text || ' mã trùng'
from (select 1 from public.bookings group by org_id, booking_code having count(*) > 1) t;
