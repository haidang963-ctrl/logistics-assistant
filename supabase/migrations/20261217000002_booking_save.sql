-- =====================================================================
-- Phase 1: save a booking and its units in ONE transaction.
-- * Runs as the calling user (security invoker), so RLS still applies.
-- * Optimistic locking (errcode PT409 -> HTTP 409; NOT 40001, which PostgREST retries): if someone else saved
--   in the meantime the whole save is rejected (nothing is overwritten silently).
-- * Master data links (*_id) are resolved from the typed names. New names are added to
--   master data only when the caller asks for it (p_new_master).
-- Rollback: see supabase/rollback/20261217000002_booking_save_down.sql
-- =====================================================================

create function public.resolve_master(p_org uuid, p_kind text, p_name text) returns uuid
language plpgsql stable as $$
declare v uuid;
begin
  if p_name is null or btrim(p_name) = '' then return null; end if;
  execute format('select id from public.%I where org_id = $1 and lower(btrim(name)) = lower(btrim($2))',
                 case p_kind when 'customer' then 'customers' when 'supplier' then 'suppliers'
                             when 'location' then 'locations' when 'vehicle_type' then 'vehicle_types' end)
    into v using p_org, p_name;
  return v;
end $$;

create function public.save_booking(
  p_org uuid,
  p_booking jsonb,           -- booking fields; include "id" and "version" when editing
  p_units jsonb default '[]'::jsonb,   -- full list of units; existing ones carry "id" and "version"
  p_new_master jsonb default '[]'::jsonb -- [{ "kind": "customer|supplier|location|vehicle_type", "name": "..." }]
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid := nullif(p_booking->>'id', '')::uuid;
  v_ver integer := (p_booking->>'version')::integer;
  v_row bookings;
  m jsonb;
  u jsonb;
  v_keep uuid[] := '{}';
  v_seq integer := 0;
  v_uid uuid;
  v_n integer;
  t text;
begin
  if not public.can_edit(p_org) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;

  -- 1. Optional: add new names to master data
  for m in select * from jsonb_array_elements(coalesce(p_new_master, '[]'::jsonb)) loop
    t := case m->>'kind' when 'customer' then 'customers' when 'supplier' then 'suppliers'
                         when 'location' then 'locations' when 'vehicle_type' then 'vehicle_types' end;
    if t is not null and btrim(coalesce(m->>'name', '')) <> '' then
      execute format('insert into public.%I (org_id, name) values ($1, btrim($2)) on conflict do nothing', t)
        using p_org, m->>'name';
    end if;
  end loop;

  -- 2. Insert or update the booking
  if v_id is null then
    insert into bookings (org_id, booking_code, booking_date, transport_type,
      customer_name, pickup_location, delivery_location, transport_at, vehicle_type, unit_count,
      supplier_name, status, special_instructions, internal_notes)
    values (p_org, null,
      coalesce((p_booking->>'booking_date')::date, (now() at time zone 'Asia/Ho_Chi_Minh')::date),
      p_booking->>'transport_type',
      btrim(p_booking->>'customer_name'),
      nullif(btrim(p_booking->>'pickup_location'), ''),
      nullif(btrim(p_booking->>'delivery_location'), ''),
      (p_booking->>'transport_at')::timestamptz,
      nullif(btrim(p_booking->>'vehicle_type'), ''),
      coalesce((p_booking->>'unit_count')::integer, jsonb_array_length(p_units), 1),
      nullif(btrim(p_booking->>'supplier_name'), ''),
      coalesce(p_booking->>'status', 'New'),
      nullif(p_booking->>'special_instructions', ''),
      nullif(p_booking->>'internal_notes', ''))
    returning * into v_row;
  else
    update bookings set
      booking_date         = (p_booking->>'booking_date')::date,
      transport_type       = p_booking->>'transport_type',
      customer_name        = btrim(p_booking->>'customer_name'),
      pickup_location      = nullif(btrim(p_booking->>'pickup_location'), ''),
      delivery_location    = nullif(btrim(p_booking->>'delivery_location'), ''),
      transport_at         = (p_booking->>'transport_at')::timestamptz,
      vehicle_type         = nullif(btrim(p_booking->>'vehicle_type'), ''),
      unit_count           = coalesce((p_booking->>'unit_count')::integer, 0),
      supplier_name        = nullif(btrim(p_booking->>'supplier_name'), ''),
      status               = p_booking->>'status',
      special_instructions = nullif(p_booking->>'special_instructions', ''),
      internal_notes       = nullif(p_booking->>'internal_notes', '')
    where id = v_id and org_id = p_org and version = v_ver
    returning * into v_row;
    if not found then
      raise exception 'CONFLICT: Booking đã được người khác cập nhật hoặc không còn tồn tại. Hãy tải lại trang.'
        using errcode = 'PT409';
    end if;
  end if;

  -- 3. Link master data by name (only writes when the link actually changes)
  update bookings b set
    customer_id          = public.resolve_master(p_org, 'customer', b.customer_name),
    supplier_id          = public.resolve_master(p_org, 'supplier', b.supplier_name),
    pickup_location_id   = public.resolve_master(p_org, 'location', b.pickup_location),
    delivery_location_id = public.resolve_master(p_org, 'location', b.delivery_location),
    vehicle_type_id      = public.resolve_master(p_org, 'vehicle_type', b.vehicle_type)
  where b.id = v_row.id and (
    b.customer_id          is distinct from public.resolve_master(p_org, 'customer', b.customer_name) or
    b.supplier_id          is distinct from public.resolve_master(p_org, 'supplier', b.supplier_name) or
    b.pickup_location_id   is distinct from public.resolve_master(p_org, 'location', b.pickup_location) or
    b.delivery_location_id is distinct from public.resolve_master(p_org, 'location', b.delivery_location) or
    b.vehicle_type_id      is distinct from public.resolve_master(p_org, 'vehicle_type', b.vehicle_type));

  -- 4. Units: update existing (version-checked), insert new, delete removed
  for u in select * from jsonb_array_elements(coalesce(p_units, '[]'::jsonb)) loop
    v_seq := v_seq + 1;
    v_uid := nullif(u->>'id', '')::uuid;
    if v_uid is null then
      insert into booking_units (org_id, booking_id, seq, vehicle_type, vehicle_type_id, driver_name, driver_phone,
        truck_plate, trailer_plate, container_no, seal_no, pickup_at, delivery_at, status, notes)
      values (p_org, v_row.id, v_seq,
        nullif(btrim(u->>'vehicle_type'), ''), public.resolve_master(p_org, 'vehicle_type', u->>'vehicle_type'),
        nullif(btrim(u->>'driver_name'), ''), nullif(btrim(u->>'driver_phone'), ''),
        nullif(upper(btrim(u->>'truck_plate')), ''), nullif(upper(btrim(u->>'trailer_plate')), ''),
        nullif(upper(btrim(u->>'container_no')), ''), nullif(upper(btrim(u->>'seal_no')), ''),
        (u->>'pickup_at')::timestamptz, (u->>'delivery_at')::timestamptz,
        coalesce(nullif(u->>'status', ''), 'New'), nullif(u->>'notes', ''))
      returning id into v_uid;
    else
      -- Version check first so a stale form cannot overwrite a newer dispatch update
      perform 1 from booking_units where id = v_uid and booking_id = v_row.id and version = (u->>'version')::integer;
      if not found then
        raise exception 'CONFLICT: Một xe/container của booking này vừa được cập nhật ở nơi khác. Hãy tải lại trang.'
          using errcode = 'PT409';
      end if;
      update booking_units x set
        seq = v_seq,
        vehicle_type = nullif(btrim(u->>'vehicle_type'), ''),
        vehicle_type_id = public.resolve_master(p_org, 'vehicle_type', u->>'vehicle_type'),
        driver_name = nullif(btrim(u->>'driver_name'), ''),
        driver_phone = nullif(btrim(u->>'driver_phone'), ''),
        truck_plate = nullif(upper(btrim(u->>'truck_plate')), ''),
        trailer_plate = nullif(upper(btrim(u->>'trailer_plate')), ''),
        container_no = nullif(upper(btrim(u->>'container_no')), ''),
        seal_no = nullif(upper(btrim(u->>'seal_no')), ''),
        pickup_at = (u->>'pickup_at')::timestamptz,
        delivery_at = (u->>'delivery_at')::timestamptz,
        status = coalesce(nullif(u->>'status', ''), 'New'),
        notes = nullif(u->>'notes', '')
      where x.id = v_uid and (
        x.seq, x.vehicle_type, x.driver_name, x.driver_phone, x.truck_plate, x.trailer_plate, x.container_no,
        x.seal_no, x.pickup_at, x.delivery_at, x.status, x.notes
      ) is distinct from (
        v_seq, nullif(btrim(u->>'vehicle_type'), ''), nullif(btrim(u->>'driver_name'), ''),
        nullif(btrim(u->>'driver_phone'), ''), nullif(upper(btrim(u->>'truck_plate')), ''),
        nullif(upper(btrim(u->>'trailer_plate')), ''), nullif(upper(btrim(u->>'container_no')), ''),
        nullif(upper(btrim(u->>'seal_no')), ''), (u->>'pickup_at')::timestamptz, (u->>'delivery_at')::timestamptz,
        coalesce(nullif(u->>'status', ''), 'New'), nullif(u->>'notes', ''));
    end if;
    v_keep := v_keep || v_uid;
  end loop;

  delete from booking_units where booking_id = v_row.id and id <> all(v_keep);

  select * into v_row from bookings where id = v_row.id;
  return to_jsonb(v_row);
end $$;

revoke execute on function public.save_booking(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_booking(uuid, jsonb, jsonb, jsonb) to authenticated;
revoke execute on function public.resolve_master(uuid, text, text) from public, anon;
grant execute on function public.resolve_master(uuid, text, text) to authenticated;
