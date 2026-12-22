-- =====================================================================
-- Trang Kiểm dịch (Dang duyệt 22/12/2026): mỗi dòng là một lần nộp hồ sơ kiểm dịch của một khách (VD Beauty).
-- * public.quarantine_lots: ngày nộp KD, mã số lô KD, số lô, phí KD (có hoá đơn), phí DV OPS, phí chi hộ, ghi chú,
--   done = đã kiểm dịch xong (Dang 22/12: tick Xong → xuống nhóm Đã hoàn thành, tổng riêng).
--   Cột "total" = tổng 3 loại phí, database tự tính.
-- * Bảng mới, KHÔNG đổi bảng nào đang có.
-- * Quyền như các danh sách khác: đọc = mọi thành viên; thêm / sửa / xoá = chủ, quản trị, nhân viên (không phải "chỉ xem");
--   người chưa đăng nhập không có quyền gì. Mọi thay đổi có lịch sử (audit_logs).
-- Rollback: supabase/rollback/20261222000017_quarantine_lots_down.sql
-- =====================================================================
begin;

create table public.quarantine_lots (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  customer_name text not null check (btrim(customer_name) <> '' and char_length(customer_name) <= 200),
  filed_on      date not null,
  lot_code      text check (lot_code is null or char_length(lot_code) <= 100),
  lot_count     integer check (lot_count is null or lot_count between 0 and 100000),
  fee_kd        numeric(14,0) check (fee_kd is null or fee_kd >= 0),
  fee_ops       numeric(14,0) check (fee_ops is null or fee_ops >= 0),
  fee_advance   numeric(14,0) check (fee_advance is null or fee_advance >= 0),
  total         numeric(15,0) generated always as (coalesce(fee_kd, 0) + coalesce(fee_ops, 0) + coalesce(fee_advance, 0)) stored,
  notes         text check (notes is null or char_length(notes) <= 1000),
  done          boolean not null default false,
  version       integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid references public.profiles(id) default auth.uid(),
  updated_by    uuid references public.profiles(id) default auth.uid()
);
create index quarantine_lots_org_idx on public.quarantine_lots (org_id, customer_name, filed_on desc);

create function public.quarantine_lots_before_write() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.org_id := old.org_id; new.created_at := old.created_at; new.created_by := old.created_by;
  end if;
  new.customer_name := btrim(new.customer_name);
  new.lot_code := nullif(btrim(new.lot_code), '');
  new.notes := nullif(btrim(new.notes), '');
  return new;
end $$;
create trigger quarantine_lots_before_write before insert or update on public.quarantine_lots
for each row execute function public.quarantine_lots_before_write();
create trigger quarantine_lots_touch before update on public.quarantine_lots for each row execute function public.touch_row();
create trigger quarantine_lots_audit after insert or update or delete on public.quarantine_lots for each row execute function public.audit_changes();
revoke execute on function public.quarantine_lots_before_write() from public, anon, authenticated;

alter table public.quarantine_lots enable row level security;
create policy quarantine_lots_read on public.quarantine_lots for select to authenticated using (public.is_member(org_id));
create policy quarantine_lots_insert on public.quarantine_lots for insert to authenticated with check (public.can_edit(org_id));
create policy quarantine_lots_update on public.quarantine_lots for update to authenticated
  using (public.can_edit(org_id)) with check (public.can_edit(org_id));
create policy quarantine_lots_delete on public.quarantine_lots for delete to authenticated using (public.can_edit(org_id));
revoke all on public.quarantine_lots from public, anon, authenticated;
grant select, insert, update, delete on public.quarantine_lots to authenticated;

commit;
