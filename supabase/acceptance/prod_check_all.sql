-- KIỂM TRA TỔNG sau khi chạy all_migrations_0001_0016.sql trên PRODUCTION (database mới). Chỉ ĐỌC.
select '0. Project đang mở' as "Mục kiểm tra", 'INFO' as "Kết quả", current_database() || ' · ' || (select count(*) from public.organizations)::text || ' tổ chức' as "Chi tiết"
union all
select '1. Đủ bảng chính (booking, xe, nhắc việc, Brotex, tài xế, giá NVT, báo giá, giá mua)',
       case when (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname in (
         'organizations','profiles','organization_members','customers','suppliers','locations','vehicle_types','bookings','booking_units',
         'reminders','notifications','unit_trips','drivers','supplier_rates','buy_price_viewers','customer_quotes','customer_quote_lines',
         'unit_buy_prices','export_history','audit_logs')) = 20 then 'PASS' else 'FAIL' end, ''
union all
select '2. Mọi bảng đều bật bảo vệ theo dòng (RLS)',
       case when not exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity)
            then 'PASS' else 'FAIL' end,
       coalesce((select string_agg(relname, ', ') from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity), '')
union all
select '3. Người chưa đăng nhập (anon) không đọc được bảng nào',
       case when not exists (select 1 from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public' and privilege_type = 'SELECT')
            then 'PASS' else 'FAIL' end, ''
union all
select '4. Có các hàm của mọi phase (lưu booking, nhắc việc, Brotex, giá, báo giá, khôi phục, thành viên)',
       case when (select count(distinct proname) from pg_proc where pronamespace = 'public'::regnamespace and proname in (
         'save_booking','save_booking_v2','check_my_reminders','replace_trip','set_unit_buy_price','save_customer_quote','restore_backup',
         'add_member','set_member_role','set_member_disabled','bootstrap_organization')) = 11 then 'PASS' else 'FAIL' end, ''
union all
select '5. Trigger nhắc việc tự động / thông báo đang bật',
       case when (select count(*) from pg_trigger where tgname in ('bookings_auto_reminders','reminders_before_write','reminders_notify_assignee') and tgenabled = 'O') = 3
            then 'PASS' else 'FAIL' end, ''
union all
select '6. Không có dữ liệu thử [TEST]',
       case when not exists (select 1 from public.organizations where name like '%[TEST]%' or name like 'Công ty Test%')
             and not exists (select 1 from public.bookings where customer_name like '%[TEST]%') then 'PASS' else 'FAIL' end, ''
union all
select '6b. Migration 0016 (liên hệ nhà vận tải / địa điểm, giai đoạn Chờ kiểm hoá cho mọi xe)',
       case when (select count(*) from information_schema.columns where table_schema = 'public' and (table_name, column_name) in (
               ('suppliers','company_name'),('suppliers','contact_name'),('suppliers','contact_phone'),
               ('locations','contact_name'),('locations','contact_phone'),('locations','map_url'),('customers','map_url'))) = 7
             and exists (select 1 from pg_constraint where conname = 'booking_units_cont_stage_check' and pg_get_constraintdef(oid) like '%waiting_inspection%')
             and not exists (select 1 from pg_trigger where tgname = 'booking_units_brotex_check')
            then 'PASS' else 'FAIL' end, ''
union all
select '6c. Migration 0017 (trang Kiểm dịch: bảng quarantine_lots, bật RLS, anon không có quyền)',
       case when to_regclass('public.quarantine_lots') is not null
             and (select relrowsecurity from pg_class where oid = to_regclass('public.quarantine_lots'))
             and not exists (select 1 from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'
                             and table_name = 'quarantine_lots')
            then 'PASS' else 'FAIL' end, ''
union all
select '6d. Migration 0018 (Phí cảng & cược: bảng port_fees, bật RLS, anon không có quyền)',
       case when to_regclass('public.port_fees') is not null
             and (select relrowsecurity from pg_class where oid = to_regclass('public.port_fees'))
             and not exists (select 1 from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'
                             and table_name = 'port_fees')
            then 'PASS' else 'FAIL' end, ''
union all
select '6e. Migration 0019 (đồng bộ ngày / tài xế / nhắc việc / tên Danh mục: 7 trigger)',
       case when (select count(*) from pg_trigger where not tgisinternal and tgname in ('booking_units_sync_dates', 'unit_trips_sync_dates',
                  'bookings_follow_time', 'customers_rename_follow', 'suppliers_rename_follow', 'locations_rename_follow',
                  'vehicle_types_rename_follow')) = 7 then 'PASS' else 'FAIL' end, ''
union all
select '6f. Migration 0020 (trạng thái booking tự cập nhật theo xe)',
       case when exists (select 1 from pg_trigger where not tgisinternal and tgname = 'booking_units_sync_status') then 'PASS' else 'FAIL' end, ''
union all
select '7. Chủ tổ chức (sau bước tạo tổ chức)', 'INFO',
       coalesce((select string_agg(p.email || ' @ ' || o.name, ', ') from public.organization_members m join public.profiles p on p.id = m.user_id
                 join public.organizations o on o.id = m.org_id where m.role = 'owner'), 'chưa có');
