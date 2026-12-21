-- Rollback of 20261221000016_contacts_stages.sql. Puts back the 0005 stage rules and drops the new contact columns.
-- NOTE: removes Nhà vận tải company / contact, Địa điểm contact / map link. "Chờ kiểm hoá" becomes "Đã đóng hàng".
-- Stages already saved on ordinary (non-Brotex) vehicles are kept (the old app does not show them).
begin;
update public.booking_units set cont_stage = 'packed' where cont_stage = 'waiting_inspection';
alter table public.booking_units drop constraint booking_units_cont_stage_check;
alter table public.booking_units add constraint booking_units_cont_stage_check
  check (cont_stage in ('waiting_pack', 'packed', 'waiting_co', 'waiting_delivery', 'delivered'));

-- 0005: only Brotex Domestic bookings may carry a container stage.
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
revoke execute on function public.booking_units_brotex_check() from public, anon, authenticated;

-- 0005 version of set_unit_stage
create or replace function public.set_unit_stage(p_unit uuid, p_version integer, p_stage text,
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
revoke execute on function public.set_unit_stage(uuid, integer, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.set_unit_stage(uuid, integer, text, timestamptz, timestamptz) to authenticated;

alter table public.customers drop column if exists map_url;
alter table public.locations drop column if exists map_url, drop column if exists contact_phone, drop column if exists contact_name;
alter table public.suppliers drop column if exists contact_phone, drop column if exists contact_name, drop column if exists company_name;
commit;
