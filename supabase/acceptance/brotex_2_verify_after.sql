-- =====================================================================================================
-- BROTEX – BƯỚC KIỂM TRA (chạy TRÊN DEV sau migration 0005; chạy lại sau rollback nếu có rollback)
-- Kết quả: bảng PASS / FAIL / CẢNH BÁO kèm "Cách xử lý". Chạy lại bao nhiêu lần cũng được.
--
-- An toàn:
--  * Không sửa, không xoá dữ liệu nào. Chỉ tạo bảng tạm "la_check" và hàm tạm pg_temp.* (tự mất khi đóng phiên).
--  * Phần D tạo 3 user thử + 2 tổ chức thử "[TEST] BRX …" + booking/container/lần điều xe thử,
--    rồi HUỶ TOÀN BỘ ngay trong cùng lệnh: không để lại user, tổ chức, booking hay lịch sử nào.
--  * KHÔNG chạy trên Production hoặc project HUESA SMART FARM.
--
-- Các phần: A. đúng phiên bản migration 0005 (hoặc đã gỡ sạch sau rollback) · B. dữ liệu so với bản chụp
--           C. quyền truy cập · D. thử nghiệp vụ + RLS thực tế giữa 2 tổ chức
-- =====================================================================================================
create temp table if not exists la_check (n serial, item text, result text, detail text, fix text) on commit preserve rows;
truncate la_check;
create or replace function pg_temp.add(p_item text, p_ok boolean, p_detail text, p_fix text default null, p_warn boolean default false)
returns void language sql as $$
  insert into la_check (item, result, detail, fix)
  values (p_item, case when p_ok then 'PASS' when p_warn then 'CẢNH BÁO' else 'FAIL' end, p_detail,
          case when p_ok then null else p_fix end)
$$;
-- runs a statement, returns 'OK' or the SQLSTATE it failed with (the failure is undone)
create or replace function pg_temp.try(q text) returns text language plpgsql as $$
begin execute q; return 'OK'; exception when others then return sqlstate; end $$;
grant execute on function pg_temp.try(text) to authenticated, anon;

-- ---------- A. Phiên bản migration 0005 ----------------------------------------------------------------
do $$
declare
  -- md5 of each function body exactly as written in 20261218000005_brotex.sql (commit 83d8edd).
  -- Carriage returns are ignored (copying through Windows Notepad turns line ends into CRLF).
  exp_fn jsonb := '{"add_trip":"33e9487cd3640de50aadf126993593e8", "anchor_days":"a3587a4f80bf9554f426344b61787bca",
    "booking_units_brotex_check":"f3b8ea91b87f7e1a052c8c50dfe30628", "booking_units_keep_trips":"f232de1022e8e65bf8b05d7779750b22",
    "cancel_trip":"754833b5b39b21ecb523a10553f2b546", "is_brotex_booking":"6b464801ee03914f4312357113b3bccf",
    "replace_trip":"edc99c94aad5367407522297eb43b37a", "set_unit_stage":"b5ddf34e52c754f98559f1345117c85f",
    "unit_trips_before_insert":"2d5ca18ee39fed564b8b15d93b7403e7", "unit_trips_guard":"1a29a6d9e0f012ce53bcac6a8d39cf39",
    "unit_trips_no_delete":"a3ef24875752b172c77c1a8641d0b2f3", "unit_trips_sync_unit":"f0ae9fa6b6a03cad04854e14991f7b8c"}';
  exp_cols text := 'booking_id:uuid:NO,created_at:timestamp with time zone:NO,created_by:uuid:YES,driver_name:text:YES,'
    'driver_phone:text:YES,id:uuid:NO,notes:text:YES,org_id:uuid:NO,purpose:text:NO,replaced_by:uuid:YES,state:text:NO,'
    'supplier_id:uuid:YES,supplier_name:text:YES,trip_at:timestamp with time zone:NO,trip_no:integer:NO,truck_plate:text:YES,'
    'unit_id:uuid:NO,updated_at:timestamp with time zone:NO,updated_by:uuid:YES,version:integer:NO';
  exp_trg text[] := array['booking_units.booking_units_brotex_check', 'booking_units.booking_units_keep_trips',
    'unit_trips.unit_trips_audit', 'unit_trips.unit_trips_before_insert', 'unit_trips.unit_trips_guard',
    'unit_trips.unit_trips_no_delete', 'unit_trips.unit_trips_sync_unit', 'unit_trips.unit_trips_touch'];
  exp_con text[] := array['booking_units_cont_stage_check', 'booking_units_delivered_after_packed', 'booking_units_stage_delivered',
    'booking_units_stage_packed', 'booking_units_stage_times_need_stage', 'unit_trips_one_active', 'unit_trips_purpose_check',
    'unit_trips_replaced_needs_link', 'unit_trips_state_check', 'unit_trips_trip_no_unique'];
  migrated boolean := exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'unit_trips');
  bad text; leftover text;
