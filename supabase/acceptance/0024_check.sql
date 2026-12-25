-- KIỂM TRA sau khi chạy migration 0024. Chỉ ĐỌC. Kết quả đúng: mọi dòng PASS.
select '0. Số khoản phí đang có' as "Mục kiểm tra", 'INFO' as "Kết quả", (select count(*) from public.port_fees)::text || ' khoản' as "Chi tiết"
union all
select '1. Có ô tên người trả và tên phí', case when count(*) = 2 then 'PASS' else 'FAIL' end, count(*)::text || '/2 cột'
from information_schema.columns where table_schema = 'public' and table_name = 'port_fees' and column_name in ('payer_name', 'fee_name')
union all
select '2. Chọn được Người khác', case when count(*) = 1 then 'PASS' else 'FAIL' end, ''
from pg_constraint where conname = 'port_fees_payer_check' and conrelid = 'public.port_fees'::regclass and pg_get_constraintdef(oid) like '%other%'
union all
select '3. Phần tự kiểm khi lưu đã cập nhật', case when count(*) = 1 then 'PASS' else 'FAIL' end, ''
from pg_trigger t join pg_proc p on p.oid = t.tgfoid
where t.tgrelid = 'public.port_fees'::regclass and t.tgname = 'port_fees_before_write' and t.tgenabled = 'O' and p.prosrc like '%payer_name%'
union all
select '4. Vẫn khoá theo tổ chức (RLS)', case when relrowsecurity then 'PASS' else 'FAIL' end, '' from pg_class where oid = 'public.port_fees'::regclass;
