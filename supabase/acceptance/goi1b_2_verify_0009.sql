-- KIỂM TRA migration 0009 (Khu vực đóng hàng của booking). Chỉ ĐỌC. Chạy trên DEV sau 0009. Không chạy trên Production / HUESA.
select '0. Tổ chức trong database' as "Mục kiểm tra", 'INFO' as "Kết quả",
       (select string_agg(name, ', ' order by name) from public.organizations) as "Chi tiết"
union all
select '1. Cột bookings.packing_area',
       case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings'
                          and column_name = 'packing_area' and data_type = 'text') then 'PASS' else 'FAIL' end, ''
union all
select '2. Giới hạn 100 ký tự',
       case when exists (select 1 from pg_constraint where conrelid = 'public.bookings'::regclass
                          and conname = 'bookings_packing_area_len') then 'PASS' else 'FAIL' end, ''
union all
select '3. Người đăng nhập vẫn sửa được booking',
       case when has_table_privilege('authenticated', 'public.bookings', 'UPDATE') then 'PASS' else 'FAIL' end, ''
union all
select '4. RLS trên bookings còn bật',
       case when (select relrowsecurity from pg_class where oid = 'public.bookings'::regclass) then 'PASS' else 'FAIL' end, '';