begin
  if not migrated then
    select string_agg(x, ', ') into leftover from (
      select 'bảng/view ' || table_name x from information_schema.tables
       where table_schema = 'public' and table_name in ('unit_trips', 'brotex_containers_v')
      union all select 'cột ' || table_name || '.' || column_name from information_schema.columns
       where table_schema = 'public' and ((table_name = 'customers' and column_name = 'flow')
          or (table_name = 'booking_units' and column_name in ('cont_stage', 'packed_at', 'delivered_at')))
      union all select 'hàm ' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in (select jsonb_object_keys(exp_fn))
      union all select 'trigger ' || tgname from pg_trigger where not tgisinternal and tgname in ('booking_units_brotex_check', 'booking_units_keep_trips')) z;
    perform pg_temp.add('A0. Chưa có / đã gỡ sạch migration 0005 (chế độ "Sau rollback")', leftover is null,
      coalesce('Còn sót: ' || leftover, 'Không còn đối tượng nào của 0005. Nếu bạn CHƯA chạy migration thì đây là bình thường.'),
      'Rollback chưa chạy hết. Chạy lại toàn bộ 20261218000005_brotex_down.sql rồi chạy lại file này; nếu vẫn sót, gửi Claude ảnh chụp.');
    return;
  end if;

  select string_agg(k, ', ') into bad from jsonb_object_keys(exp_fn) k
  where (select md5(replace(p.prosrc, E'\r', '')) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = k) is distinct from exp_fn ->> k;
  perform pg_temp.add('A1. 12 hàm của 0005 đúng phiên bản đã kiểm thử', bad is null, coalesce('Khác hoặc thiếu: ' || bad, '12/12 khớp'),
    'Có thể đã dán thiếu file hoặc file cũ. Gửi Claude ảnh chụp; KHÔNG chạy lại migration (sẽ báo lỗi đã tồn tại).');

  select string_agg(column_name || ':' || data_type || ':' || is_nullable, ',' order by column_name) into bad
  from information_schema.columns where table_schema = 'public' and table_name = 'unit_trips';
  perform pg_temp.add('A2. Bảng unit_trips (lần điều xe) đủ cột, đúng kiểu', bad = exp_cols, case when bad = exp_cols then '20 cột' else bad end,
    'Gửi Claude ảnh chụp.');

  select string_agg(table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, ''), ', '
                    order by table_name, column_name) into bad
  from information_schema.columns where table_schema = 'public'
    and ((table_name = 'customers' and column_name = 'flow') or (table_name = 'booking_units' and column_name in ('cont_stage', 'packed_at', 'delivered_at')));
  perform pg_temp.add('A3. Cột mới tuỳ chọn: customers.flow (mặc định standard), booking_units.cont_stage / packed_at / delivered_at',
    bad = 'booking_units.cont_stage:text:YES:, booking_units.delivered_at:timestamp with time zone:YES:, '
          'booking_units.packed_at:timestamp with time zone:YES:, customers.flow:text:NO:''standard''::text', bad, 'Gửi Claude ảnh chụp.');

  select string_agg(x, ', ') into bad from unnest(exp_trg) x
  where not exists (select 1 from pg_trigger t where not t.tgisinternal and t.tgenabled <> 'D'
                    and t.tgrelid::regclass::text in (split_part(x, '.', 1), 'public.' || split_part(x, '.', 1)) and t.tgname = split_part(x, '.', 2));
  perform pg_temp.add('A4. 8 trigger bảo vệ (đánh số, khoá lịch sử, cấm xoá, ghi lịch sử, đồng bộ tài xế) đang bật', bad is null,
    coalesce('Thiếu hoặc đang tắt: ' || bad, '8/8 đang bật'), 'Không tự bật/tắt tay. Gửi Claude ảnh chụp.');

  select string_agg(x, ', ') into bad from unnest(exp_con) x
  where not exists (select 1 from pg_constraint c where c.conname = x
                    and c.conrelid in ('public.unit_trips'::regclass, 'public.booking_units'::regclass));
  perform pg_temp.add('A5. Ràng buộc: trạng thái ↔ ngày đóng/giao, giao sau đóng, một lần điều xe đang chạy mỗi mục đích, số lần không trùng',
    bad is null, coalesce('Thiếu: ' || bad, '10/10'), 'Gửi Claude ảnh chụp.');

  perform pg_temp.add('A6. unit_trips: RLS bật, đúng 3 policy (đọc / thêm / sửa), không có policy xoá',
    (select relrowsecurity from pg_class where oid = 'public.unit_trips'::regclass)
      and (select string_agg(polname || ':' || polcmd::text, ',' order by polname) from pg_policy where polrelid = 'public.unit_trips'::regclass)
          = 'unit_trips_insert:a,unit_trips_read:r,unit_trips_update:w',
    (select string_agg(polname || ':' || polcmd::text, ',' order by polname) from pg_policy where polrelid = 'public.unit_trips'::regclass),
    'Lỗi bảo mật: dừng nghiệm thu. Gửi Claude ảnh chụp.');

  perform pg_temp.add('A7. View brotex_containers_v chạy theo quyền người xem (security_invoker)',
    coalesce((select 'security_invoker=true' = any(reloptions) from pg_class where oid = 'public.brotex_containers_v'::regclass), false),
    coalesce((select array_to_string(reloptions, ',') from pg_class where oid = 'public.brotex_containers_v'::regclass), 'không có tuỳ chọn'),
    'Lỗi bảo mật: view có thể lộ dữ liệu tổ chức khác. Dừng nghiệm thu, gửi Claude ảnh chụp.');
