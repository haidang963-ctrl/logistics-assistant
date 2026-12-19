-- KIỂM TRA migration 0014 (Phase 4: khôi phục từ file sao lưu). Chỉ ĐỌC. Chạy trên DEV sau 0014.
-- Không chạy trên Production / HUESA.
select '0. Tổ chức trong database' as "Mục kiểm tra", 'INFO' as "Kết quả",
       (select string_agg(name, ', ' order by name) from public.organizations) as "Chi tiết"
union all
select '1. Có 3 hàm khôi phục (restore_backup, restore_backup_run, restore_upsert_row)',
       case when (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
                  and proname in ('restore_backup', 'restore_backup_run', 'restore_upsert_row') and prosecdef) = 3 then 'PASS' else 'FAIL' end, ''
union all
select '2. Người dùng chỉ gọi được restore_backup (hàm bên trong bị chặn); anon bị chặn',
       case when has_function_privilege('authenticated', 'public.restore_backup(uuid,text,jsonb,boolean)', 'EXECUTE')
             and not has_function_privilege('authenticated', 'public.restore_backup_run(uuid,text,jsonb,boolean)', 'EXECUTE')
             and not has_function_privilege('authenticated', 'public.restore_upsert_row(text,uuid,jsonb,text)', 'EXECUTE')
             and not has_function_privilege('anon', 'public.restore_backup(uuid,text,jsonb,boolean)', 'EXECUTE') then 'PASS' else 'FAIL' end, ''
union all
select '3. Nhắc việc tự động / thông báo / kiểm tra nhắc việc vẫn BẬT',
       case when (select count(*) from pg_trigger where tgname in ('bookings_auto_reminders', 'reminders_before_write', 'reminders_notify_assignee')
                  and tgenabled = 'O') = 3 then 'PASS' else 'FAIL' end, ''
union all
select '4. Chỉ chủ tổ chức được khôi phục (người không đăng nhập bị từ chối)',
       case when (select prosrc from pg_proc where proname = 'restore_backup' and pronamespace = 'public'::regnamespace) like '%has_role(p_org, array[''owner''])%'
            then 'PASS' else 'FAIL' end, ''
union all
select '5. Số booking / nhắc việc (để so trước-sau, không đổi)', 'INFO',
       (select count(*)::text from public.bookings) || ' booking · ' || (select count(*)::text from public.reminders) || ' nhắc việc';
