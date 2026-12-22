-- Migration 0021 (Dang duyệt 22/12/2026 "Duyệt mẫu, sửa app", mẫu docs/mock/laptop-moi): dữ liệu cho màn hình booking mới trên laptop.
--   1. Từng xe / cont: tick Xin CO, Kiểm dịch (cạnh Kiểm hoá đã có) + mốc riêng từng xe: giờ cắt máng, hạn trả rỗng, hạn lệnh.
--   2. Mốc riêng từng xe luôn khớp với mốc chung của booking (điện thoại, Lịch, nhắc việc vẫn dùng mốc chung):
--      * mốc chung = mốc SỚM NHẤT của các xe chưa huỷ (nhắc việc tự động của booking chạy như cũ);
--      * xe có mốc TRỄ hơn mốc chung thì có thêm nhắc việc riêng của xe đó, để không sót (vd xe 1 trả rỗng 28/12, xe 2 trả 30/12);
--      * đổi mốc chung trên điện thoại -> các xe đang theo mốc chung đổi theo; xe có mốc riêng khác thì giữ.
--   3. Loại hình "Khác" + ô gõ tay (transport_type = 'Other', transport_type_other).
--   4. Phí & cược: thêm loại Phí nâng hạ (lift), Cược cont (cont_deposit), Phí phát sinh (extra). Cược cont có Đang giữ / Đã hoàn như cược sửa chữa.
-- Dữ liệu cũ: chép mốc chung của booking xuống các xe chưa huỷ; cont Brotex chưa giao được tick sẵn Xin CO. Không xoá gì.
-- Rollback: supabase/rollback/20261222000021_laptop_booking_board_down.sql

begin;

-- ---------- 1. Cột mới của xe / cont ----------
alter table public.booking_units
  add column need_co         boolean not null default false,
  add column need_quarantine boolean not null default false,
  add column cutoff_at       timestamptz,
  add column empty_return_at timestamptz,
  add column order_expiry_at timestamptz;
comment on column public.booking_units.need_co is 'Xin CO: có thêm bước Neo chờ CO';
comment on column public.booking_units.need_quarantine is 'Kiểm dịch';
comment on column public.booking_units.cutoff_at is 'Giờ cắt máng của xe / cont';
comment on column public.booking_units.empty_return_at is 'Hạn trả rỗng của cont';
comment on column public.booking_units.order_expiry_at is 'Hạn lệnh của cont';

-- ---------- 2. Loại hình Khác ----------
alter table public.bookings drop constraint bookings_transport_type_check;
alter table public.bookings add constraint bookings_transport_type_check
  check (transport_type in ('Import', 'Export', 'Domestic', 'Other'));
alter table public.bookings add column transport_type_other text
  constraint bookings_transport_type_other_len check (transport_type_other is null or char_length(transport_type_other) <= 60);
comment on column public.bookings.transport_type_other is 'Tên loại hình gõ tay khi transport_type = Other';

-- ---------- 3. Loại phí mới ----------
alter table public.port_fees drop constraint port_fees_fee_kind_check;
alter table public.port_fees add constraint port_fees_fee_kind_check
  check (fee_kind in ('import_delivery', 'lift', 'cont_deposit', 'repair_deposit', 'repair_fee', 'extra', 'other'));

create or replace function public.port_fees_before_write() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.org_id := old.org_id; new.booking_id := old.booking_id; new.created_at := old.created_at; new.created_by := old.created_by;
  end if;
  if not exists (select 1 from bookings b where b.id = new.booking_id and b.org_id = new.org_id) then
    raise exception 'Booking không thuộc tổ chức này' using errcode = '23514';
  end if;
  if new.unit_id is not null and not exists (select 1 from booking_units u where u.id = new.unit_id and u.booking_id = new.booking_id) then
    raise exception 'Cont không thuộc booking này' using errcode = '23514';
  end if;
  new.place := nullif(btrim(new.place), '');
  new.invoice_no := nullif(btrim(new.invoice_no), '');
  new.notes := nullif(btrim(new.notes), '');
  -- Khách tự trả: chỉ ghi để biết, không có "đã thu khách"
  if new.payer = 'customer' then new.collected := false; end if;
  -- Chỉ cược (cược cont, cược sửa chữa) mới có trạng thái; cược mới mặc định Đang giữ; ngày hoàn chỉ khi Đã hoàn
  if new.fee_kind not in ('cont_deposit', 'repair_deposit') then new.deposit_state := null;
  elsif new.deposit_state is null then new.deposit_state := 'holding';
  end if;
  if new.deposit_state is distinct from 'refunded' then new.refunded_on := null; end if;
  return new;
