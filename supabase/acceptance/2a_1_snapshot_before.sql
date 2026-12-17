-- PHASE 2A – BƯỚC 1 (chạy TRÊN DEV, TRƯỚC migration 0003)
-- Chụp lại dữ liệu hiện có vào schema riêng "la_backup_2a" (một bản sao trong chính database DEV),
-- kèm "dấu vân tay" (số dòng + md5) của từng bảng để so sánh sau migration.
-- Không sửa, không xoá dữ liệu nào trong schema public. Schema la_backup_2a không mở qua API.
-- Đây là lớp bảo vệ thứ hai; bản sao lưu chính là file dump tải về máy (xem docs/PHASE2A-NGHIEM-THU-DEV.md).
begin;

do $$ begin
  if exists (select 1 from information_schema.schemata where schema_name = 'la_backup_2a') then
    raise exception 'Schema la_backup_2a đã tồn tại: đã chụp trước đó. Không chạy lại để giữ bản chụp gốc.';
  end if;
  -- Phase 1 must be there (right project), and nothing of migration 0003 yet (checked on several objects, not one)
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'save_booking')
     or not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'booking_units') then
    raise exception 'Không thấy database Phase 1 (save_booking, booking_units). Có thể đang mở nhầm project: dừng lại, kiểm tra tên project.';
  end if;
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'notifications')
     or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reminders' and column_name in ('kind', 'status', 'remind_at'))
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
                and p.proname in ('check_my_reminders', 'snooze_reminder', 'set_reminder_status', 'reminders_before_write', 'reminders_unit_removed'))
     or exists (select 1 from information_schema.triggers where trigger_name in ('reminders_before_write', 'booking_units_reminders_unit_removed')) then
    raise exception 'Đã có một phần của migration 0003 trên database này. Không chụp nữa: chạy 2a_2_verify_after.sql để xem trạng thái, rồi báo Claude.';
  end if;
end $$;

create schema la_backup_2a;
revoke all on schema la_backup_2a from public;
do $$ begin
  execute 'revoke all on schema la_backup_2a from anon, authenticated';
exception when undefined_object then null; end $$;

create table la_backup_2a.fingerprint (table_name text primary key, row_count bigint not null, md5 text, taken_at timestamptz not null default now());

do $$
declare t text;
begin
  for t in select table_name from information_schema.tables
           where table_schema = 'public' and table_type = 'BASE TABLE' order by 1 loop
    execute format('create table la_backup_2a.%I as table public.%I', t, t);
    execute format($q$insert into la_backup_2a.fingerprint (table_name, row_count, md5)
      select %L, count(*), md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.%I x %s$q$,
      t, t, case when t = 'audit_logs' then 'where x.table_name <> ''reminders''' else '' end);
  end loop;
end $$;

commit;

select table_name as "Bảng", row_count as "Số dòng", md5 as "Dấu vân tay", taken_at as "Lúc chụp"
from la_backup_2a.fingerprint order by 1;
