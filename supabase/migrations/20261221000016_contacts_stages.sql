-- =====================================================================
-- 0016 (Dang duyệt 21/12/2026):
--  1. Nhà vận tải: Tên công ty, Người liên hệ, SĐT người liên hệ (giống Khách hàng, migration 0010).
--  2. Địa điểm: Người liên hệ, SĐT, Vị trí (link bản đồ).
--  3. Giai đoạn xe / cont cho MỌI booking (trước chỉ Brotex nội địa) + giai đoạn mới "Chờ kiểm hoá":
--     Chờ đóng hàng · Đã đóng hàng · Chờ kiểm hoá · Đang neo chờ CO · Đang giao hàng · Đã giao hàng
--     (kiểm hoá và neo chờ CO là tuỳ chọn). Lần điều xe (unit_trips) vẫn chỉ cho Brotex.
--     set_unit_stage giữ trạng thái xe khớp giai đoạn (Đang giao hàng -> Đang vận chuyển, Đã giao hàng -> Đã giao).
-- * Chỉ thêm cột tuỳ chọn; không đổi / xoá dữ liệu cũ.
-- Rollback: supabase/rollback/20261221000016_contacts_stages_down.sql
-- =====================================================================

begin;

-- ---------- 1. Nhà vận tải ------------------------------------------------------------
alter table public.suppliers
  add column company_name text constraint suppliers_company_name_len check (company_name is null or char_length(company_name) <= 200),
  add column contact_name text constraint suppliers_contact_name_len check (contact_name is null or char_length(contact_name) <= 100),
  add column contact_phone text constraint suppliers_contact_phone_len check (contact_phone is null or char_length(contact_phone) <= 30);
comment on column public.suppliers.company_name is 'Tên công ty đầy đủ (tên ngắn dùng trong booking là cột name)';
comment on column public.suppliers.contact_name is 'Người liên hệ';
comment on column public.suppliers.contact_phone is 'SĐT người liên hệ';

-- ---------- 2. Địa điểm ---------------------------------------------------------------
alter table public.locations
  add column contact_name text constraint locations_contact_name_len check (contact_name is null or char_length(contact_name) <= 100),
  add column contact_phone text constraint locations_contact_phone_len check (contact_phone is null or char_length(contact_phone) <= 30),
  add column map_url text constraint locations_map_url_ok
    check (map_url is null or (char_length(map_url) <= 500 and map_url ~* '^https?://[^[:space:]]+$'));
comment on column public.locations.contact_name is 'Người liên hệ tại địa điểm';
comment on column public.locations.contact_phone is 'SĐT người liên hệ tại địa điểm';
comment on column public.locations.map_url is 'Vị trí: link bản đồ (Google Maps…)';

-- ---------- 2b. Khách hàng: vị trí (link bản đồ) -------------------------------------
alter table public.customers
  add column map_url text constraint customers_map_url_ok
    check (map_url is null or (char_length(map_url) <= 500 and map_url ~* '^https?://[^[:space:]]+$'));
comment on column public.customers.map_url is 'Vị trí khách hàng: link bản đồ (Google Maps…)';

-- ---------- 3. Giai đoạn cho mọi xe / cont --------------------------------------------
alter table public.booking_units drop constraint booking_units_cont_stage_check;
alter table public.booking_units add constraint booking_units_cont_stage_check
  check (cont_stage in ('waiting_pack', 'packed', 'waiting_inspection', 'waiting_co', 'waiting_delivery', 'delivered'));

-- Before 0016 only Brotex Domestic bookings could carry a stage.
drop trigger booking_units_brotex_check on public.booking_units;
drop function public.booking_units_brotex_check();

-- Stage + times, version-checked; the vehicle status follows the stage.
create or replace function public.set_unit_stage(p_unit uuid, p_version integer, p_stage text,
  p_packed_at timestamptz default null, p_delivered_at timestamptz default null) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare u booking_units; v_packed timestamptz; v_delivered timestamptz; v_status text;
begin
  select * into u from booking_units where id = p_unit;
  if not found or not public.can_edit(u.org_id) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;
  if p_stage is null or p_stage not in ('waiting_pack', 'packed', 'waiting_inspection', 'waiting_co', 'waiting_delivery', 'delivered') then
    raise exception 'Giai đoạn không hợp lệ.' using errcode = '22023';
  end if;
  if u.status = 'Cancelled' then
    raise exception 'Xe / cont đã huỷ, không đổi giai đoạn được.' using errcode = '23514';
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
  v_status := case
    when p_stage = 'delivered' then case when u.status = 'Completed' then u.status else 'Delivered' end
    when p_stage = 'waiting_delivery' then 'In Transit'
    when u.status in ('In Transit', 'Delivered', 'Completed')
      then case when u.driver_name is not null or u.truck_plate is not null then 'Dispatched' else 'Confirmed' end
    else u.status end;
  update booking_units set cont_stage = p_stage, packed_at = v_packed, delivered_at = v_delivered, status = v_status
  where id = p_unit and version = p_version returning * into u;
  if not found then
    raise exception 'CONFLICT: Đã có người thay đổi xe / cont này, vui lòng tải lại.' using errcode = 'PT409';
  end if;
  return to_jsonb(u);
end $$;
revoke execute on function public.set_unit_stage(uuid, integer, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.set_unit_stage(uuid, integer, text, timestamptz, timestamptz) to authenticated;

commit;