end $$;

-- ---------- 4. Nhắc việc riêng của từng xe ----------
alter table public.reminders drop constraint reminders_source_check;
alter table public.reminders add constraint reminders_source_check
  check (source in ('manual', 'booking_transport', 'unit_pickup', 'unit_delivery',
                    'booking_cutoff', 'booking_empty_return', 'booking_order_expiry',
                    'unit_cutoff', 'unit_empty_return', 'unit_order_expiry'));
create unique index reminders_one_open_auto_unit on public.reminders (unit_id, source)
  where status = 'open' and source in ('unit_cutoff', 'unit_empty_return', 'unit_order_expiry');

-- ---------- 5. Dữ liệu cũ (trước khi có trigger đồng bộ) ----------
update public.booking_units u
   set cutoff_at = b.cutoff_at, empty_return_at = b.empty_return_at, order_expiry_at = b.order_expiry_at
  from public.bookings b
 where b.id = u.booking_id and u.status <> 'Cancelled'
   and (b.cutoff_at is not null or b.empty_return_at is not null or b.order_expiry_at is not null);
update public.booking_units u set need_co = true
 where u.status not in ('Delivered', 'Completed', 'Cancelled') and public.is_brotex_booking(u.booking_id);

-- ---------- 6. Đồng bộ mốc xe <-> booking ----------
-- Khôi phục từ file sao lưu (0014) tắt trigger bookings_auto_reminders để giữ nguyên dữ liệu trong file: phần dưới cũng nghỉ theo.
create function public.deadline_sync_on() returns boolean
language sql stable set search_path = public, pg_catalog as $$
  select not exists (select 1 from pg_trigger where tgrelid = 'public.bookings'::regclass
                     and tgname = 'bookings_auto_reminders' and tgenabled = 'D')
$$;
revoke execute on function public.deadline_sync_on() from public, anon, authenticated;

