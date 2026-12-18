-- =====================================================================================================
-- GÓI 2 – KIỂM TRA migration 0007 (mốc ngày booking → nhắc việc tự động) và 0008 (danh sách tài xế).
-- Chạy TRÊN DEV sau khi chạy 0007 và 0008. Kết quả: bảng PASS / FAIL kèm "Cách xử lý". Chạy lại bao nhiêu lần cũng được.
-- An toàn: chỉ ĐỌC. Không sửa, không xoá dữ liệu. Bảng tạm "la_check" tự mất khi đóng phiên.
-- KHÔNG chạy trên Production hoặc project HUESA SMART FARM.
-- =====================================================================================================
create temp table if not exists la_check (n serial, item text, result text, detail text) on commit preserve rows;
truncate la_check;

do $$
declare
  ok boolean; v text;
  add_ text := 'insert into la_check (item, result, detail) values ($1, $2, $3)';
  pass_ text;
begin
  select string_agg(name, ', ' order by name) into v from public.organizations;
  execute add_ using '0. Tổ chức trong database (đối chiếu đúng DEV)', 'INFO', coalesce(v, '(trống)');

  -- ---------- 0007
  select count(*) = 3 into ok from information_schema.columns
  where table_schema = 'public' and table_name = 'bookings' and column_name in ('cutoff_at','empty_return_at','order_expiry_at')
    and data_type = 'timestamp with time zone';
  execute add_ using 'A1. bookings có 3 cột mốc ngày', case when ok then 'PASS' else 'FAIL' end, '';

  select pg_get_constraintdef(oid) into v from pg_constraint where conrelid = 'public.reminders'::regclass and conname = 'reminders_source_check';
  execute add_ using 'A2. Nhắc việc nhận nguồn "tự động từ booking"',
    case when v like '%booking_cutoff%' and v like '%booking_order_expiry%' then 'PASS' else 'FAIL' end, coalesce(v, 'KHÔNG CÓ');

  select exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'reminders_one_open_auto') into ok;
  execute add_ using 'A3. Mỗi mốc chỉ 1 nhắc việc đang mở', case when ok then 'PASS' else 'FAIL' end, '';

  select exists (select 1 from pg_trigger where tgrelid = 'public.bookings'::regclass and tgname = 'bookings_auto_reminders'
                 and tgenabled = 'O') into ok;
  execute add_ using 'A4. Trigger tự tạo nhắc việc đang bật', case when ok then 'PASS' else 'FAIL' end, '';

  select to_regprocedure('public.save_booking_v2(uuid,jsonb,jsonb,jsonb)') is not null
     and has_function_privilege('authenticated', 'public.save_booking_v2(uuid,jsonb,jsonb,jsonb)', 'execute')
     and not has_function_privilege('anon', 'public.save_booking_v2(uuid,jsonb,jsonb,jsonb)', 'execute') into ok;
  execute add_ using 'A5. save_booking_v2: người đăng nhập gọi được, anon không', case when ok then 'PASS' else 'FAIL' end, '';

  select not has_function_privilege('authenticated', 'public.bookings_auto_reminders()', 'execute') into ok;
  execute add_ using 'A6. Hàm trigger không gọi trực tiếp được', case when ok then 'PASS' else 'FAIL' end, '';

  select position('còn 2 giờ' in pg_get_functiondef('public.check_my_reminders(uuid)'::regprocedure)) > 0 into ok;
  execute add_ using 'A7. Thông báo thứ 2 (trước 2 giờ) đã có', case when ok then 'PASS' else 'FAIL' end, '';

  select public.reminder_kind_label('cutoff') into v;
  execute add_ using 'A8. Tên loại nhắc việc mới', case when v = 'Giao hàng trước cut-off' then 'PASS' else 'FAIL' end, v;

  select count(*)::text into v from public.bookings where cutoff_at is not null or empty_return_at is not null or order_expiry_at is not null;
  execute add_ using 'A9. Booking đã có mốc ngày', 'INFO', v || ' booking (ngay sau migration phải là 0)';

  -- ---------- 0008
  select to_regclass('public.drivers') is not null into ok;
  execute add_ using 'D1. Bảng drivers (tài xế) có', case when ok then 'PASS' else 'FAIL' end, '';
  if ok then
    select relrowsecurity into ok from pg_class where oid = 'public.drivers'::regclass;
    execute add_ using 'D2. RLS trên drivers bật', case when ok then 'PASS' else 'FAIL' end, '';
    select has_table_privilege('authenticated', 'public.drivers', 'select') and has_table_privilege('authenticated', 'public.drivers', 'insert')
       and has_table_privilege('authenticated', 'public.drivers', 'update') into ok;
    execute add_ using 'D3. Người đăng nhập xem / thêm / sửa tài xế được', case when ok then 'PASS' else 'FAIL' end, '';
    select not (has_table_privilege('authenticated', 'public.drivers', 'delete') or has_table_privilege('authenticated', 'public.drivers', 'truncate')
       or has_table_privilege('anon', 'public.drivers', 'select') or has_table_privilege('anon', 'public.drivers', 'insert')) into ok;
    execute add_ using 'D4. Không ai xoá tài xế; anon không có quyền', case when ok then 'PASS' else 'FAIL' end, '';
    select count(*)::text into v from pg_policies where schemaname = 'public' and tablename = 'drivers';
    execute add_ using 'D5. 3 policy đọc / thêm / sửa', case when v = '3' then 'PASS' else 'FAIL' end, v;
  end if;
end $$;

select n as "STT", item as "Mục kiểm tra", result as "Kết quả", detail as "Chi tiết",
       case when result = 'FAIL' then 'Không tự sửa. Chụp bảng này gửi Claude.' end as "Cách xử lý"
from la_check order by case result when 'FAIL' then 0 else 1 end, n;
