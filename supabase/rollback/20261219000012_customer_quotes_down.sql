-- Rollback of 20261219000012_customer_quotes.sql
-- WARNING: removes all customer quotations (phiếu báo giá) and the print header fields of the organization.
-- History rows (audit_logs, table_name = 'customer_quotes') are kept.
begin;
drop function if exists public.set_customer_quote_status(uuid, integer, text, text);
drop function if exists public.save_customer_quote(uuid, uuid, integer, jsonb, jsonb);
drop table if exists public.customer_quote_lines;
drop table if exists public.customer_quotes;
drop table if exists public.quote_counters;
alter table public.organizations
  drop column if exists print_name, drop column if exists print_address, drop column if exists print_tax_code,
  drop column if exists print_phone, drop column if exists print_email;
commit;
