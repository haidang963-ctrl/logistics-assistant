-- XEM TRƯỚC migration 0019 (đồng bộ ngày, tài xế, nhắc việc, tên Danh mục) và 0020 (trạng thái booking theo xe). CHỈ ĐỌC, không sửa gì.
-- Chạy TRƯỚC khi chạy 0019 để biết những dòng nào sẽ được sửa cho khớp. Mỗi dòng: booking, chỗ sửa, giá trị đang có -> giá trị mới.
-- Không ra dòng nào (trừ dòng 0) = dữ liệu đang khớp, 0019 / 0020 chỉ thêm phần tự đồng bộ cho sau này.
with
pk as (  -- lần điều xe đang thực hiện mới nhất theo cont và mục đích
  select distinct on (unit_id, purpose) * from public.unit_trips where state = 'active' order by unit_id, purpose, trip_no desc),
-- a. ngày của cont Brotex sau khi khớp với lần điều xe (bên sửa sau cùng thắng)
ua as (
  select u.id, u.booking_id, u.status, u.pickup_at old_pick, u.delivery_at old_del,
         case when p.id is not null and u.pickup_at is distinct from p.trip_at and (u.pickup_at is null or p.updated_at > u.updated_at)
              then p.trip_at else u.pickup_at end new_pick,
         case when d.id is not null and u.delivery_at is distinct from d.trip_at and (u.delivery_at is null or d.updated_at > u.updated_at)
              then d.trip_at else u.delivery_at end new_del,
         p.trip_at pack_trip, d.trip_at del_trip
  from public.booking_units u
  left join pk p on p.unit_id = u.id and p.purpose = 'pack'
  left join pk d on d.unit_id = u.id and d.purpose = 'deliver')
select '0. Project đang mở' as "Mục", '' as "Booking", '' as "Xe / cont", '' as "Đang có", current_database() || ' · ' ||
       (select count(*) from public.bookings)::text || ' booking' as "Sẽ thành"
union all
select 'a. Ngày đóng của cont (theo lần điều xe)', b.booking_code, coalesce(u.container_no, 'Xe ' || u.seq),
       to_char(x.old_pick at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI'), to_char(x.new_pick at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI')
from ua x join public.booking_units u on u.id = x.id join public.bookings b on b.id = x.booking_id
where x.new_pick is distinct from x.old_pick
union all
select 'a. Ngày giao của cont (theo lần điều xe)', b.booking_code, coalesce(u.container_no, 'Xe ' || u.seq),
       to_char(x.old_del at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI'), to_char(x.new_del at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI')
