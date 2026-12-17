-- =====================================================================
-- Phase 2A: Nhắc việc (reminders) + hộp thông báo trong ứng dụng (notifications)
-- Design: docs/PHASE2-NHAC-VIEC.md (bản 3, duyệt 17/12/2026)
-- * Upgrades the existing (unused) public.reminders table. No Phase 1 table or row is changed.
-- * Deadline (due_at) and reminder time (remind_at) are separate. Snoozing changes remind_at ONLY.
-- * Status: open / done / cancelled. "Quá hạn" is derived (open and due_at < now()), never stored.
-- * Old reminders without a deadline keep due_at NULL ("Chưa thiết lập Deadline", derived, never overdue,
--   never notified) until someone sets one. New reminders always need a deadline.
-- * Reminders are never deleted (no DELETE policy).
-- * Notifications are created by check_my_reminders(), called by the app on open/focus/every 60 s.
--   A unique key (reminder_id, user_id, kind, trigger_at) makes repeated or concurrent checks harmless.
-- Rollback: supabase/rollback/20261218000003_reminders_down.sql
-- Runs as ONE transaction: an error anywhere changes nothing.
-- =====================================================================
begin;

-- ---------- 1. reminders: new columns ------------------------------------------

alter table public.reminders
  add column kind              text not null default 'other'
    check (kind in ('book_truck','confirm_supplier','cutoff','stuffing','container_drop',
                    'empty_return','delivery','free_time','other')),
  add column unit_id           uuid references public.booking_units(id) on delete set null,
  add column customer_id       uuid references public.customers(id) on delete set null,
  add column remind_at         timestamptz,
  add column remind_before_min integer check (remind_before_min is null or remind_before_min >= 0),
  add column source            text not null default 'manual'
    check (source in ('manual','booking_transport','unit_pickup','unit_delivery')),
  add column priority          text not null default 'normal' check (priority in ('low','normal','high')),
  add column status            text not null default 'open' check (status in ('open','done','cancelled')),
  add column snooze_count      integer not null default 0,
  add column snoozed_at        timestamptz,
  add column completed_at      timestamptz,
  add column completed_by      uuid references public.profiles(id),
  add column cancelled_at      timestamptz,
  add column cancelled_by      uuid references public.profiles(id),
  add column cancel_reason     text,
  add column unit_removed      text;   -- "Xe 3 · TSTU1234567" when that unit was removed from the booking

-- Existing rows (none expected): keep their meaning. A missing deadline stays missing:
-- it is NOT replaced by the creation date (that would wrongly make the reminder overdue).
update public.reminders set status = case when done then 'done' else 'open' end,
                            completed_at = case when done then updated_at end;
update public.reminders set remind_at = due_at;

alter table public.reminders
  add constraint reminders_title_not_blank check (btrim(title) <> ''),
  add constraint reminders_remind_needs_deadline check (due_at is not null or remind_at is null);
drop index if exists public.reminders_org_id_done_due_at_idx;
alter table public.reminders drop column done;

-- Deleting a booking must not delete its reminders
alter table public.reminders drop constraint reminders_booking_id_fkey;
alter table public.reminders add constraint reminders_booking_id_fkey
  foreign key (booking_id) references public.bookings(id) on delete set null;

create index reminders_org_status_due_idx    on public.reminders (org_id, status, due_at);
create index reminders_org_status_remind_idx on public.reminders (org_id, status, remind_at);
create index reminders_assignee_idx          on public.reminders (assigned_to, status);
create index reminders_booking_idx           on public.reminders (booking_id);
create index reminders_unit_idx              on public.reminders (unit_id);

-- ---------- 2. reminders: integrity trigger -------------------------------------
-- Runs as the calling user, so the lookups below only see rows the user may see (same organization).

