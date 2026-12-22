-- Migration 0019 (Dang 22/12/2026): ngày đóng / giao của booking, của từng xe và của lần điều xe Brotex luôn khớp nhau.
--
-- Trước đây ngày đóng nằm ở 3 chỗ và có thể lệch:
--   bookings.transport_at        ngày đóng (Pickup với hàng nhập) chung của booking
--   booking_units.pickup_at      ngày đóng của từng xe / cont;  booking_units.delivery_at  ngày giao của từng xe
--   unit_trips.trip_at           ngày của lần điều xe Brotex đang thực hiện (đóng = pack, giao = deliver)
-- Từ migration này, database tự giữ khớp:
--   1. Đổi ngày của lần điều xe đang thực hiện  -> ngày đóng / giao của cont đổi theo.
--   2. Đổi ngày đóng / giao của xe               -> ngày của lần điều xe đang thực hiện (mới nhất) đổi theo;
--      lần đã thay / đã huỷ giữ nguyên như lịch sử.
--   3. Thêm / sửa / huỷ / xoá xe                 -> ngày đóng chung của booking = ngày đóng SỚM NHẤT của các xe chưa huỷ.
--      Booking chưa có xe nào có ngày đóng thì giữ nguyên ngày của booking.
-- Và sửa MỘT LẦN các dòng đang lệch (xem trước bằng acceptance/0019_0020_xem_truoc.sql):
--   a. Cont Brotex: ngày của xe khác ngày của lần điều xe đang thực hiện -> lấy bên được sửa SAU CÙNG (updated_at).
--   b. Booking: ngày đóng chung khác ngày đóng sớm nhất của các xe chưa huỷ -> lấy ngày của xe.
-- Dang 22/12 thêm: rà các trường khác cũng lưu ở nhiều nơi:
--   4. Nhắc việc lấy hạn từ giờ của booking / xe (chưa xong) -> hạn và giờ nhắc dời theo khi giờ đó đổi.
--   5. Đổi tên khách / nhà vận tải / địa điểm / loại xe trong Danh mục -> tên chép trong booking và xe đổi theo
--      (trước đây tên cũ ở lại, lần sửa booking sau mất luôn liên kết, booking Brotex có thể mất luồng Brotex).
--      Lần điều xe Brotex giữ nguyên tên nhà vận tải như lịch sử.
--   c. Cont Brotex: tài xế / SĐT / biển số của cont khác lần điều xe đang thực hiện mới nhất -> lấy theo lần điều xe.
--   d. Nhắc việc chưa xong lấy hạn từ giờ booking / xe mà đang lệch -> theo giờ hiện tại của booking / xe.
--   e. Booking / xe có liên kết Danh mục mà tên chép khác tên trong Danh mục (khác chữ, không tính hoa / thường) -> theo Danh mục.
-- Mọi thay đổi đều ghi vào lịch sử (audit_logs) và tăng version như sửa tay. Không đổi cột, không xoá dữ liệu.
-- Rollback (rollback/20261222000019_sync_booking_dates_down.sql) gỡ phần tự đồng bộ; ngày đã sửa ở bước a/b giữ nguyên
-- (muốn trả lại đúng như cũ thì khôi phục bản sao lưu pg_dump chụp trước khi chạy).

begin;

-- ---------- 1. Hàm tính ngày đóng của booking từ các xe ----------
create function public.booking_pack_at(p_booking uuid) returns timestamptz
language sql stable security invoker set search_path = public as $$
  select min(u.pickup_at) from public.booking_units u
  where u.booking_id = p_booking and u.status <> 'Cancelled' and u.pickup_at is not null
$$;
revoke execute on function public.booking_pack_at(uuid) from public, anon;
grant execute on function public.booking_pack_at(uuid) to authenticated;