-- p_cleared: mốc vừa bị xoá khỏi một xe; không còn xe nào có mốc đó thì xoá luôn mốc chung.
create function public.sync_booking_deadlines(p_booking uuid, p_cleared text[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  c_reason constant text := 'Mốc ngày của xe đã đổi hoặc đã xoá';
  m record; b bookings; d record; r reminders;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null then return; end if;
  select min(cutoff_at) as cut, min(empty_return_at) as ret, min(order_expiry_at) as exp into m
    from booking_units where booking_id = p_booking and status <> 'Cancelled';
  update bookings x set
    cutoff_at       = case when m.cut is null and not ('cutoff_at' = any(p_cleared)) then x.cutoff_at else m.cut end,
    empty_return_at = case when m.ret is null and not ('empty_return_at' = any(p_cleared)) then x.empty_return_at else m.ret end,
    order_expiry_at = case when m.exp is null and not ('order_expiry_at' = any(p_cleared)) then x.order_expiry_at else m.exp end
  where x.id = p_booking and (
    x.cutoff_at       is distinct from case when m.cut is null and not ('cutoff_at' = any(p_cleared)) then x.cutoff_at else m.cut end or
    x.empty_return_at is distinct from case when m.ret is null and not ('empty_return_at' = any(p_cleared)) then x.empty_return_at else m.ret end or
    x.order_expiry_at is distinct from case when m.exp is null and not ('order_expiry_at' = any(p_cleared)) then x.order_expiry_at else m.exp end);

  -- Nhắc việc riêng: chỉ cho xe có mốc trễ hơn mốc chung (mốc chung đã có nhắc việc của booking)
  for d in
    select u.id, u.org_id, u.seq, u.status, x.*
      from booking_units u
      cross join lateral (values
        ('unit_cutoff', 'cutoff', 'Giao hàng trước cut-off', u.cutoff_at, m.cut),
        ('unit_empty_return', 'empty_return', 'Hạn trả rỗng', u.empty_return_at, m.ret),
        ('unit_order_expiry', 'free_time', 'Hết hạn lệnh / miễn phí neo', u.order_expiry_at, m.exp)) x(src, kind, label, at, first_at)
     where u.booking_id = p_booking
  loop
    select * into r from reminders where unit_id = d.id and source = d.src and status = 'open' for update;
    if d.status = 'Cancelled' or d.at is null or d.at <= d.first_at then
      if r.id is not null then
        update reminders set status = 'cancelled', cancel_reason = c_reason where id = r.id;
      end if;
    elsif r.id is not null then
      if r.due_at is distinct from d.at then
        update reminders set due_at = d.at, remind_at = d.at - interval '1 day', remind_before_min = 1440 where id = r.id;
      end if;
    elsif not exists (select 1 from reminders where unit_id = d.id and source = d.src and due_at = d.at
                      and (status = 'done' or cancel_reason is distinct from c_reason)) then
      insert into reminders (org_id, booking_id, unit_id, customer_id, kind, title, due_at, remind_at, remind_before_min, source)
      values (d.org_id, p_booking, d.id, b.customer_id, d.kind, d.label || ' · ' || b.booking_code || ' · Xe ' || d.seq,
              d.at, d.at - interval '1 day', 1440, d.src);
    end if;
  end loop;
end $$;
revoke execute on function public.sync_booking_deadlines(uuid, text[]) from public, anon, authenticated;

create function public.booking_units_deadlines() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text[] := '{}';
begin
  if not public.deadline_sync_on() then return null; end if;
  if tg_op = 'UPDATE' and new.status <> 'Cancelled' then
    if old.cutoff_at is not null and new.cutoff_at is null then v := v || 'cutoff_at'::text; end if;
    if old.empty_return_at is not null and new.empty_return_at is null then v := v || 'empty_return_at'::text; end if;
    if old.order_expiry_at is not null and new.order_expiry_at is null then v := v || 'order_expiry_at'::text; end if;
  end if;
  perform public.sync_booking_deadlines(case when tg_op = 'DELETE' then old.booking_id else new.booking_id end, v);
  return null;
end $$;
revoke execute on function public.booking_units_deadlines() from public, anon, authenticated;
create trigger booking_units_deadlines
after insert or delete or update of cutoff_at, empty_return_at, order_expiry_at, status on public.booking_units
for each row execute function public.booking_units_deadlines();

-- Xoá xe khỏi booking: nhắc việc tự động của riêng xe đó huỷ theo (nhắc việc nhập tay giữ như cũ)
create function public.booking_units_deadlines_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update reminders set status = 'cancelled', cancel_reason = 'Xe đã xoá khỏi booking'
  where unit_id = old.id and status = 'open' and source in ('unit_cutoff', 'unit_empty_return', 'unit_order_expiry');
  return old;
end $$;
revoke execute on function public.booking_units_deadlines_delete() from public, anon, authenticated;
create trigger booking_units_deadlines_delete before delete on public.booking_units
for each row execute function public.booking_units_deadlines_delete();

-- Người dùng đổi mốc chung (điện thoại, form đầy đủ): xe đang theo mốc cũ đổi theo. pg_trigger_depth() > 1 = do phần trên gọi: bỏ qua.
create function public.bookings_deadlines_to_units() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 or not public.deadline_sync_on() then return null; end if;
  update booking_units u set
    cutoff_at       = case when u.cutoff_at is not distinct from old.cutoff_at then new.cutoff_at else u.cutoff_at end,
    empty_return_at = case when u.empty_return_at is not distinct from old.empty_return_at then new.empty_return_at else u.empty_return_at end,
    order_expiry_at = case when u.order_expiry_at is not distinct from old.order_expiry_at then new.order_expiry_at else u.order_expiry_at end
  where u.booking_id = new.id and u.status <> 'Cancelled' and (
    (u.cutoff_at is not distinct from old.cutoff_at and u.cutoff_at is distinct from new.cutoff_at) or
    (u.empty_return_at is not distinct from old.empty_return_at and u.empty_return_at is distinct from new.empty_return_at) or
    (u.order_expiry_at is not distinct from old.order_expiry_at and u.order_expiry_at is distinct from new.order_expiry_at));
  -- vẫn còn xe có mốc sớm hơn: mốc chung quay về mốc sớm nhất
  perform public.sync_booking_deadlines(new.id, '{}');
  return null;
end $$;
revoke execute on function public.bookings_deadlines_to_units() from public, anon, authenticated;
create trigger bookings_deadlines_to_units after update of cutoff_at, empty_return_at, order_expiry_at on public.bookings
for each row when ((new.cutoff_at, new.empty_return_at, new.order_expiry_at) is distinct from (old.cutoff_at, old.empty_return_at, old.order_expiry_at))
execute function public.bookings_deadlines_to_units();

commit;
