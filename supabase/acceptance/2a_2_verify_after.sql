-- =====================================================================================================
-- PHASE 2A – BƯỚC KIỂM TRA (chạy TRÊN DEV sau migration 0003; chạy lại sau rollback nếu có rollback)
-- Kết quả: bảng PASS / FAIL / CẢNH BÁO kèm "Cách xử lý". Chạy lại bao nhiêu lần cũng được.
--
-- An toàn:
--  * Không sửa, không xoá dữ liệu nào. Chỉ tạo bảng tạm "la_check" và hàm tạm "pg_temp.add" (tự mất khi đóng phiên).
--  * Phần D (kiểm tra RLS thực tế) tạo 3 user thử + 2 tổ chức thử "[TEST] RLS …" rồi HUỶ TOÀN BỘ ngay trong
--    cùng lệnh (rollback bằng savepoint): không để lại user, tổ chức, booking hay thông báo nào.
--  * KHÔNG chạy trên Production hoặc project HUESA SMART FARM.
--
-- Các phần: A. phiên bản migration · B. dữ liệu so với bản chụp · C. quyền (tính cả quyền kế thừa từ PUBLIC)
--           D. RLS thực tế giữa 2 tổ chức · E. chống trùng thông báo
-- =====================================================================================================
create temp table if not exists la_check (n serial, item text, result text, detail text, fix text) on commit preserve rows;
truncate la_check;
create or replace function pg_temp.add(p_item text, p_ok boolean, p_detail text, p_fix text default null, p_warn boolean default false)
returns void language sql as $$
  insert into la_check (item, result, detail, fix)
  values (p_item, case when p_ok then 'PASS' when p_warn then 'CẢNH BÁO' else 'FAIL' end, p_detail,
          case when p_ok then null else p_fix end)
$$;

-- ---------- A. Phiên bản migration 0003 --------------------------------------------------------------
do $$
declare
  -- md5 of each function body exactly as written in 20261218000003_reminders.sql (commit ccf7f0a).
  -- prosrc is the function body text as written, identical on every PostgreSQL version.
  -- Carriage returns are ignored: copying the file through Windows Notepad into the SQL Editor turns line ends into CRLF.
  exp_fn jsonb := '{
    "reminders_before_write":"fc91478b86a64123e6f36d4ab1776116", "reminders_unit_removed":"d0466b6eb83a7ad11059e422a8c52498",
    "reminder_kind_label":"b6b2dfa966f425f6b871c454cde5e01f", "vn_time":"45fc1c76af5a29e01371d48c4cf92ff5",
    "check_my_reminders":"bc3a6dddd64eaf5a9c238bea56570f47", "snooze_reminder":"b1a4fab212d5bf470dfd8fc03538fb2c",
    "set_reminder_status":"ccc50fc47cb061ddd541b3b31d3f3b58", "reminders_notify_assignee":"c5c8125e43553df90ffdcc91c40a4a22",
    "audit_changes":"058b0fe19167291fa94b7bf06742b83e"}';
  exp_cols text := 'assigned_to:uuid:YES,booking_id:uuid:YES,cancel_reason:text:YES,cancelled_at:timestamp with time zone:YES,'
    'cancelled_by:uuid:YES,completed_at:timestamp with time zone:YES,completed_by:uuid:YES,created_at:timestamp with time zone:NO,'
    'created_by:uuid:YES,customer_id:uuid:YES,due_at:timestamp with time zone:YES,id:uuid:NO,kind:text:NO,notes:text:YES,org_id:uuid:NO,'
    'priority:text:NO,remind_at:timestamp with time zone:YES,remind_before_min:integer:YES,snooze_count:integer:NO,'
    'snoozed_at:timestamp with time zone:YES,source:text:NO,status:text:NO,title:text:NO,unit_id:uuid:YES,unit_removed:text:YES,'
    'updated_at:timestamp with time zone:NO,updated_by:uuid:YES,version:integer:NO';
  exp_con text[] := array['notifications_kind_check','notifications_once','reminders_kind_check','reminders_priority_check',
    'reminders_remind_before_min_check','reminders_remind_needs_deadline','reminders_source_check','reminders_status_check',
    'reminders_title_not_blank','reminders_unit_id_fkey','reminders_customer_id_fkey','reminders_booking_id_fkey'];
  exp_pol text[] := array['notifications.notifications_mark_read','notifications.notifications_read','reminders.reminders_insert',
    'reminders.reminders_read','reminders.reminders_update'];
  exp_trg text[] := array['booking_units.booking_units_reminders_unit_removed','reminders.reminders_before_write',
    'reminders.reminders_notify_assignee'];
  exp_idx text[] := array['notifications_once','notifications_unread_idx','notifications_user_idx','reminders_assignee_idx',
    'reminders_booking_idx','reminders_org_status_due_idx','reminders_org_status_remind_idx','reminders_unit_idx'];
  k text; v text; got text; diffs text[] := '{}'; present int := 0; total int := 0;
  phase2_fns text[] := array['reminders_before_write','reminders_unit_removed','reminder_kind_label','vn_time',
    'check_my_reminders','snooze_reminder','set_reminder_status','reminders_notify_assignee'];
