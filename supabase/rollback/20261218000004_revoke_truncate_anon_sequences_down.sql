-- Rollback for 20261218000004_revoke_truncate_anon_sequences.sql: puts back exactly the grants that existed before
-- (Supabase defaults as measured by 2a_2_verify_after.sql, checks C3 / C10). Grants only, no data touched.
begin;

do $$
declare t text;
begin
  -- TRUNCATE for "authenticated" on the tables that had it (not audit_logs, booking_counters, notifications)
  foreach t in array array['attachments','booking_units','bookings','customer_rates','customers','export_history',
    'export_templates','locations','organization_members','organizations','profiles','reminders','supplier_rates',
    'suppliers','vehicle_types'] loop
    if to_regclass('public.' || t) is not null then
      execute format('grant truncate on public.%I to authenticated', t);
    end if;
  end loop;
  -- anon on the id counter of the history table
  if to_regclass('public.audit_logs_id_seq') is not null then
    grant all on sequence public.audit_logs_id_seq to anon;
  end if;
end $$;

alter default privileges in schema public grant truncate on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon;

commit;
