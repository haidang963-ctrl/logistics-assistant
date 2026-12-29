-- KIỂM TRA sau khi chạy migration 0025. Chỉ ĐỌC. Kết quả đúng: mọi dòng PASS.
select '0. Số giá nhà vận tải đang có' as "Mục kiểm tra", 'INFO' as "Kết quả", (select count(*) from public.supplier_rates)::text || ' giá' as "Chi tiết"
union all
select '1. Loại xe có Dài, Rộng, Cao', case when count(*) = 3 then 'PASS' else 'FAIL' end, count(*)::text || '/3 cột'
from information_schema.columns where table_schema = 'public' and table_name = 'vehicle_types' and column_name in ('len_m', 'width_m', 'height_m')
union all
select '2. Giá nhà vận tải có Dài, Rộng, Cao', case when count(*) = 3 then 'PASS' else 'FAIL' end, count(*)::text || '/3 cột'
from information_schema.columns where table_schema = 'public' and table_name = 'supplier_rates' and column_name in ('len_m', 'width_m', 'height_m')
union all
select '3. Chặn số sai (thiếu ô, gõ nhầm cm)', case when count(*) = 2 then 'PASS' else 'FAIL' end, ''
from pg_constraint where conname in ('vehicle_types_dims', 'supplier_rates_dims')
union all
select '4. Hàm lưu giá đã cập nhật', case when count(*) = 1 then 'PASS' else 'FAIL' end, ''
from pg_proc where oid = to_regprocedure('public.save_supplier_rate(uuid,uuid,integer,jsonb)') and prosecdef and prosrc like '%len_m%'
union all
select '5. Vẫn khoá theo tổ chức (RLS)', case when bool_and(relrowsecurity) then 'PASS' else 'FAIL' end, '' from pg_class where oid in ('public.vehicle_types'::regclass, 'public.supplier_rates'::regclass);