create function public.reminders_before_write() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.assigned_to := coalesce(new.assigned_to, new.created_by);
    new.status := coalesce(new.status, 'open');
    new.snooze_count := 0;
    new.snoozed_at := null;
  else
    -- Fixed after creation
    new.org_id := old.org_id;
    new.created_at := old.created_at;
    new.created_by := old.created_by;
  end if;
  -- Deadline: required for every new reminder; an old reminder without one keeps it empty until it is set,
  -- and once set it cannot be cleared again.
  if new.due_at is null and (tg_op = 'INSERT' or old.due_at is not null) then
    raise exception 'Cần nhập Deadline.' using errcode = '23514';
  end if;
  new.remind_at := coalesce(new.remind_at, new.due_at);

  -- Links must stay inside the organization (and a unit inside its booking)
  if new.unit_id is not null then
    select booking_id into new.booking_id from booking_units where id = new.unit_id and org_id = new.org_id
      and (new.booking_id is null or booking_id = new.booking_id);
    if new.booking_id is null then
      raise exception 'Xe/container không thuộc booking hoặc tổ chức này.' using errcode = '23514';
    end if;
  end if;
  if new.booking_id is not null and not exists (select 1 from bookings where id = new.booking_id and org_id = new.org_id) then
    raise exception 'Booking không thuộc tổ chức này.' using errcode = '23514';
  end if;
  if new.customer_id is not null and not exists (select 1 from customers where id = new.customer_id and org_id = new.org_id) then
    raise exception 'Khách hàng không thuộc tổ chức này.' using errcode = '23514';
  end if;
  if new.assigned_to is not null and not exists (
      select 1 from organization_members where org_id = new.org_id and user_id = new.assigned_to) then
    raise exception 'Người phụ trách không thuộc tổ chức này.' using errcode = '23514';
  end if;

  -- Who/when of completion and cancellation always come from the server, never from the client
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    new.completed_at := case when new.status = 'done' then now() end;
    new.completed_by := case when new.status = 'done' then auth.uid() end;
    new.cancelled_at := case when new.status = 'cancelled' then now() end;
    new.cancelled_by := case when new.status = 'cancelled' then auth.uid() end;
    if new.status <> 'cancelled' then new.cancel_reason := null; end if;
  else
    new.completed_at := old.completed_at;  new.completed_by := old.completed_by;
    new.cancelled_at := old.cancelled_at;  new.cancelled_by := old.cancelled_by;
  end if;
  if tg_op = 'INSERT' then
    new.unit_removed := null;
  elsif new.unit_id is not null and new.unit_id is distinct from old.unit_id then
    new.unit_removed := null;   -- linked to a unit again
  elsif current_setting('app.unit_removing', true) is distinct from 'on' then
    new.unit_removed := old.unit_removed;  -- only reminders_unit_removed() writes it
  end if;
  if tg_op = 'UPDATE' and (new.snooze_count is distinct from old.snooze_count or new.snoozed_at is distinct from old.snoozed_at)
     and current_setting('app.snoozing', true) is distinct from 'on' then
    new.snooze_count := old.snooze_count;  -- only snooze_reminder() may change these
    new.snoozed_at := old.snoozed_at;
  end if;
  return new;
end $$;

create trigger reminders_before_write before insert or update on public.reminders
for each row execute function public.reminders_before_write();

-- A unit removed from its booking: the reminder stays (now on the whole booking) but remembers which unit it
-- was for, so nobody mistakes it for a reminder about another unit. Security definer: the person editing the
-- booking may not be allowed to edit someone else's reminder, but this note must always be written.
create function public.reminders_unit_removed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.unit_removing', 'on', true);
  update reminders set unit_removed = 'Xe ' || old.seq || coalesce(' · ' || old.container_no, '')
  where unit_id = old.id;
  perform set_config('app.unit_removing', 'off', true);
  return old;
end $$;
create trigger booking_units_reminders_unit_removed before delete on public.booking_units
for each row execute function public.reminders_unit_removed();

-- ---------- 3. reminders: RLS (replace the generic Phase 0 write policies) ------

drop policy reminders_insert on public.reminders;
drop policy reminders_update on public.reminders;
drop policy reminders_delete on public.reminders;   -- nobody deletes reminders: cancel instead
-- reminders_read (any member of the organization) is kept as is.

create policy reminders_insert on public.reminders for insert to authenticated
  with check (public.can_edit(org_id));
-- owner/admin: any reminder of the org; staff: reminders they created or are assigned to; viewer: none
create policy reminders_update on public.reminders for update to authenticated
  using (public.is_admin(org_id) or (public.can_edit(org_id) and auth.uid() in (created_by, assigned_to)))
  with check (public.can_edit(org_id));
revoke delete on public.reminders from anon, authenticated;

-- ---------- 4. notifications ------------------------------------------------------

create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  reminder_id uuid not null references public.reminders(id) on delete cascade,
  kind        text not null check (kind in ('remind','overdue','assigned')),
  trigger_at  timestamptz not null,   -- remind_at / due_at / assignment time that caused it
  title       text not null,
  body        text,
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  constraint notifications_once unique (reminder_id, user_id, kind, trigger_at)
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

alter table public.notifications enable row level security;
create policy notifications_read on public.notifications for select to authenticated
  using (user_id = auth.uid() and public.is_member(org_id));
create policy notifications_mark_read on public.notifications for update to authenticated
  using (user_id = auth.uid() and public.is_member(org_id))
  with check (user_id = auth.uid() and public.is_member(org_id));
-- Users may only set read_at; rows are created by the security-definer functions below.
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------- 5. Functions -----------------------------------------------------------

create function public.reminder_kind_label(p_kind text) returns text language sql immutable as $$
  select case p_kind
    when 'book_truck' then 'Đặt xe' when 'confirm_supplier' then 'Xác nhận nhà vận tải / tài xế'
    when 'cutoff' then 'Cut-off' when 'stuffing' then 'Hạn đóng hàng' when 'container_drop' then 'Hạn hạ container'
    when 'empty_return' then 'Hạn trả container rỗng' when 'delivery' then 'Hạn giao hàng'
    when 'free_time' then 'Hết miễn phí neo container' else 'Nhắc việc' end
$$;

