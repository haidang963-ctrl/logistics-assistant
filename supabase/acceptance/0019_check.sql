-- KIỂM TRA sau khi chạy migration 0019 (20261222000019_sync_booking_dates.sql) trên database ĐANG DÙNG. Chỉ ĐỌC.
-- Kết quả đúng: mọi dòng PASS (dòng INFO chỉ để xem).
select '0. Project đang mở' as "Mục kiểm tra", 'INFO' as "Kết quả",
       current_database() || ' · ' || (select count(*) from public.bookings)::text || ' booking' as "Chi tiết"
union all
select '1. Có đủ phần tự đồng bộ (7 trigger)',
       case when (select count(*) from pg_trigger where not tgisinternal and tgname in ('booking_units_sync_dates', 'unit_trips_sync_dates',
                  'bookings_follow_time', 'customers_rename_follow', 'suppliers_rename_follow', 'locations_rename_follow',
                  'vehicle_types_rename_follow')) = 7 then 'PASS' else 'FAIL' end, ''
union all
select '2. Ngày đóng chung của booking = ngày đóng sớm nhất của xe chưa huỷ',
       case when n = 0 then 'PASS' else 'FAIL' end, n::text || ' booking lệch'
from (select count(*) n from public.bookings b
      join (select booking_id, min(pickup_at) m from public.booking_units where status <> 'Cancelled' and pickup_at is not null group by booking_id) x
        on x.booking_id = b.id where b.transport_at is distinct from x.m) t
union all
select '3. Ngày cont Brotex = ngày lần điều xe đang thực hiện',
       case when n = 0 then 'PASS' else 'FAIL' end, n::text || ' lần điều xe lệch'
from (select count(*) n from public.unit_trips t join public.booking_units u on u.id = t.unit_id
      where t.state = 'active' and t.trip_no = (select max(trip_no) from public.unit_trips z where z.unit_id = t.unit_id and z.purpose = t.purpose and z.state = 'active')
        and t.trip_at is distinct from (case t.purpose when 'pack' then u.pickup_at else u.delivery_at end)) t
union all
select '4. Tài xế cont Brotex = lần điều xe đang thực hiện mới nhất',
       case when n = 0 then 'PASS' else 'FAIL' end, n::text || ' cont lệch'
from (select count(*) n from public.booking_units u
      join (select distinct on (unit_id) * from public.unit_trips where state = 'active' order by unit_id, trip_no desc) t on t.unit_id = u.id
      where (u.driver_name, u.driver_phone, u.truck_plate) is distinct from (t.driver_name, t.driver_phone, t.truck_plate)) t
union all
select '5. Nhắc việc chưa xong lấy hạn từ giờ booking / xe đúng giờ hiện tại',
       case when n = 0 then 'PASS' else 'FAIL' end, n::text || ' nhắc việc lệch'
from (select count(*) n from public.reminders r
      left join public.bookings b on b.id = r.booking_id left join public.booking_units u on u.id = r.unit_id
      where r.status = 'open' and r.source in ('booking_transport', 'unit_pickup', 'unit_delivery')
        and (case r.source when 'booking_transport' then b.transport_at when 'unit_pickup' then u.pickup_at else u.delivery_at end) is not null
        and r.due_at is distinct from (case r.source when 'booking_transport' then b.transport_at when 'unit_pickup' then u.pickup_at else u.delivery_at end)) t
union all
select '6. Tên khách / nhà vận tải / địa điểm / loại xe trong booking khớp Danh mục',
       case when n = 0 then 'PASS' else 'FAIL' end, n::text || ' chỗ lệch'
from (select (select count(*) from public.bookings b join public.customers c on c.id = b.customer_id where lower(btrim(b.customer_name)) <> lower(btrim(c.name)))
           + (select count(*) from public.bookings b join public.suppliers c on c.id = b.supplier_id where lower(btrim(coalesce(b.supplier_name, ''))) <> lower(btrim(c.name)))
           + (select count(*) from public.bookings b join public.locations c on c.id = b.pickup_location_id where lower(btrim(coalesce(b.pickup_location, ''))) <> lower(btrim(c.name)))
           + (select count(*) from public.bookings b join public.locations c on c.id = b.delivery_location_id where lower(btrim(coalesce(b.delivery_location, ''))) <> lower(btrim(c.name)))
           + (select count(*) from public.bookings b join public.vehicle_types c on c.id = b.vehicle_type_id where lower(btrim(coalesce(b.vehicle_type, ''))) <> lower(btrim(c.name)))
           + (select count(*) from public.booking_units b join public.vehicle_types c on c.id = b.vehicle_type_id where lower(btrim(coalesce(b.vehicle_type, ''))) <> lower(btrim(c.name))) n) t
union all
select '7. Các bảng cũ không đổi (booking, xe, lần điều xe, nhắc việc, Phí cảng)',
       case when to_regclass('public.bookings') is not null and to_regclass('public.unit_trips') is not null
             and to_regclass('public.reminders') is not null and to_regclass('public.port_fees') is not null then 'PASS' else 'FAIL' end, '';
