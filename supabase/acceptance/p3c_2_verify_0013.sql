-- KIỂM TRA migration 0013 (Phase 3C: giá bán / giá mua theo xe/cont). Chỉ ĐỌC. Chạy trên DEV sau 0013.
-- Không chạy trên Production / HUESA.
select '0. Tổ chức trong database' as "Mục kiểm tra", 'INFO' as "Kết quả",
       (select string_agg(name, ', ' order by name) from public.organizations) as "Chi tiết"
union all
select '1. Xe/cont có cột giá bán (sell_price)',
       case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'booking_units'
                         and column_name = 'sell_price') then 'PASS' else 'FAIL' end, ''
union all
select '2. Có bảng unit_buy_prices (giá mua theo xe / lần điều xe), RLS bật',
       case when to_regclass('public.unit_buy_prices') is not null
             and (select relrowsecurity from pg_class where oid = 'public.unit_buy_prices'::regclass) then 'PASS' else 'FAIL' end, ''
union all
select '3. Có hàm set_unit_buy_price',
       case when exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'set_unit_buy_price')
            then 'PASS' else 'FAIL' end, ''
union all
select '4. Không ghi thẳng vào giá mua (chỉ qua hàm); anon không đọc được',
       case when not has_table_privilege('authenticated', 'public.unit_buy_prices', 'INSERT')
             and not has_table_privilege('authenticated', 'public.unit_buy_prices', 'UPDATE')
             and not has_table_privilege('anon', 'public.unit_buy_prices', 'SELECT') then 'PASS' else 'FAIL' end, ''
union all
select '5. Lịch sử giá mua chỉ người được xem giá mua đọc được',
       case when (select qual from pg_policies where tablename = 'audit_logs' and policyname = 'audit_read') like '%can_see_buy_price%'
            then 'PASS' else 'FAIL' end, ''
union all
select '6. Số xe/cont đã có giá bán', 'INFO', (select count(*)::text from public.booking_units where sell_price is not null);
