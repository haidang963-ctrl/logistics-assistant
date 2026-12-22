-- Rollback of 20261222000021_laptop_booking_board.sql
-- CẢNH BÁO: mất tick Xin CO / Kiểm dịch và mốc riêng từng xe (mốc chung của booking giữ nguyên = mốc sớm nhất).
-- Loại hình "Khác" đổi về Nội địa (chữ gõ tay chép vào Ghi chú nội bộ); loại phí mới đổi về loại cũ gần nhất (tên cũ ghi vào Ghi chú của khoản phí).
-- Nhắc việc riêng từng xe đổi thành nhắc việc nhập tay. Sao lưu pg_dump trước khi chạy.
begin;
drop trigger if exists bookings_deadlines_to_units on public.bookings;
drop trigger if exists booking_units_deadlines on public.booking_units;
drop trigger if exists booking_units_deadlines_delete on public.booking_units;
drop function if exists public.bookings_deadlines_to_units();
drop function if exists public.booking_units_deadlines();
drop function if exists public.booking_units_deadlines_delete();
drop function if exists public.sync_booking_deadlines(uuid, text[]);
drop function if exists public.deadline_sync_on();

drop index if exists public.reminders_one_open_auto_unit;
update public.reminders set source = 'manual' where source in ('unit_cutoff', 'unit_empty_return', 'unit_order_expiry');
alter table public.reminders drop constraint reminders_source_check;
alter table public.reminders add constraint reminders_source_check
  check (source in ('manual','booking_transport','unit_pickup','unit_delivery',
                    'booking_cutoff','booking_empty_return','booking_order_expiry'));

update public.port_fees set notes = left(concat_ws(' · ', case fee_kind when 'lift' then 'Phí nâng hạ' when 'extra' then 'Phí phát sinh' else 'Cược cont' end, notes), 1000),
  fee_kind = case fee_kind when 'cont_deposit' then 'repair_deposit' else 'other' end
where fee_kind in ('lift', 'cont_deposit', 'extra');
alter table public.port_fees drop constraint port_fees_fee_kind_check;
alter table public.port_fees add constraint port_fees_fee_kind_check
  check (fee_kind in ('import_delivery', 'repair_deposit', 'repair_fee', 'other'));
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
  -- Chỉ cược mới có trạng thái; cược mới mặc định Đang giữ; ngày hoàn chỉ khi Đã hoàn
  if new.fee_kind <> 'repair_deposit' then new.deposit_state := null;
  elsif new.deposit_state is null then new.deposit_state := 'holding';
  end if;
  if new.deposit_state is distinct from 'refunded' then new.refunded_on := null; end if;
  return new;
end $$;

update public.bookings set internal_notes = concat_ws(E'\n', internal_notes, 'Loại hình: ' || coalesce(transport_type_other, 'Khác')),
  transport_type = 'Domestic' where transport_type = 'Other';
alter table public.bookings drop constraint bookings_transport_type_check;
alter table public.bookings add constraint bookings_transport_type_check check (transport_type in ('Import', 'Export', 'Domestic'));
alter table public.bookings drop column transport_type_other;

alter table public.booking_units drop column need_co, drop column need_quarantine,
  drop column cutoff_at, drop column empty_return_at, drop column order_expiry_at;
commit;
