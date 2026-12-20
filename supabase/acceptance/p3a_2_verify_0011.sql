-- KIỂM TRA migration 0011 (Phase 3A: giá nhà vận tải + quyền xem giá mua). Chỉ ĐỌC. Chạy trên DEV sau 0011.
-- Không chạy trên Production / HUESA.
select '0. Tổ chức trong database' as "Mục kiểm tra", 'INFO' as "Kết quả",
       (select string_agg(name, ', ' order by name) from public.organizations) as "Chi tiết"
union all
select '1. Bảng giá NVT có cột phụ thu + VAT + huỷ',
       case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'supplier_rates'
                  and column_name in ('fuel_pct','off_route_charge','vat_included','cancelled','cancel_reason','updated_by')) = 6
            then 'PASS' else 'FAIL' end, ''
union all
select '2. Có bảng buy_price_viewers (người được xem giá mua)',
       case when to_regclass('public.buy_price_viewers') is not null then 'PASS' else 'FAIL' end, ''
union all
select '3. Có 4 hàm: can_see_buy_price, set_buy_price_viewer, save_supplier_rate, cancel_supplier_rate',
       case when (select count(distinct proname) from pg_proc where pronamespace = 'public'::regnamespace
                  and proname in ('can_see_buy_price','set_buy_price_viewer','save_supplier_rate','cancel_supplier_rate')) = 4
            then 'PASS' else 'FAIL' end, ''
union all
select '4. RLS bật trên supplier_rates và buy_price_viewers',
       case when (select bool_and(relrowsecurity) from pg_class
                  where oid in ('public.supplier_rates'::regclass, 'public.buy_price_viewers'::regclass)) then 'PASS' else 'FAIL' end, ''
union all
select '5. Người dùng không tự ghi thẳng vào bảng giá (chỉ qua hàm)',
       case when not has_table_privilege('authenticated', 'public.supplier_rates', 'INSERT')
             and not has_table_privilege('authenticated', 'public.supplier_rates', 'UPDATE')
             and not has_table_privilege('authenticated', 'public.supplier_rates', 'DELETE')
             and not has_table_privilege('authenticated', 'public.buy_price_viewers', 'INSERT') then 'PASS' else 'FAIL' end, ''
union all
select '6. Khách chưa đăng nhập (anon) không đọc được giá / không gọi được hàm lưu giá',
       case when not has_table_privilege('anon', 'public.supplier_rates', 'SELECT')
             and not has_function_privilege('anon', 'public.save_supplier_rate(uuid,uuid,integer,jsonb)', 'EXECUTE')
            then 'PASS' else 'FAIL' end, ''
union all
select '7. Mỗi nhóm giá chỉ có 1 giá hiện hành',
       case when (select count(*) from (select rate_group_id from public.supplier_rates where is_current
                  group by rate_group_id having count(*) > 1) x) = 0 then 'PASS' else 'FAIL' end, ''
union all
select '8. Số giá NVT hiện có', 'INFO', (select count(*)::text from public.supplier_rates);
