-- RÀ SOÁT ĐỒNG BỘ DỮ LIỆU (Dang 22/12/2026). CHỈ ĐỌC, không sửa gì. Chạy trên database đang dùng (sau 0020).
-- Mỗi dòng là một quy tắc "cùng một thông tin ở nhiều chỗ phải khớp nhau". PASS = khớp hết; FAIL = có chỗ lệch, cột cuối ghi
-- số chỗ lệch và tối đa 10 mã booking để mở ra xem.
with
bad as (
  -- 1. Ngày đóng chung của booking = ngày đóng kế hoạch sớm nhất của xe chưa huỷ (0019)
  select '01. Ngày đóng chung của booking = ngày đóng sớm nhất của xe' k, b.booking_code c
  from public.bookings b join (select booking_id, min(pickup_at) m from public.booking_units
                               where status <> 'Cancelled' and pickup_at is not null group by booking_id) x on x.booking_id = b.id
  where b.transport_at is distinct from x.m
  union all
  -- 2. Ngày kế hoạch của cont = ngày lần điều xe đang thực hiện mới nhất (0019)
  select '02. Ngày đóng / giao của cont = lần điều xe đang thực hiện', b.booking_code
  from public.unit_trips t join public.booking_units u on u.id = t.unit_id join public.bookings b on b.id = t.booking_id
  where t.state = 'active'
    and t.trip_no = (select max(trip_no) from public.unit_trips z where z.unit_id = t.unit_id and z.purpose = t.purpose and z.state = 'active')
    and t.trip_at is distinct from (case t.purpose when 'pack' then u.pickup_at else u.delivery_at end)
  union all
  -- 3. Tài xế / SĐT / biển số của cont = lần điều xe đang thực hiện mới nhất (0019)
  select '03. Tài xế / SĐT / biển số của cont = lần điều xe', b.booking_code
  from public.booking_units u
  join (select distinct on (unit_id) * from public.unit_trips where state = 'active' order by unit_id, trip_no desc) t on t.unit_id = u.id
  join public.bookings b on b.id = u.booking_id
  where (u.driver_name, u.driver_phone, u.truck_plate) is distinct from (t.driver_name, t.driver_phone, t.truck_plate)
  union all
  -- 4. Nhắc việc chưa xong lấy hạn từ giờ booking / xe = giờ hiện tại (0019)
  select '04. Hạn nhắc việc = giờ booking / xe đang có', b.booking_code
  from public.reminders r left join public.bookings b on b.id = r.booking_id left join public.booking_units u on u.id = r.unit_id
  where r.status = 'open' and r.source in ('booking_transport', 'unit_pickup', 'unit_delivery')
    and (case r.source when 'booking_transport' then b.transport_at when 'unit_pickup' then u.pickup_at else u.delivery_at end) is not null
    and r.due_at is distinct from (case r.source when 'booking_transport' then b.transport_at when 'unit_pickup' then u.pickup_at else u.delivery_at end)
  union all
  -- 5. Tên khách / nhà vận tải / địa điểm / loại xe = Danh mục (0019)
  select '05. Tên khách / NVT / địa điểm / loại xe = Danh mục', b.booking_code
  from public.bookings b
  left join public.customers c on c.id = b.customer_id left join public.suppliers s on s.id = b.supplier_id
  left join public.locations p on p.id = b.pickup_location_id left join public.locations d on d.id = b.delivery_location_id
  left join public.vehicle_types v on v.id = b.vehicle_type_id
  where (c.id is not null and lower(btrim(b.customer_name)) <> lower(btrim(c.name)))
     or (s.id is not null and lower(btrim(coalesce(b.supplier_name, ''))) <> lower(btrim(s.name)))
     or (p.id is not null and lower(btrim(coalesce(b.pickup_location, ''))) <> lower(btrim(p.name)))
     or (d.id is not null and lower(btrim(coalesce(b.delivery_location, ''))) <> lower(btrim(d.name)))
     or (v.id is not null and lower(btrim(coalesce(b.vehicle_type, ''))) <> lower(btrim(v.name)))
  union all
  select '05. Tên khách / NVT / địa điểm / loại xe = Danh mục', b.booking_code
  from public.booking_units u join public.vehicle_types v on v.id = u.vehicle_type_id join public.bookings b on b.id = u.booking_id
  where lower(btrim(coalesce(u.vehicle_type, ''))) <> lower(btrim(v.name))
  union all
  -- 6. Trạng thái booking theo xe (0020)
  select '06. Trạng thái booking = theo các xe', b.booking_code
  from public.bookings b
  where public.auto_booking_status(b.id) is not null and public.auto_booking_status(b.id) is distinct from b.status
  union all
  -- 7. Xe có giai đoạn: trạng thái xe khớp giai đoạn (Đã giao hàng ↔ Đã giao / Hoàn tất; Đang giao hàng ↔ Đang vận chuyển)
  select '07. Trạng thái xe = giai đoạn trên thẻ xe', b.booking_code
  from public.booking_units u join public.bookings b on b.id = u.booking_id
  where u.cont_stage is not null and u.status <> 'Cancelled'
    and ((u.cont_stage = 'delivered') <> (u.status in ('Delivered', 'Completed'))
         or (u.cont_stage = 'waiting_delivery') <> (u.status = 'In Transit'))
  union all
  -- 8. Giai đoạn đã đóng trở đi có giờ đóng thực tế; Đã giao hàng có giờ giao thực tế; chưa đóng thì chưa có giờ thực tế
  select '08. Giờ thực tế khớp giai đoạn (đã đóng / đã giao)', b.booking_code
  from public.booking_units u join public.bookings b on b.id = u.booking_id
  where u.cont_stage is not null and u.status <> 'Cancelled'
    and ((u.cont_stage <> 'waiting_pack') <> (u.packed_at is not null)
         or (u.cont_stage = 'delivered') <> (u.delivered_at is not null))
  union all
  -- 9. Số lượng xe của booking không ít hơn số xe đã nhập (nhiều hơn = còn xe chưa nhập, được phép)
  select '09. Số lượng xe của booking không ít hơn số xe đã nhập', b.booking_code
  from public.bookings b join (select booking_id, count(*) n from public.booking_units group by booking_id) x on x.booking_id = b.id
  where b.unit_count < x.n
  union all
  -- 10. Phí cảng: cont thuộc đúng booking
  select '10. Phí cảng: cont thuộc đúng booking', b.booking_code
  from public.port_fees f join public.booking_units u on u.id = f.unit_id join public.bookings b on b.id = f.booking_id
  where u.booking_id <> f.booking_id
  union all
  -- 11. Booking huỷ thì mọi xe cũng huỷ
  select '11. Booking huỷ chuyến thì các xe cũng huỷ', b.booking_code
  from public.bookings b where b.status = 'Cancelled'
    and exists (select 1 from public.booking_units u where u.booking_id = b.id and u.status <> 'Cancelled')
),
rules(k) as (values
  ('01. Ngày đóng chung của booking = ngày đóng sớm nhất của xe'), ('02. Ngày đóng / giao của cont = lần điều xe đang thực hiện'),
  ('03. Tài xế / SĐT / biển số của cont = lần điều xe'), ('04. Hạn nhắc việc = giờ booking / xe đang có'),
  ('05. Tên khách / NVT / địa điểm / loại xe = Danh mục'), ('06. Trạng thái booking = theo các xe'),
  ('07. Trạng thái xe = giai đoạn trên thẻ xe'), ('08. Giờ thực tế khớp giai đoạn (đã đóng / đã giao)'),
  ('09. Số lượng xe của booking không ít hơn số xe đã nhập'), ('10. Phí cảng: cont thuộc đúng booking'),
  ('11. Booking huỷ chuyến thì các xe cũng huỷ'))
select '00. Project đang mở' as "Quy tắc", 'INFO' as "Kết quả",
       current_database() || ' · ' || (select count(*) from public.bookings)::text || ' booking · ' ||
       (select count(*) from public.booking_units)::text || ' xe' as "Chi tiết"
union all
select r.k, case when count(x.c) = 0 then 'PASS' else 'FAIL' end,
       case when count(x.c) = 0 then '' else count(x.c)::text || ' chỗ: ' ||
            array_to_string((array_agg(distinct x.c))[1:10], ', ') end
from rules r left join bad x on x.k = r.k
group by r.k
order by 1;
