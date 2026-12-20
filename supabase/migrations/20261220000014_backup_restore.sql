-- Phase 4B (docs/DE-XUAT-PHASE4-5-PRODUCTION.md): khôi phục dữ liệu từ file sao lưu Excel.
-- One function, restore_backup(), called by the app after it has read the backup file:
--   * only the organization OWNER may call it;
--   * p_dry_run = true: does everything, collects counts + every row error, then rolls ALL of it back (preview);
--   * p_dry_run = false: one transaction; the first error cancels everything (data unchanged);
--   * mode 'merge': add missing rows, update rows that are older in the database than in the file;
--     mode 'full': make the data like the file; rows missing from the file are NEVER deleted:
--     bookings → "Cancelled", danh mục / tài xế → ngưng dùng, nhắc việc mở → đã huỷ, báo giá → đã huỷ.
--   * restored rows always land in p_org (org_id from the file is ignored); an id that belongs to another
--     organization is refused; links (customer, booking, unit…) must point inside p_org.
-- No new table, no change to existing data or functions. Rollback: 20261220000014_backup_restore_down.sql.
begin;

-- One row: insert, or update (merge: only when the file is newer, compared to the minute).
-- Never writes org_id (forced to p_org), version / updated_at / created_by / updated_by (set by the server).
create function public.restore_upsert_row(p_table text, p_org uuid, p_row jsonb, p_mode text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_rel regclass := ('public.' || quote_ident(p_table))::regclass;
  v_id uuid;
  v_org uuid;
  v_upd timestamptz;
  v_has_upd boolean;
  v_cols text[];
  v_ucols text[];
  v_list text;
  v_n integer;
  v_old jsonb;
  k text;
begin
  if p_row->>'id' is null then raise exception 'Thiếu cột ID.' using errcode = '22023'; end if;
  v_id := (p_row->>'id')::uuid;
  select exists (select 1 from pg_attribute where attrelid = v_rel and attname = 'updated_at' and not attisdropped) into v_has_upd;
  execute format('select org_id, %s from %s where id = $1', case when v_has_upd then 'updated_at' else 'null::timestamptz' end, v_rel)
    into v_org, v_upd using v_id;
  if v_org is not null and v_org <> p_org then
    raise exception 'ID % đã thuộc tổ chức khác.', v_id using errcode = '42501';
  end if;
  select array_agg(quote_ident(attname) order by attnum) into v_cols from pg_attribute
  where attrelid = v_rel and attnum > 0 and not attisdropped and p_row ? attname
    and attname not in ('org_id', 'version', 'updated_at', 'created_by', 'updated_by');
  v_list := array_to_string(v_cols, ', ');
  if v_org is null then
    execute format('insert into %1$s (org_id, %2$s) select $1, %2$s from jsonb_populate_record(null::%1$s, $2)', v_rel, v_list)
      using p_org, p_row;
    return 'insert';
  end if;
  if p_mode = 'merge' and v_upd is not null and p_row ? 'updated_at'
     and date_trunc('minute', v_upd) >= date_trunc('minute', (p_row->>'updated_at')::timestamptz) then
    return 'keep';
  end if;
  -- The file shows times to the minute: a time equal to the minute keeps the database's exact value (no false change)
  execute format('select to_jsonb(t) from %s t where id = $1', v_rel) into v_old using v_id;
  for k in select attname from pg_attribute where attrelid = v_rel and atttypid = 'timestamptz'::regtype and not attisdropped and p_row ? attname loop
    if v_old->>k is not null and p_row->>k is not null
       and date_trunc('minute', (v_old->>k)::timestamptz) = date_trunc('minute', (p_row->>k)::timestamptz) then
      p_row := jsonb_set(p_row, array[k], v_old->k);
    end if;
  end loop;
  v_ucols := array(select c from unnest(v_cols) c where c not in ('id', 'created_at'));
  if coalesce(array_length(v_ucols, 1), 0) = 0 then return 'keep'; end if;
  v_list := array_to_string(v_ucols, ', ');
  execute format('update %1$s t set (%2$s) = (select %2$s from jsonb_populate_record(null::%1$s, $2)) where t.id = $1 '
    'and not exists (select 1 from jsonb_populate_record(null::%1$s, $2) x where (%3$s) is not distinct from (%4$s))',
    v_rel, v_list, (select string_agg('x.' || c, ', ') from unnest(v_ucols) c), (select string_agg('t.' || c, ', ') from unnest(v_ucols) c))
    using v_id, p_row;
  get diagnostics v_n = row_count;
  return case when v_n > 0 then 'update' else 'keep' end;
end $$;
revoke execute on function public.restore_upsert_row(text, uuid, jsonb, text) from public, anon, authenticated;

-- Does all the work; p_collect = collect row errors instead of stopping (preview only).
create function public.restore_backup_run(p_org uuid, p_mode text, p_data jsonb, p_collect boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t record;
  r jsonb;
  res text;
  v_rows jsonb;
  v_tables jsonb := '[]'::jsonb;
  v_errors jsonb := '[]'::jsonb;
  c_ins integer; c_upd integer; c_keep integer; c_skip integer; c_off integer;
  v_ids uuid[];
  v_quotes uuid[] := '{}';
  v_other uuid;
  v_n integer;
  v_reason constant text := 'Khôi phục toàn bộ: không có trong file sao lưu';
  fk record;
begin
  -- Restored rows keep their own reminders / statuses: no automatic reminders, no "được giao" notifications,
  -- completion / cancellation data taken from the file. Undone automatically at the end of the transaction
  -- (also on error), so nothing else ever runs without these triggers.
  alter table public.bookings disable trigger bookings_auto_reminders;
  alter table public.reminders disable trigger reminders_before_write;
  alter table public.reminders disable trigger reminders_notify_assignee;

  for t in select * from (values
      (1, 'customers', 'Khách hàng'), (2, 'suppliers', 'Nhà vận tải'), (3, 'locations', 'Địa điểm'),
      (4, 'vehicle_types', 'Loại xe'), (5, 'drivers', 'Tài xế'), (6, 'bookings', 'Booking'),
      (7, 'booking_units', 'Xe - Container'), (8, 'reminders', 'Nhắc việc'), (9, 'supplier_rates', 'Giá NVT'),
      (10, 'customer_quotes', 'Phiếu báo giá'), (11, 'customer_quote_lines', 'Dòng báo giá'),
      (12, 'unit_buy_prices', 'Giá mua theo xe')) x(n, tbl, label) order by n
  loop
    continue when jsonb_typeof(p_data->t.tbl) is distinct from 'array';
    c_ins := 0; c_upd := 0; c_keep := 0; c_skip := 0; c_off := 0;
    if t.tbl = 'customer_quote_lines' and cardinality(v_quotes) > 0 then
      -- lines of every inserted / updated quote are replaced by the file's lines
      delete from customer_quote_lines where org_id = p_org and quote_id = any(v_quotes);
    end if;
    for r in select value from jsonb_array_elements(p_data->t.tbl) loop
      begin
        res := null;
        if t.tbl = 'reminders' then
          -- a person who is not a member of this organization cannot be in charge / have completed it
          if r->>'assigned_to' is not null and not exists (select 1 from organization_members
                where org_id = p_org and user_id = (r->>'assigned_to')::uuid) then r := r || '{"assigned_to": null}'; end if;
            if r->>'completed_by' is not null and not exists (select 1 from organization_members
                where org_id = p_org and user_id = (r->>'completed_by')::uuid) then r := r || '{"completed_by": null}'; end if;
            if r->>'cancelled_by' is not null and not exists (select 1 from organization_members
                where org_id = p_org and user_id = (r->>'cancelled_by')::uuid) then r := r || '{"cancelled_by": null}'; end if;
          -- an automatic reminder (cut-off / trả rỗng / hết hạn lệnh): one open per booking and type
          if r->>'status' = 'open' and r->>'source' in ('booking_cutoff', 'booking_empty_return', 'booking_order_expiry') then
            select id into v_other from reminders where org_id = p_org and booking_id = (r->>'booking_id')::uuid
              and source = r->>'source' and status = 'open' and id <> (r->>'id')::uuid;
            if v_other is not null then
              if p_mode = 'merge' then res := 'keep';
              else
                update reminders set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
                where id = v_other;
              end if;
            end if;
          end if;
        elsif t.tbl = 'supplier_rates' then
          -- price history is never rewritten: only missing versions are added
          if exists (select 1 from supplier_rates where id = (r->>'id')::uuid) then
            if (select org_id from supplier_rates where id = (r->>'id')::uuid) <> p_org then
              raise exception 'ID % đã thuộc tổ chức khác.', r->>'id' using errcode = '42501';
            end if;
            res := 'keep';
          elsif coalesce((r->>'is_current')::boolean, false) and exists (select 1 from supplier_rates
              where rate_group_id = (r->>'rate_group_id')::uuid and is_current) then
            r := r || '{"is_current": false}';
          end if;
        elsif t.tbl = 'customer_quote_lines' then
          if not ((r->>'quote_id')::uuid = any(v_quotes)) then res := 'keep'; end if;
        elsif t.tbl = 'unit_buy_prices' then
          if r->>'trip_id' is not null and not exists (select 1 from unit_trips where id = (r->>'trip_id')::uuid and org_id = p_org) then
            res := 'skip';
          end if;
        end if;
        if res is null then res := public.restore_upsert_row(t.tbl, p_org, r, p_mode); end if;
        if t.tbl = 'customer_quotes' and res in ('insert', 'update') then v_quotes := v_quotes || (r->>'id')::uuid; end if;
        case res when 'insert' then c_ins := c_ins + 1; when 'update' then c_upd := c_upd + 1;
                 when 'skip' then c_skip := c_skip + 1; else c_keep := c_keep + 1; end case;
      exception when others then
        if not p_collect then
          raise exception '%, dòng %: %', t.label, coalesce(r->>'_row', '?'), sqlerrm using errcode = 'P0001';
        end if;
        v_errors := v_errors || jsonb_build_object('sheet', t.label, 'row', r->'_row', 'message', sqlerrm);
      end;
    end loop;

    -- "Toàn bộ": rows of this sheet missing from the file are switched off, never deleted
    if p_mode = 'full' then
      v_ids := array(select (e->>'id')::uuid from jsonb_array_elements(p_data->t.tbl) e where e->>'id' is not null);
      if t.tbl in ('customers', 'suppliers', 'locations', 'vehicle_types', 'drivers') then
        execute format('update public.%I set active = false where org_id = $1 and active and not (id = any($2))', t.tbl) using p_org, v_ids;
        get diagnostics c_off = row_count;
      elsif t.tbl = 'bookings' then
        update bookings set status = 'Cancelled' where org_id = p_org and status <> 'Cancelled' and not (id = any(v_ids));
        get diagnostics c_off = row_count;
      elsif t.tbl = 'reminders' then
        update reminders set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
        where org_id = p_org and status = 'open' and not (id = any(v_ids));
        get diagnostics c_off = row_count;
      elsif t.tbl = 'customer_quotes' then
        update customer_quotes set status = 'cancelled', cancel_reason = v_reason
        where org_id = p_org and status <> 'cancelled' and not (id = any(v_ids));
        get diagnostics c_off = row_count;
      end if;
    end if;
    v_tables := v_tables || jsonb_build_object('table', t.tbl, 'label', t.label, 'rows', jsonb_array_length(p_data->t.tbl),
      'insert', c_ins, 'update', c_upd, 'keep', c_keep, 'skip', c_skip, 'off', c_off);
  end loop;

  -- Every link must stay inside this organization
  for fk in select * from (values
      ('bookings', 'customer_id', 'customers'), ('bookings', 'supplier_id', 'suppliers'),
      ('bookings', 'pickup_location_id', 'locations'), ('bookings', 'delivery_location_id', 'locations'),
      ('bookings', 'vehicle_type_id', 'vehicle_types'), ('booking_units', 'vehicle_type_id', 'vehicle_types'),
      ('drivers', 'supplier_id', 'suppliers'), ('reminders', 'booking_id', 'bookings'), ('reminders', 'unit_id', 'booking_units'),
      ('reminders', 'customer_id', 'customers'), ('supplier_rates', 'supplier_id', 'suppliers'),
      ('customer_quotes', 'customer_id', 'customers'), ('customer_quote_lines', 'quote_id', 'customer_quotes'),
      ('unit_buy_prices', 'booking_id', 'bookings'), ('unit_buy_prices', 'unit_id', 'booking_units')) x(tbl, col, ref)
  loop
    execute format('select count(*) from public.%1$I a where a.org_id = $1 and a.%2$I is not null and not exists '
      '(select 1 from public.%3$I b where b.id = a.%2$I and b.org_id = $1)', fk.tbl, fk.col, fk.ref) into v_n using p_org;
    if v_n > 0 then
      if not p_collect then
        raise exception 'Có % dòng % liên kết tới dữ liệu ngoài tổ chức (%).', v_n, fk.tbl, fk.col using errcode = 'P0001';
      end if;
      v_errors := v_errors || jsonb_build_object('sheet', fk.tbl, 'row', null,
        'message', format('%s dòng liên kết tới dữ liệu ngoài tổ chức (%s)', v_n, fk.col));
    end if;
  end loop;

  alter table public.bookings enable trigger bookings_auto_reminders;
  alter table public.reminders enable trigger reminders_before_write;
  alter table public.reminders enable trigger reminders_notify_assignee;
  return jsonb_build_object('mode', p_mode, 'tables', v_tables, 'errors', v_errors);
end $$;
revoke execute on function public.restore_backup_run(uuid, text, jsonb, boolean) from public, anon, authenticated;

create function public.restore_backup(p_org uuid, p_mode text, p_data jsonb, p_dry_run boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
  v_total integer := 0;
begin
  if not public.has_role(p_org, array['owner']) then
    raise exception 'Chỉ chủ tổ chức được khôi phục dữ liệu.' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('merge', 'full') then
    raise exception 'Cách khôi phục không hợp lệ.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'Dữ liệu khôi phục không hợp lệ.' using errcode = '22023';
  end if;
  if p_dry_run then
    begin
      v := public.restore_backup_run(p_org, p_mode, p_data, true);
      raise exception 'preview' using errcode = 'P0R01';  -- undo everything: this was only the preview
    exception when sqlstate 'P0R01' then
      return v || '{"dry_run": true}';
    end;
  end if;
  v := public.restore_backup_run(p_org, p_mode, p_data, false);
  select coalesce(sum((e->>'insert')::int + (e->>'update')::int + (e->>'off')::int), 0) into v_total from jsonb_array_elements(v->'tables') e;
  insert into export_history (org_id, user_id, file_name, file_type, scope, scope_detail, record_count, status)
  values (p_org, auth.uid(), coalesce(nullif(p_data->>'file_name', ''), 'khong-ten.xlsx'), 'xlsx',
          'restore_' || p_mode, v->'tables', v_total, 'success');
  return v || '{"dry_run": false}';
end $$;
revoke execute on function public.restore_backup(uuid, text, jsonb, boolean) from public, anon;
grant execute on function public.restore_backup(uuid, text, jsonb, boolean) to authenticated;

commit;
