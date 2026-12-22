-- KIỂM TRA sau khi chạy migration 0020 (20261222000020_booking_status_follow_units.sql). Chỉ ĐỌC. Kết quả đúng: mọi dòng PASS.
select '0. Project đang mở' as "Mục kiểm tra", 'INFO' as "Kết quả",
       current_database() || ' · ' || (select count(*) from public.bookings)::text || ' booking' as "Chi tiết"
union all
select '1. Có phần tự cập nhật trạng thái booking theo xe',
       case when exists (select 1 from pg_trigger where not tgisinternal and tgname = 'booking_units_sync_status')
             and to_regprocedure('public.auto_booking_status(uuid)') is not null then 'PASS' else 'FAIL' end, ''
union all
select '2. Trạng thái mọi booking khớp với xe', case when n = 0 then 'PASS' else 'FAIL' end, n::text || ' booking lệch'
from (select count(*) n from public.bookings b where public.auto_booking_status(b.id) is distinct from null
        and public.auto_booking_status(b.id) is distinct from b.status) t;
