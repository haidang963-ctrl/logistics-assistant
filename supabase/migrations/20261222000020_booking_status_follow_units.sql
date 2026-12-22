-- Migration 0020 (Dang 22/12/2026 "Làm luôn 0020"): trạng thái booking tự cập nhật theo xe NGAY TRONG DATABASE.
-- Trước đây quy tắc này (src/lib/status.ts autoBookingStatus) chỉ chạy khi người có quyền sửa mở trang booking,
-- nên danh sách có thể còn "Chưa giao" dù mọi xe đã giao. Quy tắc giữ y như cũ:
--   * Booking đã huỷ (tay) thì giữ nguyên.
--   * Mọi xe huỷ                         -> booking Huỷ chuyến (Cancelled).
--   * Mọi xe còn chạy đã giao / hoàn tất  -> booking Đã giao (Delivered) (đang Đã giao / Hoàn tất thì giữ).
--   * Booking đang Đã giao / Hoàn tất mà còn xe chưa giao -> về giai đoạn của xe chậm nhất.
--   * Còn lại giữ nguyên.
-- Chạy mỗi khi thêm / xoá / đổi trạng thái xe. Sửa một lần các booking đang lệch (xem trước: acceptance/0019_0020_xem_truoc.sql mục f).
-- Mọi thay đổi ghi lịch sử (audit_logs) và tăng version như sửa tay. Rollback gỡ phần tự cập nhật; trạng thái đã sửa giữ nguyên.

begin;

create function public.booking_flow_rank(p_status text) returns integer
language sql immutable set search_path = public as $$
  select array_position(array['New','Pending','Confirmed','Dispatched','In Transit','Delivered','Completed'], p_status) - 1
$$;
revoke execute on function public.booking_flow_rank(text) from public, anon;
grant execute on function public.booking_flow_rank(text) to authenticated;

-- Trạng thái booking nên có theo xe; null = không cần đổi. Giống autoBookingStatus trong src/lib/status.ts.
create function public.auto_booking_status(p_booking uuid) returns text
language plpgsql stable security invoker set search_path = public as $$
declare v_cur text; n_all int; n_active int; n_done int; v_stage text;
begin
  select status into v_cur from public.bookings where id = p_booking;
  if v_cur is null or v_cur = 'Cancelled' then return null; end if;
  select count(*), count(*) filter (where status <> 'Cancelled'),
         count(*) filter (where status <> 'Cancelled' and public.booking_flow_rank(status) >= 5)
    into n_all, n_active, n_done
    from public.booking_units where booking_id = p_booking;
  if n_all = 0 then return null; end if;
  if n_active = 0 then return 'Cancelled'; end if;
  if n_done = n_active then
    return case when public.booking_flow_rank(v_cur) >= 5 then null else 'Delivered' end;
  end if;
  if public.booking_flow_rank(v_cur) < 5 then return null; end if;
  select status into v_stage from public.booking_units
   where booking_id = p_booking and status <> 'Cancelled' order by public.booking_flow_rank(status) limit 1;
  return v_stage;
end $$;
revoke execute on function public.auto_booking_status(uuid) from public, anon;
grant execute on function public.auto_booking_status(uuid) to authenticated;

create function public.sync_booking_status(p_booking uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if p_booking is null then return; end if;
  v := public.auto_booking_status(p_booking);
  if v is not null then
    update public.bookings set status = v where id = p_booking and status is distinct from v;
  end if;
end $$;
revoke execute on function public.sync_booking_status(uuid) from public, anon, authenticated;

create function public.booking_units_sync_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'DELETE' then perform public.sync_booking_status(new.booking_id); end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.booking_id is distinct from new.booking_id) then
    perform public.sync_booking_status(old.booking_id);
  end if;
  return null;
end $$;
revoke execute on function public.booking_units_sync_status() from public, anon, authenticated;
create trigger booking_units_sync_status after insert or delete or update of status, booking_id on public.booking_units
for each row execute function public.booking_units_sync_status();

-- Sửa một lần các booking đang lệch
update public.bookings b set status = x.v
  from (select id, public.auto_booking_status(id) v from public.bookings) x
 where x.id = b.id and x.v is not null and b.status is distinct from x.v;

commit;
