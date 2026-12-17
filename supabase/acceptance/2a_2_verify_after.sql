-- PHASE 2A – BƯỚC 3 (chạy TRÊN DEV, SAU migration 0003; chạy lại sau rollback nếu có rollback)
-- Chỉ đọc. Trả về bảng PASS/FAIL: dữ liệu Phase 1 không mất / không sai / không nhân đôi,
-- nhắc việc cũ được chuyển đúng, RLS và quyền đúng, không có thông báo trùng.
create temp table if not exists la_check (n serial, item text, result text, detail text) on commit preserve rows;
truncate la_check;

do $$
declare
  t record; cnt bigint; m text; migrated boolean;
  lost bigint; changed bigint; dup bigint; x bigint;
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'la_backup_2a') then
    raise exception 'Không thấy bản chụp la_backup_2a: hãy chạy 2a_1_snapshot_before.sql trước migration.';
  end if;
  migrated := exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'notifications');
  insert into la_check (item, result, detail) values ('Trạng thái migration 0003', 'INFO',
    case when migrated then 'Đã áp dụng' else 'Chưa áp dụng / đã rollback' end);

  -- 1. Every Phase 1 table: same rows, same content (reminders checked separately; audit rows of reminders excluded)
  for t in select * from la_backup_2a.fingerprint where table_name <> 'reminders' order by table_name loop
    if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = t.table_name) then
      insert into la_check (item, result, detail) values ('Bảng ' || t.table_name, 'FAIL', 'Bảng không còn'); continue;
    end if;
    execute format($q$select count(*), md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.%I x %s$q$,
      t.table_name, case when t.table_name = 'audit_logs' then 'where x.table_name <> ''reminders''' else '' end) into cnt, m;
    if t.table_name = 'audit_logs' then
      -- new history rows may be added by people using DEV after the snapshot: old rows must be intact
      execute $q$select count(*) from la_backup_2a.audit_logs b where b.table_name <> 'reminders'
                 and not exists (select 1 from public.audit_logs a where a.id = b.id and a::text = b::text)$q$ into lost;
      insert into la_check (item, result, detail) values ('Lịch sử (audit_logs)', case when lost = 0 then 'PASS' else 'FAIL' end,
        format('%s dòng lúc chụp, %s dòng bây giờ, %s dòng cũ bị mất/sửa', t.row_count, cnt, lost));
    else
      insert into la_check (item, result, detail) values ('Bảng ' || t.table_name,
        case when cnt = t.row_count and m = t.md5 then 'PASS' when cnt <> t.row_count then 'FAIL' else 'CHECK' end,
        format('%s dòng lúc chụp, %s dòng bây giờ%s', t.row_count, cnt,
          case when cnt = t.row_count and m <> t.md5 then ' – nội dung khác (có ai sửa trên DEV sau khi chụp?)' else '' end));
    end if;
  end loop;

  -- 2. Reminders: nothing lost, no duplicates, status converted correctly
  execute 'select count(*) from la_backup_2a.reminders b where not exists (select 1 from public.reminders r where r.id = b.id)' into lost;
  execute 'select count(*) - count(distinct id) from public.reminders' into dup;
  insert into la_check (item, result, detail) values ('Nhắc việc cũ còn đủ, không nhân đôi', case when lost = 0 and dup = 0 then 'PASS' else 'FAIL' end,
    format('%s mất, %s trùng id', lost, dup));
  if migrated then
    execute $q$select count(*) from la_backup_2a.reminders b join public.reminders r using (id)
      where r.status <> case when b.done then 'done' else 'open' end
         or r.title is distinct from b.title or r.booking_id is distinct from b.booking_id
         or r.notes is distinct from b.notes or r.assigned_to is distinct from b.assigned_to
         or (b.due_at is not null and r.due_at <> b.due_at)$q$ into changed;
    insert into la_check (item, result, detail) values ('Nhắc việc cũ chuyển đúng (xong → Đã hoàn thành, chưa xong → Chưa hoàn thành)',
      case when changed = 0 then 'PASS' else 'FAIL' end, format('%s dòng sai', changed));
    execute $q$select count(*) from la_backup_2a.reminders where due_at is null$q$ into x;
    execute $q$select count(*) from la_backup_2a.reminders b join public.reminders r using (id)
      where b.due_at is null and (r.due_at is not null or r.remind_at is not null
        or exists (select 1 from public.notifications n where n.reminder_id = r.id and n.kind in ('remind', 'overdue')))$q$ into lost;
    insert into la_check (item, result, detail) values ('Nhắc việc cũ không có hạn → "Chưa thiết lập Deadline" (không bị gán ngày tạo, không quá hạn, không thông báo)',
      case when lost = 0 then 'PASS' else 'FAIL' end, format('%s nhắc việc không có hạn, %s bị gán Deadline hoặc có thông báo', x, lost));
    select count(*) into x from information_schema.columns
      where table_schema = 'public' and table_name = 'reminders' and column_name = 'due_at' and is_nullable = 'YES';
    insert into la_check (item, result, detail) values ('Đúng bản migration 0003 mới nhất (cho phép nhắc việc cũ chưa có Deadline)',
      case when x = 1 then 'PASS' else 'FAIL' end, case when x = 1 then 'OK' else 'Đang chạy bản 0003 cũ: báo Claude' end);
    execute $q$select count(*) from (select 1 from public.notifications group by reminder_id, user_id, kind, trigger_at having count(*) > 1) d$q$ into dup;
    insert into la_check (item, result, detail) values ('Không có thông báo trùng', case when dup = 0 then 'PASS' else 'FAIL' end, format('%s nhóm trùng', dup));
  else
    execute $q$select count(*) from la_backup_2a.reminders b join public.reminders r using (id) where r.done is distinct from b.done$q$ into changed;
    insert into la_check (item, result, detail) values ('Sau rollback: cờ done của nhắc việc cũ như ban đầu', case when changed = 0 then 'PASS' else 'FAIL' end,
      format('%s dòng sai', changed));
  end if;

  -- 3. Security: RLS on every public table, nothing granted to anon, reminders cannot be deleted
  select count(*) into x from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  insert into la_check (item, result, detail) values ('RLS bật trên mọi bảng public', case when x = 0 then 'PASS' else 'FAIL' end,
    coalesce((select string_agg(c.relname, ', ') from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), 'tất cả đều bật'));
  if migrated then
    select count(*) into x from information_schema.role_table_grants
      where table_schema = 'public' and table_name in ('reminders', 'notifications') and grantee = 'anon';
    insert into la_check (item, result, detail) values ('Khách chưa đăng nhập (anon) không có quyền trên reminders / notifications',
      case when x = 0 then 'PASS' else 'FAIL' end, format('%s quyền', x));
    select count(*) into x from information_schema.role_table_grants
      where table_schema = 'public' and table_name = 'reminders' and privilege_type = 'DELETE' and grantee in ('anon', 'authenticated');
    insert into la_check (item, result, detail) values ('Không ai xoá được nhắc việc qua API', case when x = 0 then 'PASS' else 'FAIL' end, format('%s quyền DELETE', x));
    select count(*) into x from information_schema.role_column_grants
      where table_schema = 'public' and table_name = 'notifications' and grantee = 'authenticated' and privilege_type = 'UPDATE' and column_name <> 'read_at';
    insert into la_check (item, result, detail) values ('Thông báo: người dùng chỉ sửa được read_at', case when x = 0 then 'PASS' else 'FAIL' end, format('%s cột khác', x));
    select count(*) into x from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('check_my_reminders', 'snooze_reminder', 'set_reminder_status', 'reminders_before_write', 'reminders_notify_assignee', 'reminders_unit_removed');
    insert into la_check (item, result, detail) values ('Đủ 6 hàm Phase 2A', case when x = 6 then 'PASS' else 'FAIL' end, format('%s / 6', x));
  end if;
end $$;

select n as "#", item as "Hạng mục", result as "Kết quả", detail as "Chi tiết" from la_check order by n;