from ua x join public.booking_units u on u.id = x.id join public.bookings b on b.id = x.booking_id
where x.new_del is distinct from x.old_del
union all
select 'a. Ngày của lần điều xe (theo cont)', b.booking_code, coalesce(u.container_no, 'Xe ' || u.seq) || ' · ' ||
       case t.purpose when 'pack' then 'đóng' else 'giao' end,
       to_char(t.trip_at at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI'),
       to_char((case t.purpose when 'pack' then x.new_pick else x.new_del end) at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI')
from pk t join ua x on x.id = t.unit_id join public.booking_units u on u.id = t.unit_id join public.bookings b on b.id = t.booking_id
where (case t.purpose when 'pack' then x.new_pick else x.new_del end) is not null
  and t.trip_at is distinct from (case t.purpose when 'pack' then x.new_pick else x.new_del end)
union all
select 'b. Ngày đóng chung của booking (= sớm nhất của xe)', b.booking_code, '',
       to_char(b.transport_at at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI'), to_char(m.pack_at at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI')
from public.bookings b join (select booking_id, min(new_pick) pack_at from ua where status <> 'Cancelled' and new_pick is not null group by booking_id) m
  on m.booking_id = b.id
where b.transport_at is distinct from m.pack_at
union all
select 'c. Tài xế của cont (theo lần điều xe)', b.booking_code, coalesce(u.container_no, 'Xe ' || u.seq),
       concat_ws(' · ', u.driver_name, u.driver_phone, u.truck_plate), concat_ws(' · ', t.driver_name, t.driver_phone, t.truck_plate)
from public.booking_units u
join (select distinct on (unit_id) * from public.unit_trips where state = 'active' order by unit_id, trip_no desc) t on t.unit_id = u.id
join public.bookings b on b.id = u.booking_id
where (u.driver_name, u.driver_phone, u.truck_plate) is distinct from (t.driver_name, t.driver_phone, t.truck_plate)
union all
select 'd. Hạn nhắc việc (theo giờ booking / xe)', b.booking_code, r.title,
       to_char(r.due_at at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI'), to_char(n.at at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI')
from public.reminders r
join lateral (select case r.source
                when 'booking_transport' then coalesce((select min(x.new_pick) from ua x where x.booking_id = r.booking_id and x.status <> 'Cancelled'),
                                                       (select transport_at from public.bookings where id = r.booking_id))
                when 'unit_pickup' then (select x.new_pick from ua x where x.id = r.unit_id)
                when 'unit_delivery' then (select x.new_del from ua x where x.id = r.unit_id) end at) n on true
left join public.bookings b on b.id = r.booking_id
where r.status = 'open' and r.source in ('booking_transport', 'unit_pickup', 'unit_delivery') and n.at is not null and r.due_at is distinct from n.at
union all
select 'e. Tên khách (theo Danh mục)', b.booking_code, '', b.customer_name, c.name
from public.bookings b join public.customers c on c.id = b.customer_id where lower(btrim(b.customer_name)) <> lower(btrim(c.name))
union all
select 'e. Tên nhà vận tải (theo Danh mục)', b.booking_code, '', b.supplier_name, c.name
from public.bookings b join public.suppliers c on c.id = b.supplier_id where lower(btrim(coalesce(b.supplier_name, ''))) <> lower(btrim(c.name))
union all
select 'e. Nơi lấy hàng (theo Danh mục)', b.booking_code, '', b.pickup_location, c.name
from public.bookings b join public.locations c on c.id = b.pickup_location_id where lower(btrim(coalesce(b.pickup_location, ''))) <> lower(btrim(c.name))
union all
select 'e. Nơi giao hàng (theo Danh mục)', b.booking_code, '', b.delivery_location, c.name
from public.bookings b join public.locations c on c.id = b.delivery_location_id where lower(btrim(coalesce(b.delivery_location, ''))) <> lower(btrim(c.name))
union all
select 'e. Loại xe của booking (theo Danh mục)', b.booking_code, '', b.vehicle_type, c.name
from public.bookings b join public.vehicle_types c on c.id = b.vehicle_type_id where lower(btrim(coalesce(b.vehicle_type, ''))) <> lower(btrim(c.name))
union all
select 'e. Loại xe của xe (theo Danh mục)', b.booking_code, 'Xe ' || u.seq, u.vehicle_type, c.name
from public.booking_units u join public.vehicle_types c on c.id = u.vehicle_type_id join public.bookings b on b.id = u.booking_id
where lower(btrim(coalesce(u.vehicle_type, ''))) <> lower(btrim(c.name))
union all
select 'f. Trạng thái booking (theo xe, 0020)', b.booking_code, '', case b.status when 'New' then 'Mới' when 'Pending' then 'Chờ xử lý' when 'Confirmed' then 'Đã xác nhận' when 'Dispatched' then 'Đã điều xe'
         when 'In Transit' then 'Đang vận chuyển' when 'Delivered' then 'Đã giao' when 'Completed' then 'Hoàn tất' when 'Cancelled' then 'Huỷ chuyến' else b.status end, case s.v when 'New' then 'Mới' when 'Pending' then 'Chờ xử lý' when 'Confirmed' then 'Đã xác nhận' when 'Dispatched' then 'Đã điều xe'
         when 'In Transit' then 'Đang vận chuyển' when 'Delivered' then 'Đã giao' when 'Completed' then 'Hoàn tất' when 'Cancelled' then 'Huỷ chuyến' else s.v end
from public.bookings b
cross join lateral (
  select case
    when b.status = 'Cancelled' or count(*) = 0 then null
    when count(*) filter (where u.status <> 'Cancelled') = 0 then 'Cancelled'
    when count(*) filter (where u.status <> 'Cancelled' and (array_position(array['New','Pending','Confirmed','Dispatched','In Transit','Delivered','Completed'], u.status) - 1) >= 5) = count(*) filter (where u.status <> 'Cancelled')
      then case when (array_position(array['New','Pending','Confirmed','Dispatched','In Transit','Delivered','Completed'], b.status) - 1) >= 5 then null else 'Delivered' end
    when (array_position(array['New','Pending','Confirmed','Dispatched','In Transit','Delivered','Completed'], b.status) - 1) < 5 then null
    else (select u2.status from public.booking_units u2 where u2.booking_id = b.id and u2.status <> 'Cancelled'
          order by (array_position(array['New','Pending','Confirmed','Dispatched','In Transit','Delivered','Completed'], u2.status) - 1) limit 1) end v
  from public.booking_units u where u.booking_id = b.id) s
where s.v is not null and s.v is distinct from b.status
order by 1, 2, 3;
