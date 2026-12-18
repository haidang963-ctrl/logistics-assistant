-- =====================================================================
-- Brotex KCN Phước Đông (xuất nội địa bông phế): container stages, dispatch trips, anchor days.
-- Design: docs/BROTEX-THIET-KE-DA-DUYET.md (duyệt 18/12/2026).
-- * Old tables keep their structure: only optional columns are added (empty for every other customer).
-- * One new table unit_trips (lần điều xe). History is never deleted or rewritten.
-- * Anchor days are never stored: anchor_days() computes them in Asia/Ho_Chi_Minh from the two saved times.
-- Rollback: supabase/rollback/20261218000005_brotex_down.sql
-- =====================================================================

begin;

-- ---------- 1. Customers: which business flow ---------------------------------------
alter table public.customers
  add column flow text not null default 'standard' check (flow in ('standard', 'brotex_cotton'));

-- A booking follows the Brotex flow only when it is Domestic and its customer is flagged brotex_cotton.
create function public.is_brotex_booking(p_booking uuid) returns boolean
language sql stable security invoker set search_path = public as $$
  select exists (
    select 1 from public.bookings b join public.customers c on c.id = b.customer_id
    where b.id = p_booking and b.transport_type = 'Domestic' and c.flow = 'brotex_cotton')
$$;

-- ---------- 2. booking_units: container stage + real packing / delivery times ----------
alter table public.booking_units
  add column cont_stage   text check (cont_stage in ('waiting_pack', 'packed', 'waiting_co', 'waiting_delivery', 'delivered')),
  add column packed_at    timestamptz,
  add column delivered_at timestamptz,
  -- times only exist together with a stage (other customers: all three stay empty)
  add constraint booking_units_stage_times_need_stage
    check (cont_stage is not null or (packed_at is null and delivered_at is null)),
  -- Chờ đóng hàng: not packed yet. Every later stage: packing time required.
  add constraint booking_units_stage_packed
    check (cont_stage is null or (cont_stage = 'waiting_pack') = (packed_at is null)),
  -- Đã giao hàng <-> delivery time
  add constraint booking_units_stage_delivered
    check (cont_stage is null or (cont_stage = 'delivered') = (delivered_at is not null)),
  add constraint booking_units_delivered_after_packed
    check (delivered_at is null or packed_at is null or delivered_at >= packed_at);

-- Only Brotex bookings may carry a container stage (checked when the stage or its times change).
create function public.booking_units_brotex_check() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if new.cont_stage is not null and (tg_op = 'INSERT'
      or (new.cont_stage, new.packed_at, new.delivered_at) is distinct from (old.cont_stage, old.packed_at, old.delivered_at))
     and not public.is_brotex_booking(new.booking_id) then
    raise exception 'Chỉ booking nội địa của khách Brotex mới có trạng thái container.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger booking_units_brotex_check before insert or update on public.booking_units
for each row execute function public.booking_units_brotex_check();

-- ---------- 3. Dispatch trips ----------------------------------------------------------
create table public.unit_trips (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  unit_id       uuid not null references public.booking_units(id),
  booking_id    uuid not null references public.bookings(id),
  trip_no       integer not null,
  purpose       text not null check (purpose in ('pack', 'deliver')),
  trip_at       timestamptz not null,
  supplier_id   uuid references public.suppliers(id),
  supplier_name text,
  driver_name   text,
  driver_phone  text,
  truck_plate   text,
  notes         text,
  state         text not null default 'active' check (state in ('active', 'replaced', 'cancelled')),
  replaced_by   uuid references public.unit_trips(id) deferrable initially deferred,
  version       integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) default auth.uid(),
  updated_by    uuid references public.profiles(id) default auth.uid(),
  constraint unit_trips_trip_no_unique unique (unit_id, trip_no),
  constraint unit_trips_replaced_needs_link check ((state = 'replaced') = (replaced_by is not null)),
  -- one active trip per container and purpose; checked at commit so replace_trip can add the new row first
  constraint unit_trips_one_active exclude using btree (unit_id with =, purpose with =)
    where (state = 'active') deferrable initially deferred
);
create index on public.unit_trips (booking_id);
create index on public.unit_trips (org_id, trip_at);