begin
  -- what is there at all (to tell "applied", "not applied / rolled back" and "half applied" apart)
  total := 4;
  present := (exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'notifications'))::int
    + (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reminders' and column_name = 'kind'))::int
    + (exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'check_my_reminders'))::int
    + (exists (select 1 from information_schema.triggers where trigger_name = 'reminders_before_write'))::int;

  if present = 0 then
    insert into la_check (item, result, detail) values ('A1. Migration 0003', 'INFO', 'Chưa áp dụng (hoặc đã rollback)');
    -- after a rollback: nothing of 2A left, Phase 0 shape back
    select array_agg(x) into diffs from (
      select 'còn hàm ' || p.proname as x from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = any(phase2_fns)
      union all select 'thiếu cột reminders.done' where not exists (select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'reminders' and column_name = 'done')
      union all select 'thiếu chính sách reminders_delete (Phase 0)' where not exists (select 1 from pg_policies
        where schemaname = 'public' and tablename = 'reminders' and policyname = 'reminders_delete')
      union all select 'còn trigger ' || trigger_name from information_schema.triggers
        where trigger_name in ('booking_units_reminders_unit_removed', 'reminders_notify_assignee')) d;
    perform pg_temp.add('A2. Rollback sạch (không còn gì của 2A, reminders về dạng Phase 0)', diffs is null,
      coalesce(array_to_string(diffs, '; '), 'OK'), 'Chạy lại 20261218000003_reminders_down.sql, rồi chạy lại file này. Nếu vẫn FAIL: gửi Claude ảnh chụp.');
    return;
  end if;
  if present < total then
    perform pg_temp.add('A1. Migration 0003 áp dụng đầy đủ', false, format('Chỉ có %s/%s thành phần', present, total),
      'Không sửa tay. Gửi Claude ảnh chụp; thường cần chạy rollback rồi chạy lại toàn bộ migration 0003.');
    return;
  end if;
  insert into la_check (item, result, detail) values ('A1. Migration 0003', 'INFO', 'Đã áp dụng');

  -- function bodies
  for k, v in select * from jsonb_each_text(exp_fn) loop
    select md5(replace(p.prosrc, chr(13), '')) into got from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = k limit 1;
    if got is null then diffs := diffs || ('thiếu hàm ' || k);
    elsif got <> v then diffs := diffs || ('hàm ' || k || ' khác bản mới nhất'); end if;
  end loop;
  -- table shape
  select string_agg(column_name || ':' || data_type || ':' || is_nullable, ',' order by column_name) into got
    from information_schema.columns where table_schema = 'public' and table_name = 'reminders';
  if got is distinct from exp_cols then diffs := diffs || 'cột của reminders khác bản mới nhất'::text; end if;
  select array_agg(x) into got from (select unnest(exp_con) x except select conname from pg_constraint
    where conrelid in ('public.reminders'::regclass, 'public.notifications'::regclass)) d;
  if got is not null then diffs := diffs || ('thiếu ràng buộc ' || got); end if;
  select array_agg(x) into got from (select unnest(exp_pol) x except select tablename || '.' || policyname from pg_policies
    where schemaname = 'public' and tablename in ('reminders', 'notifications')) d;
  if got is not null then diffs := diffs || ('thiếu chính sách ' || got); end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reminders' and policyname = 'reminders_delete') then
    diffs := diffs || 'còn chính sách xoá reminders_delete'::text; end if;
  select array_agg(x) into got from (select unnest(exp_trg) x except
    select distinct event_object_table || '.' || trigger_name from information_schema.triggers where event_object_schema = 'public') d;
  if got is not null then diffs := diffs || ('thiếu trigger ' || got); end if;
  select array_agg(x) into got from (select unnest(exp_idx) x except
    select indexname from pg_indexes where schemaname = 'public' and tablename in ('reminders', 'notifications')) d;
  if got is not null then diffs := diffs || ('thiếu chỉ mục ' || got); end if;

  perform pg_temp.add('A2. Đúng phiên bản migration 0003 mới nhất (commit ccf7f0a): 9 hàm, cột, ràng buộc, chính sách, trigger, chỉ mục',
    cardinality(diffs) = 0, case when cardinality(diffs) = 0 then 'Khớp hoàn toàn' else array_to_string(diffs, '; ') end,
    'DEV đang chạy một bản 0003 khác. Không sửa tay: chạy rollback 20261218000003_reminders_down.sql, chạy lại bản 0003 mới nhất, rồi chạy lại file này.');
