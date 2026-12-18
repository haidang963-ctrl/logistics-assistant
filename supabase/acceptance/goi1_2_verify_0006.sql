-- =====================================================================================================
-- GÓI 1 – KIỂM TRA migration 0006 (khu vực đóng hàng + kiểm hoá). Chạy TRÊN DEV ngay sau 0006.
-- Kết quả: bảng PASS / FAIL kèm "Cách xử lý". Chạy lại bao nhiêu lần cũng được.
-- An toàn: chỉ ĐỌC. Không sửa, không xoá dữ liệu. Bảng tạm "la_check" tự mất khi đóng phiên.
-- KHÔNG chạy trên Production hoặc project HUESA SMART FARM.
-- =====================================================================================================
create temp table if not exists la_check (n serial, item text, result text, detail text, fix text) on commit preserve rows;
truncate la_check;

do $$
declare
  v_org text; v_pa record; v_in record; v_con text; v_total bigint; v_changed bigint;
  v_upd boolean; v_anon boolean;
  add_ text := 'insert into la_check (item, result, detail, fix) values ($1, $2, $3, $4)';
begin
  select string_agg(name, ', ' order by name) into v_org from public.organizations;
  execute add_ using '0. Tổ chức trong database', 'INFO', coalesce(v_org, '(trống)'),
    'Đối chiếu: phải là tổ chức của Logistics Assistant DEV.';

  select data_type, character_maximum_length, is_nullable, column_default into v_pa
  from information_schema.columns where table_schema = 'public' and table_name = 'booking_units' and column_name = 'packing_area';
  execute add_ using '1. Cột booking_units.packing_area',
    case when v_pa.data_type = 'text' and v_pa.is_nullable = 'YES' and v_pa.column_default is null then 'PASS' else 'FAIL' end,
    coalesce(v_pa.data_type || ', null=' || v_pa.is_nullable, 'KHÔNG CÓ'),
    'Chưa chạy 0006 hoặc chạy bản khác: gửi Claude ảnh bảng này.';

  select data_type, is_nullable, column_default into v_in
  from information_schema.columns where table_schema = 'public' and table_name = 'booking_units' and column_name = 'inspection';
  execute add_ using '2. Cột booking_units.inspection',
    case when v_in.data_type = 'boolean' and v_in.is_nullable = 'NO' and v_in.column_default = 'false' then 'PASS' else 'FAIL' end,
    coalesce(v_in.data_type || ', null=' || v_in.is_nullable || ', mặc định=' || coalesce(v_in.column_default, '-'), 'KHÔNG CÓ'),
    'Chưa chạy 0006 hoặc chạy bản khác: gửi Claude ảnh bảng này.';

  select pg_get_constraintdef(oid) into v_con from pg_constraint
  where conrelid = 'public.booking_units'::regclass and conname = 'booking_units_packing_area_len';
  execute add_ using '3. Giới hạn 100 ký tự cho khu vực đóng hàng',
    case when v_con like '%100%' then 'PASS' else 'FAIL' end, coalesce(v_con, 'KHÔNG CÓ'),
    'Thiếu ràng buộc: gửi Claude ảnh bảng này.';

  if v_pa.data_type is not null and v_in.data_type is not null then
    execute 'select count(*), count(*) filter (where inspection or packing_area is not null) from public.booking_units'
      into v_total, v_changed;
    execute add_ using '4. Dữ liệu xe/cont cũ', 'INFO',
      v_total || ' xe/cont; ' || v_changed || ' đã có khu vực đóng hàng hoặc kiểm hoá',
      'Ngay sau migration số sau phải là 0. Sau khi thử app thì tăng theo số cont bạn đã sửa: bình thường.';
  end if;

  v_upd := has_table_privilege('authenticated', 'public.booking_units', 'UPDATE');
  execute add_ using '5. Người đăng nhập vẫn sửa được xe/cont (quyền cũ giữ nguyên)',
    case when v_upd then 'PASS' else 'FAIL' end, case when v_upd then 'có quyền UPDATE' else 'MẤT quyền UPDATE' end,
    'Không tự sửa: gửi Claude ảnh bảng này.';

  v_anon := has_table_privilege('anon', 'public.booking_units', 'SELECT')
         or has_table_privilege('anon', 'public.booking_units', 'UPDATE');
  execute add_ using '6. Khách chưa đăng nhập (anon) không đọc/sửa được xe/cont',
    case when v_anon then 'FAIL' else 'PASS' end, case when v_anon then 'anon CÓ quyền' else 'anon không có quyền' end,
    'Không tự sửa: gửi Claude ảnh bảng này.';

  execute add_ using '7. RLS trên booking_units còn bật',
    case when (select relrowsecurity from pg_class where oid = 'public.booking_units'::regclass) then 'PASS' else 'FAIL' end,
    '', 'Không tự sửa: gửi Claude ảnh bảng này.';
end $$;

select n as "STT", item as "Mục kiểm tra", result as "Kết quả", detail as "Chi tiết",
       case when result = 'PASS' then null else fix end as "Cách xử lý"
from la_check order by case result when 'FAIL' then 0 else 1 end, n;
