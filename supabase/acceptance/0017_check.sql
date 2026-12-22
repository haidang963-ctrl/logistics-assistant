-- KIỂM TRA sau khi chạy migration 0017 (20261222000017_quarantine_lots.sql) trên database ĐANG DÙNG. Chỉ ĐỌC.
-- Kết quả đúng: mọi dòng PASS (dòng INFO chỉ để xem).
select '0. Project đang mở' as "Mục kiểm tra", 'INFO' as "Kết quả",
       current_database() || ' · ' || (select count(*) from public.bookings)::text || ' booking' as "Chi tiết"
union all
select '1. Có bảng Kiểm dịch (quarantine_lots) đủ cột',
       case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'quarantine_lots'
                  and column_name in ('customer_name','filed_on','lot_code','lot_count','fee_kd','fee_ops','fee_advance','total','notes','done')) = 10
            then 'PASS' else 'FAIL' end, ''
union all
select '2. Bảo vệ theo dòng (RLS) đang bật',
       case when (select relrowsecurity from pg_class where oid = to_regclass('public.quarantine_lots')) then 'PASS' else 'FAIL' end, ''
union all
select '3. Người chưa đăng nhập (anon) không có quyền',
       case when not exists (select 1 from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'
                             and table_name = 'quarantine_lots') then 'PASS' else 'FAIL' end, ''
union all
select '4. Có lịch sử thay đổi (audit) và tự tăng version',
       case when (select count(*) from pg_trigger where tgrelid = to_regclass('public.quarantine_lots')
                  and tgname in ('quarantine_lots_audit','quarantine_lots_touch','quarantine_lots_before_write')) = 3 then 'PASS' else 'FAIL' end, ''
union all
select '5. Các bảng cũ không đổi (vẫn có booking, xe, tài xế)',
       case when to_regclass('public.bookings') is not null and to_regclass('public.booking_units') is not null
             and to_regclass('public.drivers') is not null then 'PASS' else 'FAIL' end, '';
