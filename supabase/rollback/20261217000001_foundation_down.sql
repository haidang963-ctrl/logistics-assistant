-- Rollback for 20261217000001_foundation.sql
-- WARNING: this DROPS ALL APPLICATION DATA. Export a full backup first.
-- Only intended for a fresh/dev project.
drop trigger if exists on_auth_user_created on auth.users;
drop table if exists public.audit_logs, public.export_history, public.export_templates,
  public.customer_rates, public.supplier_rates, public.reminders, public.attachments,
  public.booking_units, public.bookings, public.booking_counters, public.vehicle_types,
  public.locations, public.suppliers, public.customers, public.organization_members,
  public.profiles, public.organizations cascade;
drop function if exists public.bootstrap_organization(text, text), public.audit_changes(),
  public.check_unit_org(), public.assign_booking_code(), public.touch_row(), public.is_admin(uuid),
  public.can_edit(uuid), public.has_role(uuid, text[]), public.is_member(uuid), public.handle_new_user();