end $$;

-- ---------- B. Dữ liệu so với bản chụp trước migration (brotex_1) ------------------------------------------
-- Mọi dòng có trong bản chụp phải còn nguyên (bỏ qua 4 cột mới). Dòng mới thêm sau migration (dữ liệu [TEST]) được phép.
do $$
declare
  t record; cur bigint; lost bigint; changed bigint; changed_later bigint; has_id boolean; has_upd boolean;
  new_cols text := 'array[''flow'',''cont_stage'',''packed_at'',''delivered_at'']';
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'la_backup_brotex') then
    perform pg_temp.add('B0. Có bản chụp dữ liệu trước migration (la_backup_brotex)', false, 'Không thấy bản chụp',
      'Nếu CHƯA chạy migration: chạy brotex_1_snapshot_before.sql trước. Nếu đã chạy migration mà chưa chụp: so sánh bằng file dump đã sao lưu, hoặc báo Claude.');
    return;
  end if;
  for t in select * from la_backup_brotex.fingerprint order by table_name loop
    if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = t.table_name) then
      perform pg_temp.add('B. Bảng ' || t.table_name, false, 'Bảng không còn', 'Dừng lại, không sửa tay. Gửi Claude ảnh chụp; khôi phục từ file dump nếu cần.');
      continue;
    end if;
    if t.table_name = 'booking_counters' then   -- booking-number counters only go up when new bookings are made
      execute $q$select count(*) from la_backup_brotex.booking_counters b
        where not exists (select 1 from public.booking_counters x where x.org_id = b.org_id and x.period = b.period and x.last_no >= b.last_no)$q$
        into lost;
      perform pg_temp.add('B. Bảng booking_counters', lost = 0, format('%s bộ đếm số booking bị giảm hoặc mất', lost),
        'Có thể tạo trùng số booking. Dừng lại, gửi Claude ảnh chụp.');
      continue;
    end if;
    has_id := exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t.table_name and column_name = 'id');
    has_upd := exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t.table_name and column_name = 'updated_at');
    execute format('select count(*) from public.%I', t.table_name) into cur;
    -- rows of the snapshot that are not found unchanged (ignoring the 4 new columns)
    execute format($q$select count(*) from la_backup_brotex.%1$I b
      where not exists (select 1 from public.%1$I x where (to_jsonb(x) - %2$s) = (to_jsonb(b) - %2$s))$q$, t.table_name, new_cols) into changed;
    lost := changed; changed_later := 0;
    if has_id and changed > 0 then
      execute format('select count(*) from la_backup_brotex.%1$I b where not exists (select 1 from public.%1$I x where x.id = b.id)', t.table_name) into lost;
      if has_upd then
        execute format($q$select count(*) from la_backup_brotex.%1$I b join public.%1$I x on x.id = b.id
          where (to_jsonb(x) - %2$s) <> (to_jsonb(b) - %2$s) and x.updated_at > %3$L$q$, t.table_name, new_cols, t.taken_at) into changed_later;
      end if;
    end if;
    if changed = 0 then
      perform pg_temp.add('B. Bảng ' || t.table_name, true,
        format('%s dòng cũ còn nguyên%s', t.row_count, case when cur > t.row_count then format(', thêm %s dòng mới', cur - t.row_count) else '' end));
    elsif lost = 0 and changed_later = changed then
      perform pg_temp.add('B. Bảng ' || t.table_name, false,
        format('%s dòng cũ đã được sửa SAU lúc chụp (thường do bạn thử app trên dòng đó), %s dòng mất', changed, lost),
        'Nếu bạn vừa sửa các dòng này trong app thì bình thường. Nếu bạn chưa mở app: gửi Claude ảnh chụp.', true);
    else
      perform pg_temp.add('B. Bảng ' || t.table_name, false, format('%s dòng cũ bị đổi hoặc mất (%s mất hẳn)', changed, lost),
        'Dừng lại, không sửa tay. Gửi Claude ảnh chụp; dữ liệu gốc còn trong la_backup_brotex và file dump.');
    end if;
  end loop;

  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'customers' and column_name = 'flow') then
    execute $q$select count(*) from public.customers c join la_backup_brotex.customers b on b.id = c.id where c.flow <> 'standard'$q$ into cur;
    perform pg_temp.add('B1. Khách hàng cũ giữ luồng thường (chỉ khách bạn đánh dấu mới là Brotex)', true,
      format('%s khách cũ đã được đánh dấu Brotex%s', cur, case when cur = 0 then ' (chưa đánh dấu ai)' else '' end));
    execute $q$select count(*) from public.booking_units u where u.cont_stage is not null and not public.is_brotex_booking(u.booking_id)$q$ into cur;
    perform pg_temp.add('B2. Không container nào ngoài Brotex có trạng thái Brotex', cur = 0, format('%s container sai', cur),
      'Gửi Claude ảnh chụp.');
  end if;
