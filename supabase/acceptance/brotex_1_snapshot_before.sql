-- =====================================================================================================
-- BROTEX – BƯỚC 1 (chạy TRÊN DEV, TRƯỚC migration 0005 = 20261218000005_brotex.sql)
-- Chụp lại dữ liệu hiện có vào schema riêng "la_backup_brotex" (bản sao ngay trong database DEV),
-- kèm số dòng của từng bảng, để bước kiểm tra so sánh từng dòng sau migration.
-- * Không sửa, không xoá dữ liệu nào trong schema public. Schema la_backup_brotex không mở qua API.
-- * Đây là lớp bảo vệ thứ hai; bản sao lưu chính là file dump tải về máy (xem hướng dẫn DEV).
-- * Tự dừng nếu: không phải database Logistics (thiếu Phase 1 / 2A), đã có một phần migration 0005,
--   hoặc đã chụp trước đó.
-- * KHÔNG chạy trên Production hoặc project HUESA SMART FARM.
-- =====================================================================================================
begin;

do $$ begin
  if exists (select 1 from information_schema.schemata where schema_name = 'la_backup_brotex') then
    raise exception 'Schema la_backup_brotex đã tồn tại: đã chụp trước đó. Không chạy lại để giữ bản chụp gốc.';
  end if;
  -- Phase 1 (save_booking, booking_units) and Phase 2A (0003: notifications, check_my_reminders) must be there.
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'save_booking')
     or not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'booking_units') then
    raise exception 'Không thấy database Logistics Phase 1 (save_booking, booking_units). Có thể đang mở nhầm project: dừng lại, kiểm tra tên project.';
  end if;
  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'notifications')
     or not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'check_my_reminders') then
    raise exception 'Chưa có migration 0003 (Phase 2A) trên database này. Brotex cần 0003 + 0004 trước. Có thể đang mở nhầm project (Production?): dừng lại, báo Claude.';
  end if;
  -- Nothing of migration 0005 yet (checked on several objects, not one)
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name in ('unit_trips', 'brotex_containers_v'))
     or exists (select 1 from information_schema.columns where table_schema = 'public'
                and ((table_name = 'customers' and column_name = 'flow')
                  or (table_name = 'booking_units' and column_name in ('cont_stage', 'packed_at', 'delivered_at'))))
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
                and p.proname in ('is_brotex_booking', 'anchor_days', 'set_unit_stage', 'add_trip', 'replace_trip', 'cancel_trip',
                                  'booking_units_brotex_check', 'booking_units_keep_trips')) then
    raise exception 'Đã có một phần của migration 0005 trên database này. Không chụp nữa: chạy brotex_2_verify_after.sql để xem trạng thái, rồi báo Claude.';
  end if;
end $$;

create schema la_backup_brotex;
revoke all on schema la_backup_brotex from public;
do $$ begin
  execute 'revoke all on schema la_backup_brotex from anon, authenticated';
exception when undefined_object then null; end $$;

create table la_backup_brotex.fingerprint (table_name text primary key, row_count bigint not null, taken_at timestamptz not null default now());

do $$
declare t text;
begin
  for t in select table_name from information_schema.tables
           where table_schema = 'public' and table_type = 'BASE TABLE' order by 1 loop
    execute format('create table la_backup_brotex.%I as table public.%I', t, t);
    execute format('insert into la_backup_brotex.fingerprint (table_name, row_count) select %L, count(*) from public.%I', t, t);
  end loop;
end $$;

commit;

-- Bảng kết quả: dòng đầu cho biết đúng database nào (tổ chức + số booking) để bạn đối chiếu trước khi chạy migration.
select 'Tổ chức trong database' as "Hạng mục", string_agg(name, ' · ' order by name) as "Giá trị" from public.organizations
union all
select 'Bảng ' || table_name, row_count::text || ' dòng' from la_backup_brotex.fingerprint
union all
select 'Lúc chụp (giờ VN)', to_char(max(taken_at) at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI') from la_backup_brotex.fingerprint;
