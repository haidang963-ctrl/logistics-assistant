-- =====================================================================
-- Phí cảng & cược cont (Dang duyệt 22/12/2026, mock /mnt/project-files/mock-mobile/phi-cang-cuoc.html).
-- * public.port_fees: mỗi dòng là một khoản phí của booking (thường là hàng nhập khẩu): ngày chi, cont (trống = hàng lẻ CFS),
--   loại phí, nơi thu (cảng / depot), ai trả (Mình chi = có hoá đơn, thu lại khách / Khách tự trả = chỉ ghi để biết),
--   số tiền, số hoá đơn, đã thu khách, trạng thái cược (Đang giữ / Đã hoàn + ngày hoàn), ghi chú.
-- * Loại phí: import_delivery = Phí giao cont hàng nhập (gộp lưu bãi + nâng hạ), repair_deposit = Cược sửa chữa cont,
--   repair_fee = Phí sửa chữa cont, other = Phí khác. Cược bị trừ (hiếm) ghi ở Ghi chú.
-- * Bảng mới, KHÔNG đổi bảng nào đang có. Quyền như quarantine_lots: đọc = thành viên; thêm / sửa / xoá = can_edit; audit; version.
-- Rollback: supabase/rollback/20261222000018_port_fees_down.sql
-- =====================================================================
begin;

create table public.port_fees (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  booking_id    uuid not null references public.bookings(id) on delete cascade,
  unit_id       uuid references public.booking_units(id) on delete set null,
  paid_on       date not null,
  fee_kind      text not null default 'import_delivery'
                check (fee_kind in ('import_delivery', 'repair_deposit', 'repair_fee', 'other')),
  place         text check (place is null or char_length(place) <= 200),
  payer         text not null default 'us' check (payer in ('us', 'customer')),
  amount        numeric(14,0) check (amount is null or amount >= 0),
  invoice_no    text check (invoice_no is null or char_length(invoice_no) <= 100),
  collected     boolean not null default false,
  deposit_state text check (deposit_state is null or deposit_state in ('holding', 'refunded')),
  refunded_on   date,
  notes         text check (notes is null or char_length(notes) <= 1000),
  version       integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) default auth.uid(),
  updated_by    uuid references public.profiles(id) default auth.uid()
);
create index port_fees_org_idx on public.port_fees (org_id, paid_on desc);
create index port_fees_booking_idx on public.port_fees (booking_id);

create function public.port_fees_before_write() returns trigger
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
create trigger port_fees_before_write before insert or update on public.port_fees
for each row execute function public.port_fees_before_write();
create trigger port_fees_touch before update on public.port_fees for each row execute function public.touch_row();
create trigger port_fees_audit after insert or update or delete on public.port_fees for each row execute function public.audit_changes();
revoke execute on function public.port_fees_before_write() from public, anon, authenticated;

alter table public.port_fees enable row level security;
create policy port_fees_read on public.port_fees for select to authenticated using (public.is_member(org_id));
create policy port_fees_insert on public.port_fees for insert to authenticated with check (public.can_edit(org_id));
create policy port_fees_update on public.port_fees for update to authenticated
  using (public.can_edit(org_id)) with check (public.can_edit(org_id));
create policy port_fees_delete on public.port_fees for delete to authenticated using (public.can_edit(org_id));
revoke all on public.port_fees from public, anon, authenticated;
grant select, insert, update, delete on public.port_fees to authenticated;

commit;
