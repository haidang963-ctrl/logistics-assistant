-- Rollback of 20261219000007_booking_deadlines_reminders.sql
-- WARNING: removes the 3 booking dates (cut-off, hạn trả rỗng, hết hạn lệnh). The reminders created from them are
-- KEPT (they become normal manual reminders); nothing else changes. Restores the 0003 versions of
-- reminder_kind_label and check_my_reminders exactly (so the Phase 2A md5 check passes again).
begin;
drop trigger if exists bookings_auto_reminders on public.bookings;
drop function if exists public.bookings_auto_reminders();
drop function if exists public.save_booking_v2(uuid, jsonb, jsonb, jsonb);
drop index if exists public.reminders_one_open_auto;
alter table public.reminders drop constraint reminders_source_check;
update public.reminders set source = 'manual'
where source in ('booking_cutoff','booking_empty_return','booking_order_expiry');
alter table public.reminders add constraint reminders_source_check
  check (source in ('manual','booking_transport','unit_pickup','unit_delivery'));
alter table public.bookings
  drop column if exists cutoff_at,
  drop column if exists empty_return_at,
  drop column if exists order_expiry_at;

create or replace function public.reminder_kind_label(p_kind text) returns text language sql immutable as $$
  select case p_kind
    when 'book_truck' then 'Đặt xe' when 'confirm_supplier' then 'Xác nhận nhà vận tải / tài xế'
    when 'cutoff' then 'Cut-off' when 'stuffing' then 'Hạn đóng hàng' when 'container_drop' then 'Hạn hạ container'
    when 'empty_return' then 'Hạn trả container rỗng' when 'delivery' then 'Hạn giao hàng'
    when 'free_time' then 'Hết miễn phí neo container' else 'Nhắc việc' end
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