-- Before insert: lock the container row, number the trip, fill booking / supplier links.
create function public.unit_trips_before_insert() returns trigger
language plpgsql security invoker set search_path = public as $$
declare u record;
begin
  select id, org_id, booking_id into u from public.booking_units where id = new.unit_id for update;
  if not found or u.org_id <> new.org_id then
    raise exception 'Không tìm thấy container.' using errcode = '23503';
  end if;
  if not public.is_brotex_booking(u.booking_id) then
    raise exception 'Lần điều xe chỉ dùng cho booking nội địa của khách Brotex.' using errcode = '23514';
  end if;
  if new.state <> 'active' or new.replaced_by is not null then
    raise exception 'Lần điều xe mới phải ở trạng thái Đang thực hiện.' using errcode = '23514';
  end if;
  new.booking_id    := u.booking_id;
  new.trip_no       := coalesce((select max(trip_no) from public.unit_trips where unit_id = new.unit_id), 0) + 1;
  new.supplier_name := nullif(btrim(new.supplier_name), '');
  new.supplier_id   := public.resolve_master(new.org_id, 'supplier', new.supplier_name);
  new.driver_name   := nullif(btrim(new.driver_name), '');
  new.driver_phone  := nullif(btrim(new.driver_phone), '');
  new.truck_plate   := nullif(upper(btrim(new.truck_plate)), '');
  new.notes         := nullif(btrim(new.notes), '');
  return new;
end $$;
create trigger unit_trips_before_insert before insert on public.unit_trips
for each row execute function public.unit_trips_before_insert();

-- Before update: history rows are frozen; on an active row only notes, trip time or ending it may change.
create function public.unit_trips_guard() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if old.state <> 'active' then
    raise exception 'Lần điều xe đã thay hoặc đã huỷ, không sửa được.' using errcode = '23514';
  end if;
  if (new.org_id, new.unit_id, new.booking_id, new.trip_no, new.purpose, new.supplier_id, new.supplier_name,
      new.driver_name, new.driver_phone, new.truck_plate, new.created_at, new.created_by)
     is distinct from
     (old.org_id, old.unit_id, old.booking_id, old.trip_no, old.purpose, old.supplier_id, old.supplier_name,
      old.driver_name, old.driver_phone, old.truck_plate, old.created_at, old.created_by) then
    raise exception 'Muốn đổi nhà vận tải, tài xế hoặc xe, hãy dùng "Đổi tài xế/xe".' using errcode = '23514';
  end if;
  if new.state = 'replaced' and not exists (
       select 1 from public.unit_trips t
       where t.id = new.replaced_by and t.unit_id = old.unit_id and t.purpose = old.purpose
         and t.trip_no > old.trip_no and t.state = 'active') then
    raise exception 'Lần điều xe thay thế không hợp lệ.' using errcode = '23514';
  end if;
  new.notes := nullif(btrim(new.notes), '');
  return new;
end $$;
create trigger unit_trips_guard before update on public.unit_trips
for each row execute function public.unit_trips_guard();

create function public.unit_trips_no_delete() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'Không được xoá lịch sử điều xe. Hãy dùng "Huỷ".' using errcode = '42501';
end $$;
create trigger unit_trips_no_delete before delete on public.unit_trips
for each row execute function public.unit_trips_no_delete();

-- After insert / state change: copy driver, phone, plate of the newest active trip onto the container,
-- so the existing Dispatch page keeps showing the right driver.
create function public.unit_trips_sync_unit() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  update public.booking_units u set driver_name = t.driver_name, driver_phone = t.driver_phone, truck_plate = t.truck_plate
  from (select driver_name, driver_phone, truck_plate from public.unit_trips
        where unit_id = new.unit_id and state = 'active' order by trip_no desc limit 1) t
  where u.id = new.unit_id
    and (u.driver_name, u.driver_phone, u.truck_plate) is distinct from (t.driver_name, t.driver_phone, t.truck_plate);
  return null;
end $$;
create trigger unit_trips_sync_unit after insert or update of state on public.unit_trips
for each row execute function public.unit_trips_sync_unit();

create trigger unit_trips_touch before update on public.unit_trips
for each row execute function public.touch_row();
create trigger unit_trips_audit after insert or update or delete on public.unit_trips
for each row execute function public.audit_changes();

-- A container with dispatch history cannot be removed from its booking (history would be lost).
create function public.booking_units_keep_trips() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if exists (select 1 from public.unit_trips where unit_id = old.id) then
    raise exception 'Container % đã có lịch sử điều xe, không xoá khỏi booking được.', coalesce(old.container_no, '#' || old.seq)
      using errcode = '23503';
  end if;
  return old;
end $$;
create trigger booking_units_keep_trips before delete on public.booking_units
for each row execute function public.booking_units_keep_trips();