create function public.vn_time(p timestamptz) returns text language sql stable as $$
  select to_char(p at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY HH24:MI')
$$;

-- Creates the missing notifications for the CURRENT user (incl. everything that became due while the
-- app was closed) and returns counts + the notifications created by this call. Idempotent.
create function public.check_my_reminders(p_org uuid) returns jsonb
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

-- Snooze: moves the reminder time only. The deadline is never touched here.
create function public.snooze_reminder(p_id uuid, p_version integer, p_until timestamptz) returns public.reminders
language plpgsql security invoker set search_path = public as $$
declare v reminders;
begin
  if p_until is null or p_until <= now() then
    raise exception 'Giờ nhắc lại phải ở tương lai.' using errcode = '22023';
  end if;
  if exists (select 1 from reminders where id = p_id and due_at is null) then
    raise exception 'Nhắc việc chưa có Deadline: hãy đặt Deadline trước khi hoãn.' using errcode = '22023';
  end if;
  perform set_config('app.snoozing', 'on', true);
  update reminders set remind_at = p_until, snooze_count = snooze_count + 1, snoozed_at = now()
  where id = p_id and version = p_version and status = 'open'
  returning * into v;
  perform set_config('app.snoozing', 'off', true);  -- note: PERFORM resets FOUND, so test the row itself
  if v.id is null then
    raise exception 'CONFLICT: Nhắc việc đã được cập nhật ở nơi khác hoặc không còn mở. Hãy tải lại.' using errcode = 'PT409';
  end if;
  return v;
end $$;

-- Complete / cancel / reopen with optimistic locking. Who and when are set by the trigger.
create function public.set_reminder_status(p_id uuid, p_version integer, p_status text, p_reason text default null)
returns public.reminders
language plpgsql security invoker set search_path = public as $$
declare v reminders;
begin
  if p_status not in ('open','done','cancelled') then
    raise exception 'Trạng thái không hợp lệ.' using errcode = '22023';
  end if;
  update reminders set status = p_status,
    cancel_reason = case when p_status = 'cancelled' then nullif(btrim(p_reason), '') end
  where id = p_id and version = p_version and status <> p_status
  returning * into v;
  if not found then
    raise exception 'CONFLICT: Nhắc việc đã được cập nhật ở nơi khác. Hãy tải lại.' using errcode = 'PT409';
  end if;
  return v;
end $$;

-- "Được giao việc" notification for the new assignee (not when you assign yourself)
create function public.reminders_notify_assignee() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.assigned_to is not null and new.assigned_to is distinct from auth.uid() and new.status = 'open'
     and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    insert into notifications (org_id, user_id, reminder_id, kind, trigger_at, title, body)
    values (new.org_id, new.assigned_to, new.id, 'assigned', new.updated_at,
            'Bạn được giao: ' || new.title, coalesce('Deadline ' || vn_time(new.due_at), 'Chưa thiết lập Deadline'))
    on conflict on constraint notifications_once do nothing;
  end if;
  return null;
end $$;

create trigger reminders_notify_assignee after insert or update of assigned_to on public.reminders
for each row execute function public.reminders_notify_assignee();

-- ---------- 6. History: reminder changes also appear in the related booking's history ------
-- Same as Phase 0 except the booking_id mapping for 'reminders'.

create or replace function public.audit_changes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) else '{}'::jsonb end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) else '{}'::jsonb end;
  v_row jsonb := case when tg_op = 'DELETE' then v_old else v_new end;
  v_booking uuid;
  k text;
  skip text[] := array['id','org_id','version','created_at','updated_at','created_by','updated_by'];
begin
  v_booking := case tg_table_name
                 when 'bookings' then (v_row->>'id')::uuid
                 when 'booking_units' then (v_row->>'booking_id')::uuid
                 when 'reminders' then (v_row->>'booking_id')::uuid
               end;
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if k <> all(skip) and (v_old->k) is distinct from (v_new->k) then
        insert into audit_logs (org_id, table_name, record_id, booking_id, action, field, old_value, new_value, changed_by)
        values ((v_row->>'org_id')::uuid, tg_table_name, (v_row->>'id')::uuid, v_booking, 'UPDATE', k,
                v_old->>k, v_new->>k, auth.uid());
      end if;
    end loop;
  else
    insert into audit_logs (org_id, table_name, record_id, booking_id, action, field, old_value, new_value, changed_by)
    values ((v_row->>'org_id')::uuid, tg_table_name, (v_row->>'id')::uuid, v_booking, tg_op,
            null, case when tg_op = 'DELETE' then v_old::text end, null, auth.uid());
  end if;
  return null;
end $$;

-- ---------- 7. Grants ----------------------------------------------------------------

revoke execute on function public.check_my_reminders(uuid) from public, anon;
grant execute on function public.check_my_reminders(uuid) to authenticated;
revoke execute on function public.snooze_reminder(uuid, integer, timestamptz) from public, anon;
grant execute on function public.snooze_reminder(uuid, integer, timestamptz) to authenticated;
revoke execute on function public.set_reminder_status(uuid, integer, text, text) from public, anon;
grant execute on function public.set_reminder_status(uuid, integer, text, text) to authenticated;
revoke execute on function public.reminders_notify_assignee() from public, anon, authenticated;
revoke execute on function public.reminders_unit_removed() from public, anon, authenticated;

commit;
