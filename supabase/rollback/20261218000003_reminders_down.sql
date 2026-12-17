-- Rollback for 20261218000003_reminders.sql
-- Restores public.reminders to its Phase 0 shape (title, due_at, done, notes, assigned_to, booking_id).
-- Phase 1 tables are not touched. Lost on rollback: Phase 2-only data (kind, priority, reminder time,
-- unit/customer links, completion/cancel info, notifications). Reminder history rows in audit_logs stay.
-- Before running on a real project: export public.reminders to CSV.
begin;

drop trigger if exists booking_units_reminders_unit_removed on public.booking_units;
drop function if exists public.reminders_unit_removed();
drop trigger if exists reminders_notify_assignee on public.reminders;
drop trigger if exists reminders_before_write on public.reminders;
drop function if exists public.reminders_notify_assignee();
drop function if exists public.reminders_before_write();
drop function if exists public.check_my_reminders(uuid);
drop function if exists public.snooze_reminder(uuid, integer, timestamptz);
drop function if exists public.set_reminder_status(uuid, integer, text, text);
drop function if exists public.reminder_kind_label(text);
drop function if exists public.vn_time(timestamptz);
drop table if exists public.notifications;

drop index if exists public.reminders_org_status_due_idx;
drop index if exists public.reminders_org_status_remind_idx;
drop index if exists public.reminders_assignee_idx;
drop index if exists public.reminders_booking_idx;
drop index if exists public.reminders_unit_idx;

-- done <- status
alter table public.reminders add column done boolean not null default false;
update public.reminders set done = (status = 'done');

alter table public.reminders
  drop constraint if exists reminders_title_not_blank,
  drop column kind, drop column unit_id, drop column customer_id, drop column remind_at,
  drop column remind_before_min, drop column source, drop column priority, drop column status,
  drop column snooze_count, drop column snoozed_at, drop column completed_at, drop column completed_by,
  drop column cancelled_at, drop column cancelled_by, drop column cancel_reason, drop column unit_removed;
alter table public.reminders alter column due_at drop not null;

alter table public.reminders drop constraint reminders_booking_id_fkey;
alter table public.reminders add constraint reminders_booking_id_fkey
  foreign key (booking_id) references public.bookings(id) on delete cascade;

create index reminders_org_id_done_due_at_idx on public.reminders (org_id, done, due_at);

-- Phase 0 policies
drop policy if exists reminders_insert on public.reminders;
drop policy if exists reminders_update on public.reminders;
create policy reminders_insert on public.reminders for insert to authenticated with check (public.can_edit(org_id));
create policy reminders_update on public.reminders for update to authenticated
  using (public.can_edit(org_id)) with check (public.can_edit(org_id));
create policy reminders_delete on public.reminders for delete to authenticated using (public.can_edit(org_id));
grant delete on public.reminders to authenticated;

-- Phase 0 audit trigger function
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

commit;