-- Đặt ngày đóng chung = ngày đóng sớm nhất của xe; không có xe nào có ngày thì giữ nguyên.
-- security definer: chạy trong trigger sau khi người dùng đã sửa xe hợp lệ; chỉ đụng đúng booking của xe đó.
create function public.sync_booking_pack_at(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v timestamptz;
begin
  if p_booking is null then return; end if;
  v := public.booking_pack_at(p_booking);
  if v is null then return; end if;
  update public.bookings set transport_at = v where id = p_booking and transport_at is distinct from v;
end $$;
revoke execute on function public.sync_booking_pack_at(uuid) from public, anon, authenticated;

-- ---------- 2. Xe đổi -> lần điều xe đang thực hiện + booking ----------
create function public.booking_units_sync_dates() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'DELETE' then
    if tg_op = 'UPDATE' and new.pickup_at is not null and new.pickup_at is distinct from old.pickup_at then
      update public.unit_trips set trip_at = new.pickup_at
      where unit_id = new.id and purpose = 'pack' and state = 'active' and trip_at is distinct from new.pickup_at
        and trip_no = (select max(trip_no) from public.unit_trips where unit_id = new.id and purpose = 'pack' and state = 'active');
    end if;
    if tg_op = 'UPDATE' and new.delivery_at is not null and new.delivery_at is distinct from old.delivery_at then
      update public.unit_trips set trip_at = new.delivery_at
      where unit_id = new.id and purpose = 'deliver' and state = 'active' and trip_at is distinct from new.delivery_at
        and trip_no = (select max(trip_no) from public.unit_trips where unit_id = new.id and purpose = 'deliver' and state = 'active');
    end if;
    if tg_op = 'UPDATE' and new.pickup_at is distinct from old.pickup_at then
      perform public.reminders_follow_time('unit_pickup', new.booking_id, new.id, new.pickup_at);
    end if;
    if tg_op = 'UPDATE' and new.delivery_at is distinct from old.delivery_at then
      perform public.reminders_follow_time('unit_delivery', new.booking_id, new.id, new.delivery_at);
    end if;
    perform public.sync_booking_pack_at(new.booking_id);
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.booking_id is distinct from new.booking_id) then
    perform public.sync_booking_pack_at(old.booking_id);
  end if;
  return null;
end $$;
revoke execute on function public.booking_units_sync_dates() from public, anon, authenticated;
create trigger booking_units_sync_dates
after insert or delete or update of pickup_at, delivery_at, status, booking_id on public.booking_units
for each row execute function public.booking_units_sync_dates();

-- ---------- 3. Lần điều xe đang thực hiện đổi / mới -> ngày của cont ----------
create function public.unit_trips_sync_dates() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.state <> 'active' then return null; end if;
  if new.purpose = 'pack' then
    update public.booking_units set pickup_at = new.trip_at where id = new.unit_id and pickup_at is distinct from new.trip_at;
  else
    update public.booking_units set delivery_at = new.trip_at where id = new.unit_id and delivery_at is distinct from new.trip_at;
  end if;
  return null;
end $$;
revoke execute on function public.unit_trips_sync_dates() from public, anon, authenticated;
create trigger unit_trips_sync_dates after insert or update of trip_at, state on public.unit_trips
for each row execute function public.unit_trips_sync_dates();

