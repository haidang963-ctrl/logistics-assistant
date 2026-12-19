-- KIỂM TRA migration 0010 (CCCD / GPLX tài xế, tên công ty + người liên hệ khách hàng). Chỉ ĐỌC. Chạy trên DEV sau 0010.
-- Không chạy trên Production / HUESA.
select '0. Tổ chức trong database' as "Mục kiểm tra", 'INFO' as "Kết quả",
       (select string_agg(name, ', ' order by name) from public.organizations) as "Chi tiết"
union all
select '1. Tài xế có 4 cột CCCD / ngày cấp / GPLX / ngày hết hạn',
       case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'drivers'
                  and column_name in ('id_number','id_issued_on','license_no','license_expires_on')) = 4 then 'PASS' else 'FAIL' end, ''
union all
select '2. Khách hàng có 3 cột tên công ty / người liên hệ / SĐT liên hệ',
       case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'customers'
                  and column_name in ('company_name','contact_name','contact_phone')) = 3 then 'PASS' else 'FAIL' end, ''
union all
select '3. RLS trên drivers và customers còn bật',
       case when (select bool_and(relrowsecurity) from pg_class where oid in ('public.drivers'::regclass, 'public.customers'::regclass))
            then 'PASS' else 'FAIL' end, ''
union all
select '4. Khách chưa đăng nhập (anon) không đọc được tài xế',
       case when not has_table_privilege('anon', 'public.drivers', 'SELECT') then 'PASS' else 'FAIL' end, '';