end $$;

-- ---------- C. Quyền truy cập thực tế (gồm quyền kế thừa từ PUBLIC) ---------------------------------------
do $$
declare
  migrated boolean := exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'unit_trips');
  app_fn text[] := array['public.is_brotex_booking(uuid)', 'public.anchor_days(timestamptz, timestamptz)',
    'public.set_unit_stage(uuid, integer, text, timestamptz, timestamptz)',
    'public.add_trip(uuid, text, timestamptz, text, text, text, text, text)',
    'public.replace_trip(uuid, integer, text, text, text, text, timestamptz, text)', 'public.cancel_trip(uuid, integer, text)'];
  trg_fn text[] := array['public.booking_units_brotex_check()', 'public.unit_trips_before_insert()', 'public.unit_trips_guard()',
    'public.unit_trips_no_delete()', 'public.unit_trips_sync_unit()', 'public.booking_units_keep_trips()'];
  bad text;
begin
  if not migrated then return; end if;
  select string_agg(r || ':' || o || ':' || p, ', ') into bad
  from unnest(array['public', 'anon']) r, unnest(array['public.unit_trips', 'public.brotex_containers_v']) o,
       unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
  where has_table_privilege(r, o, p);
  perform pg_temp.add('C1. Người chưa đăng nhập (anon / PUBLIC) không có quyền gì trên lần điều xe và view Brotex', bad is null,
    coalesce(bad, 'Không có quyền nào'), 'Lỗi bảo mật: dừng nghiệm thu, gửi Claude ảnh chụp.');

  select string_agg(o || ':' || p || case when has_table_privilege('authenticated', o, p) then ':có' else ':không' end, ', ') into bad
  from (values ('public.unit_trips', 'SELECT', true), ('public.unit_trips', 'INSERT', true), ('public.unit_trips', 'UPDATE', true),
               ('public.unit_trips', 'DELETE', false), ('public.unit_trips', 'TRUNCATE', false),
               ('public.brotex_containers_v', 'SELECT', true), ('public.brotex_containers_v', 'INSERT', false),
               ('public.brotex_containers_v', 'UPDATE', false), ('public.brotex_containers_v', 'DELETE', false)) v(o, p, want)
  where has_table_privilege('authenticated', o, p) <> want;
  perform pg_temp.add('C2. User đăng nhập: đọc/thêm/sửa lần điều xe, KHÔNG xoá; view chỉ đọc', bad is null,
    coalesce('Sai: ' || bad, 'Đúng'), 'Lỗi bảo mật: dừng nghiệm thu, gửi Claude ảnh chụp.');

  select string_agg(f || ':' || r, ', ') into bad from unnest(app_fn) f, unnest(array['public', 'anon']) r
  where has_function_privilege(r, f, 'EXECUTE');
  perform pg_temp.add('C3. anon / PUBLIC không gọi được 6 hàm Brotex', bad is null, coalesce(bad, 'Không gọi được'),
    'Lỗi bảo mật: dừng nghiệm thu, gửi Claude ảnh chụp.');

  select string_agg(f, ', ') into bad from unnest(app_fn) f where not has_function_privilege('authenticated', f, 'EXECUTE');
  perform pg_temp.add('C4. User đăng nhập gọi được 6 hàm Brotex (quyền thật vẫn do RLS + kiểm tra trong hàm)', bad is null,
    coalesce('Không gọi được: ' || bad, 'Gọi được'), 'App sẽ báo lỗi quyền. Gửi Claude ảnh chụp.');

  select string_agg(f || ':' || r, ', ') into bad from unnest(trg_fn) f, unnest(array['public', 'anon', 'authenticated']) r
  where has_function_privilege(r, f, 'EXECUTE');
  perform pg_temp.add('C5. Hàm trigger nội bộ không gọi trực tiếp được', bad is null, coalesce(bad, 'Đúng'),
    'Không nguy hiểm ngay nhưng lệch thiết kế. Gửi Claude ảnh chụp.', true);
