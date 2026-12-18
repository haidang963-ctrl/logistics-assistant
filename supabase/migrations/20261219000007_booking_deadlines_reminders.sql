-- =====================================================================
-- Gói 2A (Dang duyệt 19/12/2026 00:48, docs/GOI-1-VA-GOI-2.md): Nhắc việc tinh gọn.
-- * bookings: 3 optional dates entered in the booking form –
--     cutoff_at (Giao hàng trước cut-off), empty_return_at (Hạn trả rỗng), order_expiry_at (Hết hạn lệnh / miễn phí neo).
-- * Each date automatically keeps ONE open reminder of the booking up to date (no manual reminder needed):
--     date set → reminder created (Deadline = date, nhắc trước 1 ngày); date changed → same reminder moved;
--     date cleared → that reminder cancelled ("Đã xoá mốc ngày trong booking"). Completed reminders are never touched.
-- * Fixed "nhắc trước" for reminders made with remind_before_min = 1440: one notification 1 day before
--   (remind_at, as before) and a second one 2 hours before the deadline.
-- * Kind labels in notifications: "Giao hàng trước cut-off", "Hạn trả rỗng", "Hết hạn lệnh / hết miễn phí neo".
-- * save_booking_v2 = save_booking (0002, unchanged) + the 3 dates, in ONE transaction.
-- Nothing is deleted. Old reminders (all 9 kinds) stay as they are.
-- NOTE: check_my_reminders and reminder_kind_label are replaced, so supabase/acceptance/2a_2_verify_after.sql
--       (Phase 2A md5 check) will report those 2 functions as changed after this migration: expected.
-- Rollback: supabase/rollback/20261219000007_booking_deadlines_reminders_down.sql
-- =====================================================================
begin;

-- ---------- 1. bookings: 3 dates ---------------------------------------------------
alter table public.bookings
  add column cutoff_at       timestamptz,
  add column empty_return_at timestamptz,
  add column order_expiry_at timestamptz;
comment on column public.bookings.cutoff_at is 'Giao hàng trước cut-off (tự tạo nhắc việc)';
comment on column public.bookings.empty_return_at is 'Hạn trả rỗng (tự tạo nhắc việc)';
comment on column public.bookings.order_expiry_at is 'Hết hạn lệnh / hết miễn phí neo (tự tạo nhắc việc)';

-- ---------- 2. reminders: sources of the automatic reminders ------------------------
alter table public.reminders drop constraint reminders_source_check;
alter table public.reminders add constraint reminders_source_check
  check (source in ('manual','booking_transport','unit_pickup','unit_delivery',
                    'booking_cutoff','booking_empty_return','booking_order_expiry'));
-- at most one OPEN automatic reminder per booking and date
create unique index reminders_one_open_auto on public.reminders (booking_id, source)
  where status = 'open' and source in ('booking_cutoff','booking_empty_return','booking_order_expiry');

-- ---------- 3. Booking dates → reminders --------------------------------------------
-- Security definer: whoever edits the booking may not be allowed to edit a reminder assigned to someone else,
-- but the automatic reminder must always follow the booking. Who/when still come from auth.uid() (trigger 0003).
create function public.bookings_auto_reminders() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  d record;
  r reminders;
begin
  for d in
    select * from (values
      ('booking_cutoff', 'cutoff', 'Giao hàng trước cut-off', new.cutoff_at,
         case when tg_op = 'UPDATE' then old.cutoff_at end),
      ('booking_empty_return', 'empty_return', 'Hạn trả rỗng', new.empty_return_at,
         case when tg_op = 'UPDATE' then old.empty_return_at end),
      ('booking_order_expiry', 'free_time', 'Hết hạn lệnh / miễn phí neo', new.order_expiry_at,
         case when tg_op = 'UPDATE' then old.order_expiry_at end)
    ) x(src, kind, label, new_at, old_at)
  loop
    continue when d.new_at is not distinct from d.old_at;
    select * into r from reminders where booking_id = new.id and source = d.src and status = 'open' for update;
    if d.new_at is null then
      if r.id is not null then
        update reminders set status = 'cancelled', cancel_reason = 'Đã xoá mốc ngày trong booking' where id = r.id;
      end if;
    elsif r.id is not null then
      update reminders set due_at = d.new_at, remind_at = d.new_at - interval '1 day', remind_before_min = 1440
      where id = r.id;
    else
      insert into reminders (org_id, booking_id, customer_id, kind, title, due_at, remind_at, remind_before_min, source)
      values (new.org_id, new.id, new.customer_id, d.kind, d.label || ' · ' || new.booking_code,
              d.new_at, d.new_at - interval '1 day', 1440, d.src);
    end if;
  end loop;
  return null;
