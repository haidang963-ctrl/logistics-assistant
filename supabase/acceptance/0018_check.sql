-- KIỂM TRA sau khi chạy migration 0018 (20261222000018_port_fees.sql) trên database ĐANG DÙNG. Chỉ ĐỌC.
-- Kết quả đúng: mọi dòng PASS (dòng INFO chỉ để xem).
select '0. Project đang mở' as "Mục kiểm tra", 'INFO' as "Kết quả",
       current_database() || ' · ' || (select count(*) from public.bookings)::text || ' booking' as "Chi tiết"
union all
select '1. Có bảng Phí cảng & cược (port_fees) đủ cột',
       case when (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'port_fees'
                  and column_name in ('booking_id','unit_id','paid_on','fee_kind','place','payer','amount','invoice_no','collected',
                                      'deposit_state','refunded_on','notes')) = 12
            then 'PASS' else 'FAIL' end, ''
union all
select '2. Bảo vệ theo dòng (RLS) đang bật',
       case when (select relrowsecurity from pg_class where oid = to_regclass('public.port_fees')) then 'PASS' else 'FAIL' end, ''
union all
select '3. Người chưa đăng nhập (anon) không có quyền',
       case when not exists (select 1 from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'
                             and table_name = 'port_fees') then 'PASS' else 'FAIL' end, ''
union all
select '4. Có lịch sử thay đổi (audit), tự tăng version, kiểm booking / cont',
       case when (select count(*) from pg_trigger where tgrelid = to_regclass('public.port_fees')
                  and tgname in ('port_fees_audit','port_fees_touch','port_fees_before_write')) = 3 then 'PASS' else 'FAIL' end, ''
union all
select '5. Các bảng cũ không đổi (booking, xe, Kiểm Dịch Y Tế)',
       case when to_regclass('public.bookings') is not null and to_regclass('public.booking_units') is not null
             and to_regclass('public.quarantine_lots') is not null then 'PASS' else 'FAIL' end, '';