end $$;

-- ---------- B. Dữ liệu so với bản chụp trước migration ------------------------------------------------
do $$
declare
  t record; cnt bigint; m text; migrated boolean; lost bigint; changed bigint; dup bigint; x bigint;
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'la_backup_2a') then
    perform pg_temp.add('B0. Có bản chụp dữ liệu trước migration (la_backup_2a)', false, 'Không thấy bản chụp',
      'Nếu CHƯA chạy migration: chạy 2a_1_snapshot_before.sql trước. Nếu đã chạy migration mà chưa chụp: so sánh bằng file dump đã sao lưu, hoặc báo Claude.');
    return;
  end if;
  migrated := exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reminders' and column_name = 'kind');

  for t in select * from la_backup_2a.fingerprint where table_name <> 'reminders' order by table_name loop
    if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = t.table_name) then
      perform pg_temp.add('B. Bảng ' || t.table_name, false, 'Bảng không còn', 'Dừng lại, không sửa tay. Gửi Claude ảnh chụp; khôi phục từ file dump nếu cần.');
      continue;
    end if;
    execute format($q$select count(*), md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.%I x %s$q$,
      t.table_name, case when t.table_name = 'audit_logs' then 'where x.table_name <> ''reminders''' else '' end) into cnt, m;
    if t.table_name = 'audit_logs' then
      execute $q$select count(*) from la_backup_2a.audit_logs b where b.table_name <> 'reminders'
                 and not exists (select 1 from public.audit_logs a where a.id = b.id and a::text = b::text)$q$ into lost;
      perform pg_temp.add('B. Lịch sử (audit_logs): dòng cũ còn nguyên', lost = 0,
        format('%s dòng lúc chụp, %s dòng bây giờ, %s dòng cũ bị mất/sửa', t.row_count, cnt, lost),
        'Dừng lại. Gửi Claude ảnh chụp. Lịch sử cũ có thể khôi phục từ schema la_backup_2a.');
    else
      perform pg_temp.add('B. Bảng ' || t.table_name || ': không mất / sai / nhân đôi', cnt = t.row_count and m = t.md5,
        format('%s dòng lúc chụp, %s dòng bây giờ%s', t.row_count, cnt,
          case when cnt = t.row_count and m <> t.md5 then ' – cùng số dòng nhưng nội dung khác' else '' end),
        case when cnt = t.row_count then 'Có thể do ai đó sửa dữ liệu trên DEV sau khi chụp. Gửi Claude ảnh chụp để đối chiếu với la_backup_2a.'
             else 'Dừng lại, không sửa tay. Gửi Claude ảnh chụp; dữ liệu gốc còn trong la_backup_2a và file dump.' end,
        cnt = t.row_count);
    end if;
  end loop;

  execute 'select count(*) from la_backup_2a.reminders b where not exists (select 1 from public.reminders r where r.id = b.id)' into lost;
  execute 'select count(*) - count(distinct id) from public.reminders' into dup;
  perform pg_temp.add('B. Nhắc việc cũ còn đủ, không nhân đôi', lost = 0 and dup = 0, format('%s mất, %s trùng id', lost, dup),
    'Dừng lại. Gửi Claude ảnh chụp; nhắc việc gốc còn trong la_backup_2a.reminders.');
  if migrated then
    execute $q$select count(*) from la_backup_2a.reminders b join public.reminders r using (id)
      where r.status <> case when b.done then 'done' else 'open' end
         or r.title is distinct from b.title or r.booking_id is distinct from b.booking_id
         or r.notes is distinct from b.notes or r.assigned_to is distinct from b.assigned_to
         or r.due_at is distinct from b.due_at$q$ into changed;
    perform pg_temp.add('B. Nhắc việc cũ chuyển đúng (xong → Đã hoàn thành, chưa xong → Chưa hoàn thành; giữ nguyên Deadline)',
      changed = 0, format('%s dòng sai', changed), 'Gửi Claude ảnh chụp; so với la_backup_2a.reminders.');
    execute $q$select count(*) from la_backup_2a.reminders where due_at is null$q$ into x;
    execute $q$select count(*) from la_backup_2a.reminders b join public.reminders r using (id)
      where b.due_at is null and (r.due_at is not null or r.remind_at is not null
        or exists (select 1 from public.notifications n where n.reminder_id = r.id and n.kind in ('remind', 'overdue')))$q$ into lost;
    perform pg_temp.add('B. Nhắc việc cũ không có hạn → "Chưa thiết lập Deadline" (không gán ngày tạo, không quá hạn, không thông báo)',
      lost = 0, format('%s nhắc việc không có hạn, %s bị gán Deadline hoặc có thông báo', x, lost),
      'Kiểm tra A2: có thể DEV đang chạy bản 0003 cũ. Gửi Claude ảnh chụp.');
  else
    execute $q$select count(*) from la_backup_2a.reminders b join public.reminders r using (id) where r.done is distinct from b.done$q$ into changed;
    perform pg_temp.add('B. Sau rollback: cờ "đã xong" của nhắc việc cũ như ban đầu', changed = 0, format('%s dòng sai', changed),
      'Gửi Claude ảnh chụp; giá trị gốc còn trong la_backup_2a.reminders.');
  end if;