end $$;
revoke execute on function public.bookings_auto_reminders() from public, anon, authenticated;
create trigger bookings_auto_reminders after insert or update of cutoff_at, empty_return_at, order_expiry_at
on public.bookings for each row execute function public.bookings_auto_reminders();

-- ---------- 4. save_booking_v2: booking + units + 3 dates in one transaction ---------
create function public.save_booking_v2(p_org uuid, p_booking jsonb, p_units jsonb default '[]'::jsonb,
  p_new_master jsonb default '[]'::jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v jsonb;
  b bookings;
  v_cut timestamptz := nullif(p_booking->>'cutoff_at', '')::timestamptz;
  v_ret timestamptz := nullif(p_booking->>'empty_return_at', '')::timestamptz;
  v_exp timestamptz := nullif(p_booking->>'order_expiry_at', '')::timestamptz;
begin
  v := public.save_booking(p_org, p_booking, p_units, p_new_master);
  update bookings set cutoff_at = v_cut, empty_return_at = v_ret, order_expiry_at = v_exp
  where id = (v->>'id')::uuid
    and (cutoff_at, empty_return_at, order_expiry_at) is distinct from (v_cut, v_ret, v_exp)
  returning * into b;
  if b.id is not null then return to_jsonb(b); end if;
  return v;
end $$;
revoke execute on function public.save_booking_v2(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_booking_v2(uuid, jsonb, jsonb, jsonb) to authenticated;

-- ---------- 5. Labels + second notification 2 hours before the deadline ------------
create or replace function public.reminder_kind_label(p_kind text) returns text language sql immutable as $$
  select case p_kind
    when 'book_truck' then 'Đặt xe' when 'confirm_supplier' then 'Xác nhận nhà vận tải / tài xế'
    when 'cutoff' then 'Giao hàng trước cut-off' when 'stuffing' then 'Hạn đóng hàng' when 'container_drop' then 'Hạn hạ container'
    when 'empty_return' then 'Hạn trả rỗng' when 'delivery' then 'Hạn giao hàng'
    when 'free_time' then 'Hết hạn lệnh / hết miễn phí neo' else 'Nhắc việc' end
$$;

create or replace function public.check_my_reminders(p_org uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_new jsonb;
begin
  if v_uid is null or not public.is_member(p_org) then
    raise exception 'Bạn không có quyền truy cập tổ chức này.' using errcode = '42501';
  end if;

  with mine as (
    select r.* from reminders r
    where r.org_id = p_org and r.status = 'open' and coalesce(r.assigned_to, r.created_by) = v_uid
  ), due as (
    -- reminder time reached (only while the deadline has not passed yet: otherwise "overdue" says it all)
    select m.id, 'remind'::text as kind, m.remind_at as trigger_at,
           'Nhắc việc: ' || m.title as title, 'Deadline ' || vn_time(m.due_at) as body
    from mine m where m.remind_at <= now() and m.due_at > now()   -- no deadline: never notified
    union all
    -- Gói 2A: fixed "1 ngày + 2 giờ": second reminder 2 hours before the deadline (unless already reminded later)
    select m.id, 'remind', m.due_at - interval '2 hours',
           'Nhắc việc (còn 2 giờ): ' || m.title, 'Deadline ' || vn_time(m.due_at)
    from mine m where m.remind_before_min = 1440 and m.due_at - interval '2 hours' <= now() and m.due_at > now()
      and m.remind_at < m.due_at - interval '2 hours'
    union all
    select m.id, 'overdue', m.due_at, 'Quá hạn: ' || m.title, 'Deadline ' || vn_time(m.due_at)
    from mine m where m.due_at <= now()
  ), ins as (
    insert into notifications (org_id, user_id, reminder_id, kind, trigger_at, title, body)
    select p_org, v_uid, d.id, d.kind, d.trigger_at, d.title, d.body from due d
    on conflict on constraint notifications_once do nothing
    returning id, reminder_id, kind, title, body, created_at
  )
  select coalesce(jsonb_agg(to_jsonb(ins) order by ins.created_at), '[]'::jsonb) into v_new from ins;

  return jsonb_build_object(
    'new', v_new,
    'unread', (select count(*) from notifications where user_id = v_uid and org_id = p_org and read_at is null),
    'overdue', (select count(*) from reminders where org_id = p_org and status = 'open' and due_at < now()
                  and coalesce(assigned_to, created_by) = v_uid)
  );
end $$;

commit;
