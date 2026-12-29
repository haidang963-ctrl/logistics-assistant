-- KIỂM TRA sau khi chạy migration 0026. Chỉ ĐỌC. Kết quả đúng: mọi dòng PASS.
select '0. Số shipment đang có' as "Mục kiểm tra", 'INFO' as "Kết quả", (select count(*) from public.bookings)::text || ' shipment' as "Chi tiết"
union all
select '1. Shipment có dấu sao', case when count(*) = 1 then 'PASS' else 'FAIL' end, ''
from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'starred'
union all
select '2. Bấm sao không làm phiền người đang sửa', case when count(*) = 1 then 'PASS' else 'FAIL' end, ''
from pg_trigger where tgrelid = 'public.bookings'::regclass and tgname = 'bookings_touch' and tgenabled = 'O' and pg_get_triggerdef(oid) like '%starred%'
union all
select '3. Vẫn khoá theo tổ chức (RLS)', case when relrowsecurity then 'PASS' else 'FAIL' end, '' from pg_class where oid = 'public.bookings'::regclass;