-- ---------- 3b. Nhắc việc lấy hạn từ giờ của booking / xe: dời theo ----------
create function public.reminders_follow_time(p_source text, p_booking uuid, p_unit uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_at is null then return; end if;
  update public.reminders r
     set remind_at = case when r.remind_at is not null and r.due_at is not null then r.remind_at + (p_at - r.due_at) else r.remind_at end,
         due_at = p_at
   where r.status = 'open' and r.source = p_source and r.due_at is distinct from p_at
     and case when p_unit is null then r.booking_id = p_booking else r.unit_id = p_unit end;
end $$;
revoke execute on function public.reminders_follow_time(text, uuid, uuid, timestamptz) from public, anon, authenticated;

create function public.bookings_follow_time() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.reminders_follow_time('booking_transport', new.id, null, new.transport_at);
  return null;
end $$;
revoke execute on function public.bookings_follow_time() from public, anon, authenticated;
create trigger bookings_follow_time after update of transport_at on public.bookings
for each row when (new.transport_at is distinct from old.transport_at) execute function public.bookings_follow_time();

-- ---------- 3c. Đổi tên trong Danh mục -> tên chép trong booking / xe đổi theo ----------
create function public.master_rename_follow() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'customers' then
    update public.bookings set customer_name = new.name where customer_id = new.id and customer_name is distinct from new.name;
  elsif tg_table_name = 'suppliers' then
    update public.bookings set supplier_name = new.name where supplier_id = new.id and supplier_name is distinct from new.name;
  elsif tg_table_name = 'locations' then
    update public.bookings set pickup_location = new.name where pickup_location_id = new.id and pickup_location is distinct from new.name;
    update public.bookings set delivery_location = new.name where delivery_location_id = new.id and delivery_location is distinct from new.name;
  elsif tg_table_name = 'vehicle_types' then
    update public.bookings set vehicle_type = new.name where vehicle_type_id = new.id and vehicle_type is distinct from new.name;
    update public.booking_units set vehicle_type = new.name where vehicle_type_id = new.id and vehicle_type is distinct from new.name;
  end if;
  return null;
end $$;
revoke execute on function public.master_rename_follow() from public, anon, authenticated;
create trigger customers_rename_follow after update of name on public.customers
for each row when (new.name is distinct from old.name) execute function public.master_rename_follow();
create trigger suppliers_rename_follow after update of name on public.suppliers
for each row when (new.name is distinct from old.name) execute function public.master_rename_follow();
create trigger locations_rename_follow after update of name on public.locations
for each row when (new.name is distinct from old.name) execute function public.master_rename_follow();
create trigger vehicle_types_rename_follow after update of name on public.vehicle_types
for each row when (new.name is distinct from old.name) execute function public.master_rename_follow();

-- ---------- 4. Sửa một lần các dòng đang lệch ----------
-- a. Cont Brotex: lấy bên được sửa sau cùng. Bên thắng là lần điều xe -> sửa xe (trigger 2 thấy đã khớp, không vòng lại).
update public.booking_units u set pickup_at = t.trip_at
from public.unit_trips t
where t.unit_id = u.id and t.purpose = 'pack' and t.state = 'active'
  and u.pickup_at is distinct from t.trip_at and (u.pickup_at is null or t.updated_at > u.updated_at);
update public.booking_units u set delivery_at = t.trip_at
from public.unit_trips t
where t.unit_id = u.id and t.purpose = 'deliver' and t.state = 'active'
  and u.delivery_at is distinct from t.trip_at and (u.delivery_at is null or t.updated_at > u.updated_at);
update public.unit_trips t set trip_at = u.pickup_at
from public.booking_units u
where t.unit_id = u.id and t.purpose = 'pack' and t.state = 'active' and u.pickup_at is not null and t.trip_at is distinct from u.pickup_at;
update public.unit_trips t set trip_at = u.delivery_at
from public.booking_units u
where t.unit_id = u.id and t.purpose = 'deliver' and t.state = 'active' and u.delivery_at is not null and t.trip_at is distinct from u.delivery_at;

-- b. Booking: ngày đóng chung = ngày đóng sớm nhất của xe chưa huỷ.
update public.bookings b set transport_at = m.pack_at
from (select booking_id, min(pickup_at) as pack_at from public.booking_units
      where status <> 'Cancelled' and pickup_at is not null group by booking_id) m
where m.booking_id = b.id and b.transport_at is distinct from m.pack_at;

-- c. Cont Brotex: tài xế / SĐT / biển số theo lần điều xe đang thực hiện mới nhất.
update public.booking_units u set driver_name = t.driver_name, driver_phone = t.driver_phone, truck_plate = t.truck_plate
from (select distinct on (unit_id) unit_id, driver_name, driver_phone, truck_plate from public.unit_trips
      where state = 'active' order by unit_id, trip_no desc) t
where t.unit_id = u.id and (u.driver_name, u.driver_phone, u.truck_plate) is distinct from (t.driver_name, t.driver_phone, t.truck_plate);

-- d. Nhắc việc chưa xong lấy hạn từ giờ booking / xe.
update public.reminders r
   set remind_at = case when r.remind_at is not null and r.due_at is not null then r.remind_at + (b.transport_at - r.due_at) else r.remind_at end,
       due_at = b.transport_at
  from public.bookings b
 where r.status = 'open' and r.source = 'booking_transport' and r.booking_id = b.id
   and b.transport_at is not null and r.due_at is distinct from b.transport_at;
update public.reminders r
   set remind_at = case when r.remind_at is not null and r.due_at is not null
                        then r.remind_at + ((case r.source when 'unit_pickup' then u.pickup_at else u.delivery_at end) - r.due_at) else r.remind_at end,
       due_at = case r.source when 'unit_pickup' then u.pickup_at else u.delivery_at end
  from public.booking_units u
 where r.status = 'open' and r.source in ('unit_pickup', 'unit_delivery') and r.unit_id = u.id
   and (case r.source when 'unit_pickup' then u.pickup_at else u.delivery_at end) is not null
   and r.due_at is distinct from (case r.source when 'unit_pickup' then u.pickup_at else u.delivery_at end);

-- e. Tên chép theo Danh mục (chỉ khi khác chữ; khác hoa / thường thì để nguyên).
update public.bookings b set customer_name = c.name from public.customers c
 where b.customer_id = c.id and lower(btrim(b.customer_name)) <> lower(btrim(c.name));
update public.bookings b set supplier_name = c.name from public.suppliers c
 where b.supplier_id = c.id and lower(btrim(coalesce(b.supplier_name, ''))) <> lower(btrim(c.name));
update public.bookings b set pickup_location = c.name from public.locations c
 where b.pickup_location_id = c.id and lower(btrim(coalesce(b.pickup_location, ''))) <> lower(btrim(c.name));
update public.bookings b set delivery_location = c.name from public.locations c
 where b.delivery_location_id = c.id and lower(btrim(coalesce(b.delivery_location, ''))) <> lower(btrim(c.name));
update public.bookings b set vehicle_type = c.name from public.vehicle_types c
 where b.vehicle_type_id = c.id and lower(btrim(coalesce(b.vehicle_type, ''))) <> lower(btrim(c.name));
update public.booking_units b set vehicle_type = c.name from public.vehicle_types c
 where b.vehicle_type_id = c.id and lower(btrim(coalesce(b.vehicle_type, ''))) <> lower(btrim(c.name));

commit;