end $$;

-- ---------- C. Quyền truy cập: quyền THỰC TẾ (gồm quyền cấp trực tiếp, quyền kế thừa từ PUBLIC và từ vai trò cha) ----
do $$
declare
  migrated boolean := exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reminders' and column_name = 'kind');
  got text; got2 text; x int;  -- (x is also used below only as a flag)
  -- callable by anyone but harmless: answer only about the caller (false for anonymous) or format text
  safe_fns text[] := array['is_member', 'has_role', 'can_edit', 'is_admin', 'reminder_kind_label', 'vn_time'];
begin
  -- C1. RLS switched on for every table
  select string_agg(c.relname, ', ' order by c.relname) into got from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity;
  perform pg_temp.add('C1. RLS bật trên mọi bảng public', got is null, coalesce('Chưa bật: ' || got, 'Tất cả đều bật'),
    'Báo Claude trước khi bật tay (alter table … enable row level security) để không chặn nhầm app.');

  -- C2. Anonymous visitors / PUBLIC: no table or view privilege at all
  select string_agg(format('%s (%s)', c.relname, case when has_table_privilege('public', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      then 'qua PUBLIC' else 'cấp cho anon' end), ', ' order by c.relname) into got
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER');
  perform pg_temp.add('C2. Khách chưa đăng nhập (anon, tính cả PUBLIC) không có quyền trên bảng nào', got is null,
    coalesce('Có quyền: ' || got, 'Không có quyền nào'),
    'Chạy: revoke all on <bảng> from anon, public;  rồi chạy lại file này. Báo Claude nếu không chắc.');

  -- C3. Sequences (ids): low risk, reported separately
  select string_agg(c.relname, ', ') into got from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'S'
      and case when c.relkind = 'S' then has_sequence_privilege('anon', c.oid, 'USAGE,SELECT,UPDATE') else false end;
  perform pg_temp.add('C3. anon không dùng được sequence (bộ đếm id)', got is null, coalesce('Dùng được: ' || got, 'Không'),
    'Rủi ro thấp: API không mở sequence, chỉ có thể làm nhảy số id. Có thể chạy: revoke all on sequence <tên> from anon, public; (không ảnh hưởng app).', true);

  -- C4. Functions anonymous visitors can run (direct grant OR inherited from PUBLIC). Trigger functions cannot be
  --     called directly; extension functions (pgcrypto…) are not ours.
  select string_agg(distinct p.proname, ', ') into got from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype <> 'trigger'::regtype and p.prokind = 'f'
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
      and has_function_privilege('anon', p.oid, 'EXECUTE') and p.proname <> all(safe_fns);
  select string_agg(distinct p.proname, ', ') into got2 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any(safe_fns) and has_function_privilege('anon', p.oid, 'EXECUTE');
  perform pg_temp.add('C4. anon (tính cả PUBLIC) không gọi được hàm nghiệp vụ nào', got is null,
    coalesce('Gọi được: ' || got, 'Không') || coalesce(' · Gọi được nhưng vô hại (chỉ trả lời về chính người gọi, với khách luôn là false): ' || got2, ''),
    'Chạy: revoke execute on function <hàm> from public, anon;  rồi chạy lại file này.');

  -- C5. The functions that must never be callable from the API, by anyone
  select string_agg(p.proname || case when has_function_privilege('public', p.oid, 'EXECUTE') then ' (qua PUBLIC)' else '' end, ', ') into got
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('bootstrap_organization', 'reminders_notify_assignee', 'reminders_unit_removed')
      and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'));
  perform pg_temp.add('C5. Hàm nội bộ (bootstrap_organization, hàm tạo thông báo, hàm ghi xe bị xoá) không ai gọi được qua API', got is null,
    coalesce('Gọi được: ' || got, 'Không'), 'Chạy: revoke execute on function <hàm> from public, anon, authenticated;');

  if not migrated then return; end if;

  -- C6. 2A RPCs: logged-in users only
  select string_agg(p.proname || ': ' || case when has_function_privilege('anon', p.oid, 'EXECUTE') then 'anon gọi được' else 'user đăng nhập không gọi được' end, ', ')
    into got from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('check_my_reminders', 'snooze_reminder', 'set_reminder_status', 'save_booking')
      and (has_function_privilege('anon', p.oid, 'EXECUTE') or not has_function_privilege('authenticated', p.oid, 'EXECUTE'));
  perform pg_temp.add('C6. Hàm của app (kiểm tra nhắc việc, hoãn, đổi trạng thái, lưu booking): chỉ user đã đăng nhập gọi được', got is null,
    coalesce(got, 'Đúng'), 'Gửi Claude ảnh chụp.');

  -- C7. Nobody deletes reminders (privilege, incl. PUBLIC), and no delete policy
  select string_agg(r, ', ') into got from unnest(array['anon', 'authenticated', 'public']) r
    where has_table_privilege(r, 'public.reminders', 'DELETE');
  perform pg_temp.add('C7. Không ai xoá được nhắc việc (quyền DELETE, kể cả kế thừa từ PUBLIC)', got is null, coalesce('Có quyền xoá: ' || got, 'Không ai'),
    'Chạy: revoke delete on public.reminders from anon, authenticated, public;  rồi chạy lại file này.');

  -- C10. TRUNCATE (empties a whole table, ignores RLS). Supabase grants it to "authenticated" on every new table by
  --      default; the app API (PostgREST / supabase-js) has no way to send TRUNCATE, so it is reported as a warning.
  select string_agg(distinct c.relname, ', ') into got from pg_class c join pg_namespace n on n.oid = c.relnamespace,
    unnest(array['anon', 'authenticated', 'public']) r
    where n.nspname = 'public' and c.relkind in ('r', 'p') and has_table_privilege(r, c.oid, 'TRUNCATE');
  perform pg_temp.add('C10. Quyền TRUNCATE (xoá sạch bảng) của anon / authenticated / PUBLIC', got is null,
    coalesce('authenticated có TRUNCATE trên: ' || got, 'Không ai'),
    'Mặc định của Supabase; API của app không gửi được lệnh TRUNCATE nên không khai thác được từ trình duyệt. Muốn chặn hẳn (đề xuất, cần bạn duyệt vì đổi quyền của bảng Phase 1): revoke truncate on all tables in schema public from anon, authenticated;',
    true);

  -- C8. Notifications: read own rows, mark read_at only; never insert / delete / change other columns
  select string_agg(d.item, ', ') into got from (
    select r || ' ' || p as item from unnest(array['anon', 'authenticated', 'public']) r, unnest(array['INSERT', 'DELETE', 'TRUNCATE']) p
      where has_table_privilege(r, 'public.notifications', p)
    union all
    select r || ' UPDATE(' || a.attname || ')' from unnest(array['anon', 'authenticated', 'public']) r,
      pg_attribute a where a.attrelid = 'public.notifications'::regclass and a.attnum > 0 and not a.attisdropped
      and a.attname <> 'read_at' and has_column_privilege(r, 'public.notifications', a.attname, 'UPDATE')
    union all
    select r || ' SELECT/UPDATE' from unnest(array['anon', 'public']) r
      where has_table_privilege(r, 'public.notifications', 'SELECT') or has_column_privilege(r, 'public.notifications', 'read_at', 'UPDATE')
  ) d;
  x := (has_table_privilege('authenticated', 'public.notifications', 'SELECT')
        and has_column_privilege('authenticated', 'public.notifications', 'read_at', 'UPDATE'))::int;
  perform pg_temp.add('C8. Thông báo: user chỉ đọc và đánh dấu đã đọc; không tạo / xoá / sửa cột khác', got is null and x = 1,
    coalesce('Thừa quyền: ' || got, case when x = 1 then 'Đúng' else 'Thiếu quyền đọc / đánh dấu đã đọc' end),
    'Gửi Claude ảnh chụp; thường là migration chưa chạy hết hoặc có ai đổi quyền tay.');

  -- C9. Snapshot schema is not reachable from the API
  if exists (select 1 from information_schema.schemata where schema_name = 'la_backup_2a') then
    select string_agg(r, ', ') into got from unnest(array['anon', 'authenticated', 'public']) r
      where has_schema_privilege(r, 'la_backup_2a', 'USAGE');
    perform pg_temp.add('C9. Bản chụp la_backup_2a không truy cập được qua API', got is null, coalesce('Truy cập được: ' || got, 'Không'),
      'Chạy: revoke all on schema la_backup_2a from anon, authenticated, public;');
  end if;
end $$;

-- ---------- D. RLS thực tế: user tổ chức A với dữ liệu tổ chức B ------------------------------------------
-- Tạo dữ liệu thử, đăng nhập giả lập từng user, thử đọc / sửa / xoá / thêm / gọi hàm, rồi HUỶ TOÀN BỘ.
do $$
declare
  res text[] := '{}';              -- 'item|PASS/FAIL|detail' (plain variables survive the rollback below)
  migrated boolean := exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reminders' and column_name = 'kind');
  sfx text := substr(md5(random()::text), 1, 8);
  ua uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  org_a uuid; org_b uuid; bk_a uuid; bk_b uuid; unit_b uuid; r_a uuid; r_b uuid;
  t text; n bigint; leaks text[] := '{}'; wr text[] := '{}'; ok_cnt int; tot int;

begin
  begin
    -- fixtures (as the SQL editor user)
    insert into auth.users (id, email) values
      (ua, 'la-rls-a-' || sfx || '@example.invalid'),
      (uv, 'la-rls-v-' || sfx || '@example.invalid'),
      (ub, 'la-rls-b-' || sfx || '@example.invalid');
    insert into public.profiles (id, email) values (ua, 'la-rls-a-' || sfx || '@example.invalid'),
      (uv, 'la-rls-v-' || sfx || '@example.invalid'), (ub, 'la-rls-b-' || sfx || '@example.invalid') on conflict (id) do nothing;
    org_a := public.bootstrap_organization('[TEST] RLS A ' || sfx, 'la-rls-a-' || sfx || '@example.invalid');
    org_b := public.bootstrap_organization('[TEST] RLS B ' || sfx, 'la-rls-b-' || sfx || '@example.invalid');
    insert into public.organization_members (org_id, user_id, role) values (org_a, uv, 'viewer');

    perform set_config('request.jwt.claim.sub', ub::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
    bk_b := (public.save_booking(org_b, '{"transport_type":"Export","customer_name":"[TEST] RLS B"}',
      '[{"container_no":"RLSB0000001"}]', '[{"kind":"customer","name":"[TEST] RLS B"}]'))->>'id';
    select id into unit_b from public.booking_units where booking_id = bk_b;
    if migrated then
      execute 'insert into public.reminders (org_id, kind, title, due_at, booking_id) values ($1, ''cutoff'', ''[TEST] RLS B'', now() - interval ''1 hour'', $2) returning id'
        into r_b using org_b, bk_b;
      perform public.check_my_reminders(org_b);     -- an overdue notification for user B
    else
      insert into public.reminders (org_id, title, due_at, booking_id) values (org_b, '[TEST] RLS B', now(), bk_b) returning id into r_b;
    end if;

    perform set_config('request.jwt.claim.sub', ua::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
    bk_a := (public.save_booking(org_a, '{"transport_type":"Import","customer_name":"[TEST] RLS A"}', '[{"container_no":"RLSA0000001"}]'))->>'id';
    insert into public.reminders (org_id, title, due_at, booking_id) values (org_a, '[TEST] RLS A', now() + interval '1 day', bk_a) returning id into r_a;

    -- ===== from here on: logged in as user A (owner of A), through the same role the app uses
    perform set_config('role', 'authenticated', true);

    -- control: A sees its own data (otherwise the test would prove nothing)
    select count(*) into n from public.bookings where id = bk_a;
    res := res || format('D0. Đối chứng: user A thấy dữ liệu của chính tổ chức A|%s|%s', case when n = 1 then 'PASS' else 'FAIL' end,
      case when n = 1 then 'Thấy booking của A' else 'Không thấy dữ liệu của chính mình: kiểm tra không hợp lệ' end);

    -- D1. read: every table with org_id, plus organizations and profiles. Counts rows of ANY other organization,
    --     so real DEV data is covered too.
    for t in select c.table_name from information_schema.columns c join pg_tables p on p.schemaname = 'public' and p.tablename = c.table_name
             where c.table_schema = 'public' and c.column_name = 'org_id' order by 1 loop
      begin
        execute format('select count(*) from public.%I where org_id is distinct from $1', t) into n using org_a;
      exception when insufficient_privilege then n := 0;   -- no access at all is fine too
      end;
      if n > 0 then leaks := leaks || format('%s: %s dòng', t, n); end if;
    end loop;
    select count(*) into n from public.organizations where id <> org_a;
    if n > 0 then leaks := leaks || format('organizations: %s dòng', n); end if;
    select count(*) into n from public.profiles where id = ub;
    if n > 0 then leaks := leaks || 'profiles: thấy user của tổ chức B'::text; end if;
    res := res || format('D1. Đọc: user A không thấy bất kỳ dòng nào của tổ chức khác (mọi bảng, kể cả dữ liệu thật trên DEV)|%s|%s',
      case when cardinality(leaks) = 0 then 'PASS' else 'FAIL' end, coalesce(nullif(array_to_string(leaks, '; '), ''), 'Không thấy dòng nào'));

    -- D2. change / delete B's rows: must touch 0 rows (or be refused)
    tot := 0; ok_cnt := 0;
    foreach t in array array[
      format('update public.bookings set special_instructions = special_instructions where id = %L', bk_b),
      format('update public.booking_units set container_no = container_no where id = %L', unit_b),
      format('update public.customers set name = name where org_id = %L', org_b),
      format('update public.organizations set name = name where id = %L', org_b),
      format('update public.organization_members set role = role where org_id = %L', org_b),
      format('update public.reminders set title = title where id = %L', r_b),
      format('update public.notifications set read_at = now() where org_id = %L', org_b),
      format('update public.profiles set full_name = full_name where id = %L', ub),
      format('delete from public.booking_units where id = %L', unit_b),
      format('delete from public.bookings where id = %L', bk_b),
      format('delete from public.customers where org_id = %L', org_b),
      format('delete from public.organization_members where org_id = %L', org_b),
      format('delete from public.reminders where id = %L', r_b),
      format('delete from public.notifications where org_id = %L', org_b),
      format('delete from public.audit_logs where org_id = %L', org_b)] loop
      continue when t like '%notifications%' and not migrated;
      tot := tot + 1;
      begin
        execute t; get diagnostics n = row_count;
        if n = 0 then ok_cnt := ok_cnt + 1; else wr := wr || (n || ' dòng: ' || t); end if;
      exception when insufficient_privilege then ok_cnt := ok_cnt + 1;
      end;
    end loop;
    res := res || format('D2. Sửa / xoá: user A không sửa, không xoá được dữ liệu tổ chức B|%s|%s',
      case when ok_cnt = tot then 'PASS' else 'FAIL' end,
      case when ok_cnt = tot then format('%s/%s thao tác đều không chạm dòng nào hoặc bị từ chối', ok_cnt, tot) else array_to_string(wr, '; ') end);

    -- D3. add rows into B, or link A's data to B's
    tot := 0; ok_cnt := 0; wr := '{}';
    foreach t in array array[
      format('insert into public.bookings (org_id, booking_code, transport_type, customer_name) values (%L, ''RLS-X'', ''Export'', ''x'')', org_b),
      format('insert into public.customers (org_id, name) values (%L, ''[TEST] RLS chen'')', org_b),
      format('insert into public.organization_members (org_id, user_id, role) values (%L, %L, ''owner'')', org_b, ua),
      format('insert into public.reminders (org_id, title, due_at) values (%L, ''[TEST] RLS chen'', now() + interval ''1 day'')', org_b),
      -- linking to another organization's booking is blocked from 2A on (the Phase 0 table had no such check)
      case when migrated then format('insert into public.reminders (org_id, title, due_at, booking_id) values (%L, ''[TEST] RLS lien ket'', now() + interval ''1 day'', %L)', org_a, bk_b) end,
      format('insert into public.notifications (org_id, user_id, reminder_id, kind, trigger_at, title) values (%L, %L, %L, ''remind'', now(), ''x'')', org_b, ub, r_b),
      format('insert into public.booking_units (org_id, booking_id, seq) values (%L, %L, 9)', org_a, bk_b)] loop
      continue when t is null or (t like '%notifications%' and not migrated);
      tot := tot + 1;
      begin
        execute t; wr := wr || ('LỌT: ' || t);
      exception when insufficient_privilege or check_violation or foreign_key_violation or not_null_violation
                     or raise_exception or unique_violation then ok_cnt := ok_cnt + 1;
      end;
    end loop;
    res := res || format('D3. Thêm: user A không thêm được dữ liệu vào tổ chức B, không gắn dữ liệu A vào booking/xe của B|%s|%s',
      case when ok_cnt = tot then 'PASS' else 'FAIL' end,
      case when ok_cnt = tot then format('%s/%s thao tác đều bị từ chối', ok_cnt, tot) else array_to_string(wr, '; ') end);

    -- D4. functions of the app, aimed at B
    tot := 0; ok_cnt := 0; wr := '{}';
    foreach t in array array[
      format('select public.save_booking(%L, ''{"transport_type":"Export","customer_name":"x"}'')', org_b),
      case when migrated then format('select public.check_my_reminders(%L)', org_b) end,
      case when migrated then format('select public.snooze_reminder(%L, 1, now() + interval ''1 hour'')', r_b) end,
      case when migrated then format('select public.set_reminder_status(%L, 1, ''done'')', r_b) end,
      case when migrated then format('select public.set_reminder_status(%L, 2, ''cancelled'')', r_b) end] loop
      continue when t is null;
      tot := tot + 1;
      begin
        execute t; wr := wr || ('LỌT: ' || t);
      exception when others then
        if sqlstate in ('42501', 'PT409') then ok_cnt := ok_cnt + 1; else wr := wr || (sqlstate || ' ' || t); end if;
      end;
    end loop;
    res := res || format('D4. Hàm của app: user A không lưu booking, không kiểm tra / hoãn / hoàn thành / huỷ nhắc việc của tổ chức B|%s|%s',
      case when ok_cnt = tot then 'PASS' else 'FAIL' end,
      case when ok_cnt = tot then format('%s/%s lệnh đều bị từ chối', ok_cnt, tot) else array_to_string(wr, '; ') end);

    -- D5. viewer of A: reads A, changes nothing
    perform set_config('request.jwt.claim.sub', uv::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true);
    select count(*) into ok_cnt from public.bookings where id = bk_a;
    tot := 0; wr := '{}';
    foreach t in array array[
      format('update public.bookings set special_instructions = special_instructions where id = %L', bk_a),
      format('update public.reminders set title = title where id = %L', r_a),
      format('delete from public.bookings where id = %L', bk_a)] loop
      tot := tot + 1;
      begin
        execute t; get diagnostics n = row_count;
        if n > 0 then wr := wr || (n || ' dòng: ' || t); end if;
      exception when insufficient_privilege then null;
      end;
    end loop;
    res := res || format('D5. Người chỉ xem của A: đọc được, không sửa / xoá được|%s|%s',
      case when ok_cnt = 1 and cardinality(wr) = 0 then 'PASS' else 'FAIL' end,
      case when ok_cnt <> 1 then 'Không đọc được dữ liệu của tổ chức mình' when cardinality(wr) = 0 then 'Đúng' else array_to_string(wr, '; ') end);

    -- D6. not logged in at all
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    tot := 0; ok_cnt := 0; wr := '{}';
    foreach t in array array['select count(*) from public.bookings', 'select count(*) from public.customers',
      'select count(*) from public.reminders', 'select count(*) from public.profiles',
      case when migrated then 'select count(*) from public.notifications' end,
      case when migrated then format('select public.check_my_reminders(%L)', org_a) end,
      format('select public.save_booking(%L, ''{}'')', org_a)] loop
      continue when t is null;
      tot := tot + 1;
      begin execute t; wr := wr || ('LỌT: ' || t);
      exception when insufficient_privilege then ok_cnt := ok_cnt + 1;
      end;
    end loop;
    res := res || format('D6. Chưa đăng nhập (anon): không đọc bảng nào, không gọi được hàm nào|%s|%s',
      case when ok_cnt = tot then 'PASS' else 'FAIL' end,
      case when ok_cnt = tot then format('%s/%s đều bị từ chối', ok_cnt, tot) else array_to_string(wr, '; ') end);

    raise exception 'LA_RLS_TEST_ROLLBACK';   -- undo every fixture and probe
  exception when others then
    if sqlerrm <> 'LA_RLS_TEST_ROLLBACK' then
      res := res || format('D. Kiểm tra RLS thực tế chạy được đến cuối|FAIL|Dừng ở lỗi %s: %s', sqlstate, sqlerrm);
    end if;
  end;
  -- back to the SQL editor user here (the rollback restored role and settings)
  insert into la_check (item, result, detail, fix)
  select split_part(x, '|', 1), split_part(x, '|', 2), split_part(x, '|', 3),
         case when split_part(x, '|', 2) <> 'FAIL' then null
              when x like 'D. Kiểm tra RLS thực tế chạy được%' then
           'Không phải lỗi bảo mật mà là không tạo được dữ liệu thử (ví dụ không ghi được auth.users). Dữ liệu đã tự huỷ. Gửi Claude ảnh chụp dòng này.'
              else
           'Lỗi bảo mật: dừng nghiệm thu, chưa đưa dữ liệu thật vào. Gửi Claude ảnh chụp dòng này. Dữ liệu thử đã tự huỷ, không cần dọn.' end
  from unnest(res) x;
end $$;

-- ---------- E. Chống trùng thông báo ----------------------------------------------------------------
do $$
declare dup bigint;
begin
  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'notifications') then return; end if;
  execute $q$select count(*) from (select 1 from public.notifications group by reminder_id, user_id, kind, trigger_at having count(*) > 1) d$q$ into dup;
  perform pg_temp.add('E1. Không có thông báo trùng', dup = 0, format('%s nhóm trùng', dup), 'Gửi Claude ảnh chụp.');
  perform pg_temp.add('E2. Ràng buộc chống trùng notifications_once còn hiệu lực',
    exists (select 1 from pg_constraint where conname = 'notifications_once' and contype = 'u'), 'unique (reminder_id, user_id, kind, trigger_at)',
    'Gửi Claude ảnh chụp; không tự thêm lại bằng tay.');
end $$;

select n as "#", item as "Hạng mục", result as "Kết quả", detail as "Chi tiết", coalesce(fix, '') as "Nếu không PASS: cách xử lý"
from la_check order by case result when 'FAIL' then 0 when 'CẢNH BÁO' then 1 else 2 end, n;