alter table public.unit_trips enable row level security;
create policy unit_trips_read on public.unit_trips for select to authenticated using (public.is_member(org_id));
create policy unit_trips_insert on public.unit_trips for insert to authenticated with check (public.can_edit(org_id));
create policy unit_trips_update on public.unit_trips for update to authenticated
  using (public.can_edit(org_id)) with check (public.can_edit(org_id));
-- no delete policy
revoke all on public.unit_trips from public, anon, authenticated;
grant select, insert, update on public.unit_trips to authenticated;

-- ---------- 4. Anchor days (Asia/Ho_Chi_Minh, never stored) ----------------------------
-- MAX(0, delivery day - packing day - 1), counted in Vietnamese calendar days. Not delivered yet:
-- counted up to today (database clock), shown as "tạm tính". No packing time: empty.
create function public.anchor_days(p_packed timestamptz, p_delivered timestamptz) returns integer
language sql stable security invoker set search_path = public as $$
  select case when p_packed is null then null else greatest(0,
    (coalesce(p_delivered, now()) at time zone 'Asia/Ho_Chi_Minh')::date
    - (p_packed at time zone 'Asia/Ho_Chi_Minh')::date - 1) end
$$;

-- One row per Brotex container. Screens and Excel read from here (no recalculation in JavaScript).
create view public.brotex_containers_v with (security_invoker = true) as
select u.id as unit_id, u.org_id, u.booking_id, b.booking_code, b.booking_date, b.customer_name,
       u.seq, u.container_no, u.seal_no, u.vehicle_type,
       coalesce(u.cont_stage, 'waiting_pack') as stage, u.packed_at, u.delivered_at,
       public.anchor_days(u.packed_at, u.delivered_at) as anchor_days,
       (u.packed_at is not null and u.delivered_at is null) as anchor_provisional,
       (select count(*) from public.unit_trips t where t.unit_id = u.id and t.state = 'active')::integer as trip_count,
       u.version
from public.booking_units u
join public.bookings b on b.id = u.booking_id
join public.customers c on c.id = b.customer_id
where b.transport_type = 'Domestic' and c.flow = 'brotex_cotton';
revoke all on public.brotex_containers_v from public, anon, authenticated;
grant select on public.brotex_containers_v to authenticated;

-- ---------- 5. App functions (security invoker: RLS still applies) ---------------------

-- Container stage + times, version-checked.
create function public.set_unit_stage(p_unit uuid, p_version integer, p_stage text,
  p_packed_at timestamptz default null, p_delivered_at timestamptz default null) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare u booking_units; v_packed timestamptz; v_delivered timestamptz;
begin
  select * into u from booking_units where id = p_unit;
  if not found or not public.can_edit(u.org_id) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;
  if p_stage not in ('waiting_pack', 'packed', 'waiting_co', 'waiting_delivery', 'delivered') then
    raise exception 'Trạng thái container không hợp lệ.' using errcode = '22023';
  end if;
  v_packed    := case when p_stage = 'waiting_pack' then null else coalesce(p_packed_at, u.packed_at) end;
  v_delivered := case when p_stage = 'delivered' then coalesce(p_delivered_at, u.delivered_at) end;
  if p_stage <> 'waiting_pack' and v_packed is null then
    raise exception 'Cần nhập ngày giờ đóng hàng.' using errcode = '23514';
  end if;
  if p_stage = 'delivered' and v_delivered is null then
    raise exception 'Cần nhập ngày giờ giao hàng.' using errcode = '23514';
  end if;
  if v_delivered < v_packed then
    raise exception 'Ngày giờ giao hàng không được trước ngày giờ đóng hàng.' using errcode = '23514';
  end if;
  update booking_units set cont_stage = p_stage, packed_at = v_packed, delivered_at = v_delivered
  where id = p_unit and version = p_version returning * into u;
  if not found then
    raise exception 'CONFLICT: Đã có người thay đổi container này, vui lòng tải lại.' using errcode = 'PT409';
  end if;
  return to_jsonb(u);
end $$;

-- New trip. The before-insert trigger locks the container and numbers the trip.
create function public.add_trip(p_unit uuid, p_purpose text, p_trip_at timestamptz, p_supplier_name text,
  p_driver_name text, p_driver_phone text, p_truck_plate text, p_notes text default null) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare v_org uuid; t unit_trips;
