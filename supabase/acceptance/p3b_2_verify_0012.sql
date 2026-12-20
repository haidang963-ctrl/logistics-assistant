-- KIỂM TRA migration 0012 (Phase 3B: phiếu báo giá khách hàng). Chỉ ĐỌC. Chạy trên DEV sau 0012.
-- Không chạy trên Production / HUESA.
select '0. Tổ chức trong database' as "Mục kiểm tra", 'INFO' as "Kết quả",
       (select string_agg(name, ', ' order by name) from public.organizations) as "Chi tiết"
union all
select '1. Có bảng customer_quotes, customer_quote_lines, quote_counters',
       case when to_regclass('public.customer_quotes') is not null and to_regclass('public.customer_quote_lines') is not null
             and to_regclass('public.quote_counters') is not null then 'PASS' else 'FAIL' end, ''
union all
select '2. Dòng báo giá có 5 cột phụ thu riêng',
       case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'customer_quote_lines'
                  and column_name in ('fuel_pct','off_route_charge','inspection_charge','waiting_charge','loading_charge')) = 5
            then 'PASS' else 'FAIL' end, ''
union all
select '3. Tổ chức có 5 cột thông tin in (tên, địa chỉ, MST, ĐT, email)',
       case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'organizations'
                  and column_name like 'print\_%') = 5 then 'PASS' else 'FAIL' end, ''
union all
select '4. Có 2 hàm save_customer_quote, set_customer_quote_status',
       case when (select count(distinct proname) from pg_proc where pronamespace = 'public'::regnamespace
                  and proname in ('save_customer_quote','set_customer_quote_status')) = 2 then 'PASS' else 'FAIL' end, ''
union all
select '5. RLS bật trên 3 bảng mới',
       case when (select bool_and(relrowsecurity) from pg_class where oid in ('public.customer_quotes'::regclass,
                  'public.customer_quote_lines'::regclass, 'public.quote_counters'::regclass)) then 'PASS' else 'FAIL' end, ''
union all
select '6. Không ghi / xoá thẳng vào phiếu (chỉ qua hàm)',
       case when not has_table_privilege('authenticated', 'public.customer_quotes', 'INSERT')
             and not has_table_privilege('authenticated', 'public.customer_quotes', 'DELETE')
             and not has_table_privilege('authenticated', 'public.customer_quote_lines', 'UPDATE')
             and not has_table_privilege('authenticated', 'public.quote_counters', 'SELECT') then 'PASS' else 'FAIL' end, ''
union all
select '7. Khách chưa đăng nhập (anon) không đọc được phiếu / không gọi được hàm',
       case when not has_table_privilege('anon', 'public.customer_quotes', 'SELECT')
             and not has_function_privilege('anon', 'public.save_customer_quote(uuid,uuid,integer,jsonb,jsonb)', 'EXECUTE')
            then 'PASS' else 'FAIL' end, ''
union all
select '8. Số phiếu báo giá hiện có', 'INFO', (select count(*)::text from public.customer_quotes);
