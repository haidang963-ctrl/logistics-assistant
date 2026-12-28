-- 0024 (Dang duyệt 25/12/2026): phí do người khác trả, gõ tay tên người trả ("MKN", "Tài xế Hùng"); "Phí khác" gõ được tên phí.
-- Người khác trả: chỉ ghi để biết như Khách tự trả (không tính Mình đã chi, không tính Khách còn nợ).
-- Chỉ thêm 2 cột trống + 1 lựa chọn, không đổi dữ liệu cũ. Chạy lại nhiều lần được.
begin;
set local lock_timeout = '10s';

alter table public.port_fees drop constraint if exists port_fees_payer_check;
alter table public.port_fees add constraint port_fees_payer_check check (payer in ('us', 'customer', 'other'));
alter table public.port_fees add column if not exists payer_name text
  constraint port_fees_payer_name_len check (payer_name is null or char_length(payer_name) <= 100);
alter table public.port_fees add column if not exists fee_name text
  constraint port_fees_fee_name_len check (fee_name is null or char_length(fee_name) <= 100);
comment on column public.port_fees.payer_name is 'Tên người trả gõ tay khi payer = other';
comment on column public.port_fees.fee_name is 'Tên phí gõ tay khi fee_kind = other';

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
  -- Tên gõ tay chỉ có khi chọn Người khác / Phí khác
  new.payer_name := case when new.payer = 'other' then nullif(btrim(new.payer_name), '') end;
  new.fee_name := case when new.fee_kind = 'other' then nullif(btrim(new.fee_name), '') end;
  -- Khách tự trả / người khác trả: chỉ ghi để biết, không có "đã thu khách"
  if new.payer <> 'us' then new.collected := false; end if;
  -- Chỉ cược (cược cont, cược sửa chữa) mới có trạng thái; cược mới mặc định Đang giữ; ngày hoàn chỉ khi Đã hoàn
  if new.fee_kind not in ('cont_deposit', 'repair_deposit') then new.deposit_state := null;
  elsif new.deposit_state is null then new.deposit_state := 'holding';
  end if;
  if new.deposit_state is distinct from 'refunded' then new.refunded_on := null; end if;
  return new;
end $$;

notify pgrst, 'reload schema';
commit;
