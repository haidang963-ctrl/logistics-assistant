-- Dang 19/12/2026 09:01: more details in Dữ liệu.
--  * Tài xế: Số CCCD + Ngày cấp, Số GPLX + Ngày hết hạn.
--  * Khách hàng: Tên công ty (đầy đủ), Người liên hệ + SĐT người liên hệ.
-- Only ADDS optional columns; existing rows unchanged. Same RLS, grants (table level) and audit triggers as before.
-- Rollback: supabase/rollback/20261219000010_driver_papers_customer_contact_down.sql
begin;
alter table public.drivers
  add column if not exists id_number text constraint drivers_id_number_len check (id_number is null or char_length(id_number) <= 20),
  add column if not exists id_issued_on date,
  add column if not exists license_no text constraint drivers_license_no_len check (license_no is null or char_length(license_no) <= 20),
  add column if not exists license_expires_on date;
comment on column public.drivers.id_number is 'Số CCCD';
comment on column public.drivers.id_issued_on is 'Ngày cấp CCCD';
comment on column public.drivers.license_no is 'Số giấy phép lái xe';
comment on column public.drivers.license_expires_on is 'Ngày hết hạn GPLX';

alter table public.customers
  add column if not exists company_name text constraint customers_company_name_len check (company_name is null or char_length(company_name) <= 200),
  add column if not exists contact_name text constraint customers_contact_name_len check (contact_name is null or char_length(contact_name) <= 100),
  add column if not exists contact_phone text constraint customers_contact_phone_len check (contact_phone is null or char_length(contact_phone) <= 30);
comment on column public.customers.company_name is 'Tên công ty đầy đủ (tên ngắn dùng trong booking là cột name)';
comment on column public.customers.contact_name is 'Người liên hệ';
comment on column public.customers.contact_phone is 'SĐT người liên hệ';
commit;
