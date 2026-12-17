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
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'notifications') then
    raise exception 'Bảng notifications đã có: migration 0003 có vẻ đã chạy rồi. Dừng lại.';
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