begin
  select org_id into v_org from booking_units where id = p_unit;
  if v_org is null or not public.can_edit(v_org) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;
  perform 1 from booking_units where id = p_unit for update;
  if exists (select 1 from unit_trips where unit_id = p_unit and purpose = p_purpose and state = 'active') then
    raise exception 'Container đã có lần điều xe "%" đang thực hiện. Hãy dùng "Đổi tài xế/xe" hoặc huỷ lần đó trước.',
      case p_purpose when 'pack' then 'Đóng hàng' else 'Giao hàng' end using errcode = 'PT409';
  end if;
  insert into unit_trips (org_id, unit_id, booking_id, trip_no, purpose, trip_at, supplier_name,
                          driver_name, driver_phone, truck_plate, notes)
  values (v_org, p_unit, (select booking_id from booking_units where id = p_unit), 0, p_purpose, p_trip_at,
          p_supplier_name, p_driver_name, p_driver_phone, p_truck_plate, p_notes)
  returning * into t;
  return to_jsonb(t);
end $$;

-- Change driver / truck: all or nothing. The old row is kept unchanged except "Đã thay" + link.
create function public.replace_trip(p_trip uuid, p_version integer, p_supplier_name text, p_driver_name text,
  p_driver_phone text, p_truck_plate text, p_trip_at timestamptz default null, p_notes text default null) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare v_unit uuid; v_org uuid; o unit_trips; n unit_trips;
begin
  select unit_id, org_id into v_unit, v_org from unit_trips where id = p_trip;
  if v_unit is null or not public.can_edit(v_org) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;
  perform 1 from booking_units where id = v_unit for update;          -- 1. lock the container
  select * into o from unit_trips where id = p_trip for update;        -- 2. lock the old trip
  if o.state <> 'active' or o.version <> p_version then
    raise exception 'CONFLICT: Đã có người thay đổi, vui lòng tải lại.' using errcode = 'PT409';
  end if;
  insert into unit_trips (org_id, unit_id, booking_id, trip_no, purpose, trip_at, supplier_name,
                          driver_name, driver_phone, truck_plate, notes)      -- 3. new trip, number = max + 1
  values (o.org_id, o.unit_id, o.booking_id, 0, o.purpose, coalesce(p_trip_at, o.trip_at), p_supplier_name,
          p_driver_name, p_driver_phone, p_truck_plate, p_notes)
  returning * into n;
  update unit_trips set state = 'replaced', replaced_by = n.id where id = o.id;  -- 4. old -> Đã thay
  -- 5. driver / truck copied onto the container by unit_trips_sync_unit
  return to_jsonb(n);
end $$;

create function public.cancel_trip(p_trip uuid, p_version integer, p_reason text default null) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare v_unit uuid; v_org uuid; t unit_trips;
begin
  select unit_id, org_id into v_unit, v_org from unit_trips where id = p_trip;
  if v_unit is null or not public.can_edit(v_org) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;
  perform 1 from booking_units where id = v_unit for update;
  update unit_trips set state = 'cancelled',
    notes = concat_ws(E'\n', notes, 'Lý do huỷ: ' || nullif(btrim(p_reason), ''))
  where id = p_trip and state = 'active' and version = p_version returning * into t;
  if not found then
    raise exception 'CONFLICT: Đã có người thay đổi, vui lòng tải lại.' using errcode = 'PT409';
  end if;
  return to_jsonb(t);
end $$;

-- ---------- 6. Grants -----------------------------------------------------------------
revoke execute on function public.is_brotex_booking(uuid) from public, anon;
grant execute on function public.is_brotex_booking(uuid) to authenticated;
revoke execute on function public.anchor_days(timestamptz, timestamptz) from public, anon;
grant execute on function public.anchor_days(timestamptz, timestamptz) to authenticated;
revoke execute on function public.set_unit_stage(uuid, integer, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.set_unit_stage(uuid, integer, text, timestamptz, timestamptz) to authenticated;
revoke execute on function public.add_trip(uuid, text, timestamptz, text, text, text, text, text) from public, anon;
grant execute on function public.add_trip(uuid, text, timestamptz, text, text, text, text, text) to authenticated;
revoke execute on function public.replace_trip(uuid, integer, text, text, text, text, timestamptz, text) from public, anon;
grant execute on function public.replace_trip(uuid, integer, text, text, text, text, timestamptz, text) to authenticated;
revoke execute on function public.cancel_trip(uuid, integer, text) from public, anon;
grant execute on function public.cancel_trip(uuid, integer, text) to authenticated;
revoke execute on function public.booking_units_brotex_check() from public, anon, authenticated;
revoke execute on function public.unit_trips_before_insert() from public, anon, authenticated;
revoke execute on function public.unit_trips_guard() from public, anon, authenticated;
revoke execute on function public.unit_trips_no_delete() from public, anon, authenticated;
revoke execute on function public.unit_trips_sync_unit() from public, anon, authenticated;
revoke execute on function public.booking_units_keep_trips() from public, anon, authenticated;

commit;
