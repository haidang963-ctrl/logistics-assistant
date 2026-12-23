-- KIỂM TRA sau khi chạy migration 0022 và 0023. Chỉ ĐỌC. Kết quả đúng: mọi dòng PASS.
select '0. Project đang mở' as "Mục kiểm tra", 'INFO' as "Kết quả",
       current_database() || ' · ' || (select count(*) from public.bookings)::text || ' shipment · mã mới nhất ' ||
       coalesce((select booking_code from public.bookings order by created_at desc limit 1), '—') as "Chi tiết"
union all
select '1. Mã mới có dạng HD2612-001', case when pg_get_functiondef('public.assign_booking_code'::regproc) like '%''HD''%' then 'PASS' else 'FAIL' end, ''
union all
select '2. Máy vẫn tự đặt mã khi lưu', case when count(*) = 1 then 'PASS' else 'FAIL' end, count(*)::text || '/1 trigger'
from pg_trigger where tgname = 'bookings_code' and tgrelid = 'public.bookings'::regclass and tgenabled = 'O'
union all
select '3. Không có mã trùng', case when count(*) = 0 then 'PASS' else 'FAIL' end, count(*)::text || ' mã trùng'
from (select 1 from public.bookings group by org_id, booking_code having count(*) > 1) t
union all
select '4. Không còn shipment mã BK', case when count(*) = 0 then 'PASS' else 'FAIL' end, count(*)::text || ' shipment'
from public.bookings where booking_code ~ '^BK-\d{4}-\d{4}'
union all
select '5. Nhắc việc không còn mã BK', case when count(*) = 0 then 'PASS' else 'FAIL' end, count(*)::text || ' việc'
from public.reminders where title ~ '\mBK-\d{4}-\d{4}' or notes ~ '\mBK-\d{4}-\d{4}'
union all
select '6. Thông báo không còn mã BK', case when count(*) = 0 then 'PASS' else 'FAIL' end, count(*)::text || ' thông báo'
from public.notifications where title ~ '\mBK-\d{4}-\d{4}' or body ~ '\mBK-\d{4}-\d{4}';
