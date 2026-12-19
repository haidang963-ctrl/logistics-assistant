-- Rollback of 20261219000010_driver_papers_customer_contact.sql
-- WARNING: removes every CCCD / GPLX entered for drivers and the company name / contact of customers. Nothing else changes.
begin;
alter table public.drivers
  drop column if exists id_number, drop column if exists id_issued_on,
  drop column if exists license_no, drop column if exists license_expires_on;
alter table public.customers
  drop column if exists company_name, drop column if exists contact_name, drop column if exists contact_phone;
commit;
