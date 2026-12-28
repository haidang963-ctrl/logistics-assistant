-- Lùi 0024: bỏ "Người khác" và tên gõ tay. Tên đã gõ được chép vào Ghi chú; khoản người khác trả thành Khách tự trả (cùng là chỉ ghi để biết).
begin;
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
  -- Chỉ cược (cược cont, cược sửa chữa) mới có trạng thái; cược mới mặc định Đang giữ; ngày hoàn chỉ khi Đã hoàn
  if new.fee_kind not in ('cont_deposit', 'repair_deposit') then new.deposit_state := null;
  elsif new.deposit_state is null then new.deposit_state := 'holding';
  end if;
  if new.deposit_state is distinct from 'refunded' then new.refunded_on := null; end if;
  return new;
end $$;
update public.port_fees set
  notes = left(concat_ws(' · ', case when payer = 'other' then 'Người trả: ' || coalesce(payer_name, 'người khác') end,
                                case when fee_name is not null then 'Phí: ' || fee_name end, notes), 1000),
  payer = case when payer = 'other' then 'customer' else payer end
 where payer = 'other' or fee_name is not null;
alter table public.port_fees drop constraint port_fees_payer_check;
alter table public.port_fees add constraint port_fees_payer_check check (payer in ('us', 'customer'));
alter table public.port_fees drop column payer_name, drop column fee_name;
notify pgrst, 'reload schema';
commit;