end $$;

-- ---------- D. Thử nghiệp vụ + RLS thực tế (tạo dữ liệu thử rồi HUỶ TOÀN BỘ) --------------------------------
do $$
declare
  res text[] := '{}';              -- 'item|PASS/FAIL|detail' (plain variables survive the rollback below)
  migrated boolean := exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'unit_trips');
  sfx text := substr(md5(random()::text), 1, 8);
  ua uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  org_a uuid; org_b uuid; bk uuid; bk_norm uuid; u1 uuid; u2 uuid; u_norm uuid; t1 uuid; t2 uuid; t3 uuid;
  n bigint; v int; s text; ok boolean; r text;
  pk constant timestamptz := '2026-12-17 10:00+07'; dl constant timestamptz := '2026-12-20 08:00+07';
begin
  if not migrated then return; end if;
  begin
    -- fixtures (as the SQL editor user)
    insert into auth.users (id, email) values
      (ua, 'la-brx-a-' || sfx || '@example.invalid'), (uv, 'la-brx-v-' || sfx || '@example.invalid'),
      (ub, 'la-brx-b-' || sfx || '@example.invalid');
    insert into public.profiles (id, email) values (ua, 'la-brx-a-' || sfx || '@example.invalid'),
      (uv, 'la-brx-v-' || sfx || '@example.invalid'), (ub, 'la-brx-b-' || sfx || '@example.invalid') on conflict (id) do nothing;
    org_a := public.bootstrap_organization('[TEST] BRX A ' || sfx, 'la-brx-a-' || sfx || '@example.invalid');
    org_b := public.bootstrap_organization('[TEST] BRX B ' || sfx, 'la-brx-b-' || sfx || '@example.invalid');
    insert into public.organization_members (org_id, user_id, role) values (org_a, uv, 'viewer');

    perform set_config('request.jwt.claim.sub', ua::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
    bk := (public.save_booking(org_a, '{"transport_type":"Domestic","customer_name":"[TEST] BRX BROTEX"}',
      '[{"container_no":"TESTBRX0001"},{"container_no":"TESTBRX0002"}]', '[{"kind":"customer","name":"[TEST] BRX BROTEX"}]'))->>'id';
    bk_norm := (public.save_booking(org_a, '{"transport_type":"Domestic","customer_name":"[TEST] BRX Khách thường"}',
      '[{"container_no":"TESTNOR0001"}]', '[{"kind":"customer","name":"[TEST] BRX Khách thường"}]'))->>'id';
    update public.customers set flow = 'brotex_cotton' where org_id = org_a and name = '[TEST] BRX BROTEX';
    select id into u1 from public.booking_units where booking_id = bk and seq = 1;
    select id into u2 from public.booking_units where booking_id = bk and seq = 2;
    select id into u_norm from public.booking_units where booking_id = bk_norm;

    -- ===== from here on: user A (owner of A), through the role the app uses
    perform set_config('role', 'authenticated', true);
    select count(*) into n from public.brotex_containers_v where booking_id = bk;
    res := res || format('D0. Đối chứng: user A thấy 2 container Brotex của mình, khách thường không vào danh sách|%s|%s container',
      case when n = 2 and not exists (select 1 from public.brotex_containers_v where booking_id = bk_norm) then 'PASS' else 'FAIL' end, n);

    -- D1. stages + times + anchor days (17/12 10:00 → 20/12 08:00 giờ VN = 2 ngày neo)
    select version into v from public.booking_units where id = u1;
    perform public.set_unit_stage(u1, v, 'packed', pk);
    select version into v from public.booking_units where id = u1;
    perform public.set_unit_stage(u1, v, 'waiting_co');
    select version into v from public.booking_units where id = u1;
    perform public.set_unit_stage(u1, v, 'delivered', null, dl);
    select stage || ':' || anchor_days || ':' || anchor_provisional into s from public.brotex_containers_v where unit_id = u1;
    res := res || format('D1. Đổi trạng thái Đã đóng → Neo chờ CO → Đã giao; đóng 17/12, giao 20/12 → 2 ngày neo|%s|%s',
      case when s = 'delivered:2:false' then 'PASS' else 'FAIL' end, s);

    -- D2. anchor days counted in Vietnamese calendar days, provisional up to today
    ok := public.anchor_days('2026-12-17 23:30+07', '2026-12-18 00:30+07') = 0
      and public.anchor_days('2026-12-17 16:30+00', '2026-12-19 01:00+07') = 1      -- 16:30 UTC = 23:30 VN ngày 17
      and public.anchor_days('2026-12-17 10:00+07', '2026-12-17 18:00+07') = 0
      and public.anchor_days(now() - interval '3 days', null) = 2 and public.anchor_days(null, null) is null;
    res := res || format('D2. Ngày neo tính theo ngày giờ VN (không theo UTC), chưa giao thì tạm tính đến hôm nay|%s|%s',
      case when ok then 'PASS' else 'FAIL' end, case when ok then '5/5 phép tính đúng' else 'Có phép tính sai' end);

    -- D3. wrong orders / missing times refused (function and direct update)
    select version into v from public.booking_units where id = u2;
    r := pg_temp.try(format('select public.set_unit_stage(%L, %s, ''packed'')', u2, v))
      || ',' || pg_temp.try(format('select public.set_unit_stage(%L, %s, ''delivered'', %L, %L)', u2, v, dl, pk))
      || ',' || pg_temp.try(format('update public.booking_units set cont_stage = ''delivered'' where id = %L', u2))
      || ',' || pg_temp.try(format('update public.booking_units set cont_stage = ''packed'', packed_at = now() where id = %L', u_norm));
    res := res || format('D3. Từ chối: thiếu ngày đóng, giao trước đóng, sửa thẳng qua API, trạng thái Brotex cho khách thường|%s|%s',
      case when r !~ 'OK' then 'PASS' else 'FAIL' end, r);

    -- D4. trips: one active per purpose, replace = old "Đã thay" + new active + driver copied, numbers 1, 2
    t1 := (public.add_trip(u1, 'deliver', dl, '[TEST] BRX NVT', 'Tài xế 1', '0900000001', '51c-00001'))->>'id';
    r := pg_temp.try(format('select public.add_trip(%L, ''deliver'', now(), ''x'', ''x'', ''x'', ''x'')', u1));
    select version into v from public.unit_trips where id = t1;
    t2 := (public.replace_trip(t1, v, '[TEST] BRX NVT', 'Tài xế 2', '0900000002', '51C-00002'))->>'id';
    select string_agg(trip_no || ':' || state, ',' order by trip_no) into s from public.unit_trips where unit_id = u1;
    ok := r <> 'OK' and s = '1:replaced,2:active'
      and (select replaced_by from public.unit_trips where id = t1) = t2
      and (select driver_name || '|' || truck_plate from public.booking_units where id = u1) = 'Tài xế 2|51C-00002'
      and (select driver_name from public.unit_trips where id = t1) = 'Tài xế 1';
    r := pg_temp.try('set constraints all immediate');
    res := res || format('D4. Đổi tài xế/xe: lần cũ "Đã thay" giữ nguyên, lần mới "Đang thực hiện", số 1→2, tài xế cập nhật lên container, không trùng|%s|%s',
      case when ok and r = 'OK' then 'PASS' else 'FAIL' end, s || ', kiểm tra ràng buộc: ' || r);

    -- D5. history frozen, nothing deleted (even owner), cancel keeps the row with its reason
    r := pg_temp.try(format('update public.unit_trips set driver_name = ''x'' where id = %L', t2))
      || ',' || pg_temp.try(format('update public.unit_trips set notes = ''x'' where id = %L', t1))
      || ',' || pg_temp.try(format('delete from public.unit_trips where id = %L', t1))
      || ',' || pg_temp.try(format('delete from public.booking_units where id = %L', u1));
    select version into v from public.unit_trips where id = t2;
    perform public.cancel_trip(t2, v, '[TEST] lý do huỷ');
    ok := r !~ 'OK' and (select state = 'cancelled' and notes like '%[TEST] lý do huỷ%' from public.unit_trips where id = t2)
      and (select count(*) from public.unit_trips where unit_id = u1) = 2
      and pg_temp.try(format('select public.cancel_trip(%L, %s)', t2, v + 1)) <> 'OK';
    res := res || format('D5. Lịch sử không sửa/xoá được (kể cả chủ), container có lịch sử không xoá khỏi booking; Huỷ giữ dòng + lý do|%s|%s',
      case when ok then 'PASS' else 'FAIL' end, r);

    -- D6. normal customer: no trips
    r := pg_temp.try(format('select public.add_trip(%L, ''pack'', now(), ''x'', ''x'', ''x'', ''x'')', u_norm));
    res := res || format('D6. Khách thường không tạo được lần điều xe Brotex|%s|%s', case when r <> 'OK' then 'PASS' else 'FAIL' end, r);

    -- D7. viewer of A: reads, cannot change anything (t3 = an active trip, the only kind whose notes can change)
    t3 := (public.add_trip(u1, 'pack', pk, '[TEST] BRX NVT', 'Tài xế 3', '0900000003', '51C-00003'))->>'id';
    perform set_config('request.jwt.claim.sub', uv::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true);
    select count(*) into n from public.unit_trips where unit_id = u1;
    select version into v from public.booking_units where id = u2;
    r := pg_temp.try(format('select public.add_trip(%L, ''pack'', now(), ''x'', ''x'', ''x'', ''x'')', u2))
      || ',' || pg_temp.try(format('select public.set_unit_stage(%L, %s, ''packed'', now())', u2, v));
    s := pg_temp.try(format('update public.unit_trips set notes = ''x'' where id = %L', t3));
    ok := n = 3 and r !~ 'OK'
      and (select count(*) from public.unit_trips where id = t3 and notes = 'x') = 0;
    res := res || format('D7. Người xem (viewer) thấy lịch sử nhưng không thêm / đổi / sửa được|%s|thấy %s dòng; %s',
      case when ok then 'PASS' else 'FAIL' end, n, r);

    -- D8. owner of another organization B sees nothing of A and cannot act on it
    perform set_config('request.jwt.claim.sub', ub::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
    select (select count(*) from public.unit_trips where org_id = org_a) + (select count(*) from public.brotex_containers_v where org_id = org_a)
      into n;
    r := pg_temp.try(format('select public.add_trip(%L, ''pack'', now(), ''x'', ''x'', ''x'', ''x'')', u2))
      || ',' || pg_temp.try(format('select public.set_unit_stage(%L, %s, ''packed'', now())', u2, v))
      || ',' || pg_temp.try(format('select public.replace_trip(%L, 1, ''x'', ''x'', ''x'', ''x'')', t1));
    res := res || format('D8. Tổ chức khác không thấy, không thêm / đổi được dữ liệu Brotex của tổ chức A|%s|thấy %s dòng; %s',
      case when n = 0 and r !~ 'OK' then 'PASS' else 'FAIL' end, n, r);

    -- D9. not logged in (anon)
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claims', '', true);
    r := pg_temp.try('select count(*) from public.unit_trips') || ',' || pg_temp.try('select count(*) from public.brotex_containers_v')
      || ',' || pg_temp.try(format('select public.add_trip(%L, ''pack'', now(), ''x'', ''x'', ''x'', ''x'')', u2));
    res := res || format('D9. Chưa đăng nhập: không đọc, không gọi hàm Brotex|%s|%s', case when r !~ 'OK' then 'PASS' else 'FAIL' end, r);

    raise exception 'LA_RLS_TEST_ROLLBACK';   -- undo every test row, user and organization created above
  exception when others then
    if sqlerrm <> 'LA_RLS_TEST_ROLLBACK' then
      res := res || format('D. Thử nghiệp vụ chạy được đến cuối|FAIL|Dừng ở lỗi %s: %s', sqlstate, sqlerrm);
    end if;
  end;
  -- back to the SQL editor user here (the rollback restored role and settings)
  insert into la_check (item, result, detail, fix)
  select split_part(x, '|', 1), split_part(x, '|', 2), split_part(x, '|', 3),
         case when split_part(x, '|', 2) <> 'FAIL' then null
              when x like 'D. Thử nghiệp vụ chạy được%' then
           'Không phải lỗi bảo mật mà là không tạo được dữ liệu thử. Dữ liệu đã tự huỷ. Gửi Claude ảnh chụp dòng này.'
              else
           'Dừng nghiệm thu, chưa đưa dữ liệu thật vào. Gửi Claude ảnh chụp dòng này. Dữ liệu thử đã tự huỷ, không cần dọn.' end
  from unnest(res) x;
end $$;

select n as "#", item as "Hạng mục", result as "Kết quả", detail as "Chi tiết", coalesce(fix, '') as "Nếu không PASS: cách xử lý"
from la_check order by case result when 'FAIL' then 0 when 'CẢNH BÁO' then 1 else 2 end, n;
