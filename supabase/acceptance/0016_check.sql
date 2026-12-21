-- KIỂM TRA sau khi chạy migration 0016 (20261221000016_contacts_stages.sql) trên database ĐANG DÙNG. Chỉ ĐỌC.
-- Kết quả đúng: mọi dòng PASS (dòng INFO chỉ để xem).
select '0. Project đang mở' as "Mục kiểm tra", 'INFO' as "Kết quả",
       current_database() || ' · ' || (select count(*) from public.bookings)::text || ' booking · '
       || (select count(*) from public.booking_units)::text || ' xe/cont' as "Chi tiết"
union all
select '1. Nhà vận tải có Tên công ty, Người liên hệ, SĐT người liên hệ',
       case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'suppliers'
                  and column_name in ('company_name', 'contact_name', 'contact_phone')) = 3 then 'PASS' else 'FAIL' end, ''
union all
select '2. Địa điểm có Người liên hệ, SĐT, Vị trí (link bản đồ)',
       case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'locations'
                  and column_name in ('contact_name', 'contact_phone', 'map_url')) = 3 then 'PASS' else 'FAIL' end, ''
union all
select '2b. Khách hàng có Vị trí (link bản đồ)',
       case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'customers'
                  and column_name = 'map_url') then 'PASS' else 'FAIL' end, ''
union all
select '3. Có giai đoạn "Chờ kiểm hoá"',
       case when exists (select 1 from pg_constraint where conname = 'booking_units_cont_stage_check'
                         and pg_get_constraintdef(oid) like '%waiting_inspection%') then 'PASS' else 'FAIL' end, ''
union all
select '4. Mọi xe (không chỉ Brotex) được có giai đoạn',
       case when not exists (select 1 from pg_trigger where tgname = 'booking_units_brotex_check') then 'PASS' else 'FAIL' end, ''
union all
select '5. Hàm đổi giai đoạn là bản mới (trạng thái xe theo giai đoạn)',
       case when (select prosrc like '%waiting_inspection%' and prosrc like '%In Transit%' from pg_proc
                  where proname = 'set_unit_stage' and pronamespace = 'public'::regnamespace) then 'PASS' else 'FAIL' end, ''
union all
select '6. Người chưa đăng nhập (anon) không đọc được Nhà vận tải / Địa điểm',
       case when not exists (select 1 from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'
                             and table_name in ('suppliers', 'locations') and privilege_type = 'SELECT') then 'PASS' else 'FAIL' end, ''
union all
select '7. Bảo vệ theo dòng (RLS) vẫn bật cho Nhà vận tải / Địa điểm / Xe',
       case when (select bool_and(relrowsecurity) from pg_class where relnamespace = 'public'::regnamespace
                  and relname in ('suppliers', 'locations', 'booking_units')) then 'PASS' else 'FAIL' end, '';
