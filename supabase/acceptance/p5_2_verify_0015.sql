-- KIỂM TRA migration 0015 (Phase 5: thành viên + logo báo giá). Chỉ ĐỌC. Chạy trên DEV sau 0015.
-- Không chạy trên Production / HUESA.
select '0. Thành viên hiện có' as "Mục kiểm tra", 'INFO' as "Kết quả",
       (select string_agg(p.email || ' = ' || m.role, ', ' order by m.role) from public.organization_members m join public.profiles p on p.id = m.user_id) as "Chi tiết"
union all
select '1. Có cột tạm khoá thành viên và cột logo báo giá',
       case when exists (select 1 from information_schema.columns where table_name = 'organization_members' and column_name = 'disabled')
             and exists (select 1 from information_schema.columns where table_name = 'organizations' and column_name = 'print_logo') then 'PASS' else 'FAIL' end, ''
union all
select '2. Không ai đang bị khoá sau khi chạy (dữ liệu cũ giữ nguyên)',
       case when not exists (select 1 from public.organization_members where disabled) then 'PASS' else 'FAIL' end, ''
union all
select '3. Có 3 hàm quản lý thành viên; người dùng không ghi thẳng bảng thành viên',
       case when (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('add_member', 'set_member_role', 'set_member_disabled')) = 3
             and not has_table_privilege('authenticated', 'public.organization_members', 'UPDATE')
             and not has_table_privilege('authenticated', 'public.organization_members', 'INSERT')
             and not exists (select 1 from pg_policies where tablename = 'organization_members' and policyname = 'members_admin') then 'PASS' else 'FAIL' end, ''
union all
select '4. Quyền truy cập bỏ qua thành viên bị khoá',
       case when (select prosrc from pg_proc where proname = 'has_role' and pronamespace = 'public'::regnamespace) like '%not disabled%'
             and (select prosrc from pg_proc where proname = 'is_member' and pronamespace = 'public'::regnamespace) like '%not disabled%' then 'PASS' else 'FAIL' end, '';
