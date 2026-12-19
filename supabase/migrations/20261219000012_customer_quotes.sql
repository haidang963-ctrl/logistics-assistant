-- Phase 3B (Dang duyệt mockup 19/12/2026 12:18, docs/PHASE3-BAO-GIA-DE-XUAT.md + docs/phase3-mau/): Báo giá khách hàng.
--   * customer_quotes: one quotation (phiếu) per customer, code BG-YYMM-0001 (per organization and month, VN time),
--     quote date, valid until, VAT text, conditions (printed), internal notes (NEVER printed / exported), status
--     Nháp / Đã gửi / Khách đồng ý / Khách từ chối / Đã huỷ ("Hết hạn" is derived from valid_to, not stored).
--   * customer_quote_lines: route + vehicle type + selling price + the same 5 surcharge columns as supplier_rates
--     (PT xăng dầu %, PT hạ trái tuyến, PT kiểm hoá, Neo xe /ngày, Nâng hạ /lần). NULL = not applicable.
--   * Never deleted: status 'cancelled' instead. Read = any member (selling prices are not secret inside the company);
--     writes ONLY through save_customer_quote / set_customer_quote_status (owner/admin/staff), with version check.
--     Buy prices are not stored here: the screen reads them from supplier_rates, which stays owner + allowed only.
--   * organizations: print header fields (company name, address, tax code, phone, email), changed by the owner
--     (existing org_update policy). Logo comes later.
-- Rollback: supabase/rollback/20261219000012_customer_quotes_down.sql
begin;

alter table public.organizations
  add column if not exists print_name text check (print_name is null or char_length(print_name) <= 200),
  add column if not exists print_address text check (print_address is null or char_length(print_address) <= 300),
  add column if not exists print_tax_code text check (print_tax_code is null or char_length(print_tax_code) <= 30),
  add column if not exists print_phone text check (print_phone is null or char_length(print_phone) <= 50),
  add column if not exists print_email text check (print_email is null or char_length(print_email) <= 100);

create table public.quote_counters (
  org_id  uuid not null references public.organizations(id) on delete cascade,
  period  text not null,
  last_no integer not null default 0,
  primary key (org_id, period)
);
alter table public.quote_counters enable row level security; -- no policies: only the security-definer function writes
revoke all on public.quote_counters from public, anon, authenticated;

create table public.customer_quotes (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  quote_code     text not null,
  customer_id    uuid references public.customers(id) on delete set null,
  customer_name  text not null check (btrim(customer_name) <> '' and char_length(customer_name) <= 200),
  quote_date     date not null default (now() at time zone 'Asia/Ho_Chi_Minh')::date,
  valid_to       date,
  vat_text       text check (vat_text is null or char_length(vat_text) <= 100),
  terms          text check (terms is null or char_length(terms) <= 4000),
  internal_notes text check (internal_notes is null or char_length(internal_notes) <= 4000),
  status         text not null default 'draft' check (status in ('draft','sent','accepted','rejected','cancelled')),
  cancel_reason  text,
  copied_from    uuid references public.customer_quotes(id) on delete set null,
  version        integer not null default 1,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  created_by     uuid references public.profiles(id) default auth.uid(),
  updated_by     uuid references public.profiles(id) default auth.uid(),
  unique (org_id, quote_code),
  check (valid_to is null or valid_to >= quote_date)
);
create index customer_quotes_org_idx on public.customer_quotes (org_id, quote_date desc);

create table public.customer_quote_lines (
  id                uuid primary key default gen_random_uuid(),
  quote_id          uuid not null references public.customer_quotes(id) on delete cascade,
  org_id            uuid not null references public.organizations(id) on delete cascade,
  seq               integer not null,
  route_from        text check (route_from is null or char_length(route_from) <= 200),
  route_to          text check (route_to is null or char_length(route_to) <= 200),
  vehicle_type      text check (vehicle_type is null or char_length(vehicle_type) <= 50),
  price             numeric(16,0) not null check (price >= 0),
  fuel_pct          numeric(5,2) check (fuel_pct is null or (fuel_pct >= 0 and fuel_pct <= 100)),
  off_route_charge  numeric(16,0) check (off_route_charge is null or off_route_charge >= 0),
  inspection_charge numeric(16,0) check (inspection_charge is null or inspection_charge >= 0),
  waiting_charge    numeric(16,0) check (waiting_charge is null or waiting_charge >= 0),
  loading_charge    numeric(16,0) check (loading_charge is null or loading_charge >= 0),
  notes             text check (notes is null or char_length(notes) <= 500),
  unique (quote_id, seq)
);
create index customer_quote_lines_lookup on public.customer_quote_lines (org_id, lower(route_from), lower(route_to));

create trigger customer_quotes_touch before update on public.customer_quotes for each row execute function public.touch_row();
create trigger customer_quotes_audit after insert or update or delete on public.customer_quotes for each row execute function public.audit_changes();

alter table public.customer_quotes enable row level security;
alter table public.customer_quote_lines enable row level security;
create policy customer_quotes_read on public.customer_quotes for select to authenticated using (public.is_member(org_id));
create policy customer_quote_lines_read on public.customer_quote_lines for select to authenticated using (public.is_member(org_id));
revoke all on public.customer_quotes, public.customer_quote_lines from public, anon, authenticated;
grant select on public.customer_quotes, public.customer_quote_lines to authenticated;

-- Save a quotation with all its lines. p_id null = new (code assigned here). Otherwise p_expected_version must match
-- (else PT409). Lines are replaced as a whole. A cancelled quotation cannot be edited. Returns the quotation row.
create function public.save_customer_quote(p_org uuid, p_id uuid, p_expected_version integer, p_quote jsonb, p_lines jsonb)
returns public.customer_quotes
language plpgsql security definer set search_path = public as $$
declare
  v_q public.customer_quotes;
  v_name text := nullif(btrim(p_quote->>'customer_name'), '');
  v_period text;
  v_no integer;
  v_cust uuid;
  l jsonb;
  i integer := 0;
begin
  if not public.can_edit(p_org) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;
  if v_name is null then raise exception 'Chưa chọn khách hàng.' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_lines, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Phiếu báo giá cần ít nhất một tuyến có giá.' using errcode = '22023';
  end if;

  v_cust := (select c.id from customers c where c.org_id = p_org and lower(btrim(c.name)) = lower(v_name) limit 1);
  if p_id is null then
    v_period := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYMM');
    insert into quote_counters (org_id, period, last_no) values (p_org, v_period, 1)
    on conflict (org_id, period) do update set last_no = quote_counters.last_no + 1
    returning last_no into v_no;
    insert into customer_quotes (org_id, quote_code, customer_id, customer_name, quote_date, valid_to, vat_text, terms, internal_notes,
      copied_from)
    values (p_org, 'BG-' || v_period || '-' || lpad(v_no::text, 4, '0'), v_cust, v_name,
      coalesce(nullif(p_quote->>'quote_date', '')::date, (now() at time zone 'Asia/Ho_Chi_Minh')::date),
      nullif(p_quote->>'valid_to', '')::date, nullif(btrim(p_quote->>'vat_text'), ''), nullif(btrim(p_quote->>'terms'), ''),
      nullif(btrim(p_quote->>'internal_notes'), ''),
      (select q.id from customer_quotes q where q.org_id = p_org and q.id = nullif(p_quote->>'copied_from', '')::uuid))
    returning * into v_q;
  else
    select * into v_q from customer_quotes where id = p_id and org_id = p_org for update;
    if not found or v_q.version <> p_expected_version then
      raise exception 'CONFLICT: Phiếu này vừa được người khác cập nhật, vui lòng tải lại.' using errcode = 'PT409';
    end if;
    if v_q.status = 'cancelled' then raise exception 'Phiếu đã huỷ, không sửa được.' using errcode = '22023'; end if;
    update customer_quotes set customer_name = v_name, customer_id = v_cust,
      quote_date = coalesce(nullif(p_quote->>'quote_date', '')::date, v_q.quote_date),
      valid_to = nullif(p_quote->>'valid_to', '')::date, vat_text = nullif(btrim(p_quote->>'vat_text'), ''),
      terms = nullif(btrim(p_quote->>'terms'), ''), internal_notes = nullif(btrim(p_quote->>'internal_notes'), '')
    where id = p_id returning * into v_q;
    delete from customer_quote_lines where quote_id = p_id;
  end if;

  for l in select * from jsonb_array_elements(p_lines) loop
    if nullif(l->>'price', '') is null then continue; end if;
    i := i + 1;
    insert into customer_quote_lines (quote_id, org_id, seq, route_from, route_to, vehicle_type, price, fuel_pct,
      off_route_charge, inspection_charge, waiting_charge, loading_charge, notes)
    values (v_q.id, p_org, i, nullif(btrim(l->>'route_from'), ''), nullif(btrim(l->>'route_to'), ''),
      nullif(btrim(l->>'vehicle_type'), ''), (l->>'price')::numeric, nullif(l->>'fuel_pct', '')::numeric,
      nullif(l->>'off_route_charge', '')::numeric, nullif(l->>'inspection_charge', '')::numeric,
      nullif(l->>'waiting_charge', '')::numeric, nullif(l->>'loading_charge', '')::numeric, nullif(btrim(l->>'notes'), ''));
  end loop;
  if i = 0 then raise exception 'Phiếu báo giá cần ít nhất một tuyến có giá.' using errcode = '22023'; end if;
  return v_q;
end $$;

-- Change status (Đã gửi, Khách đồng ý, Khách từ chối, Đã huỷ, back to Nháp). Cancelling needs a reason.
create function public.set_customer_quote_status(p_id uuid, p_expected_version integer, p_status text, p_reason text default null)
returns public.customer_quotes
language plpgsql security definer set search_path = public as $$
declare v_q public.customer_quotes;
begin
  select * into v_q from customer_quotes where id = p_id for update;
  if not found or not public.can_edit(v_q.org_id) then
    raise exception 'Bạn không có quyền chỉnh sửa dữ liệu.' using errcode = '42501';
  end if;
  if v_q.version <> p_expected_version then
    raise exception 'CONFLICT: Phiếu này vừa được người khác cập nhật, vui lòng tải lại.' using errcode = 'PT409';
  end if;
  if p_status not in ('draft','sent','accepted','rejected','cancelled') then
    raise exception 'Trạng thái không hợp lệ.' using errcode = '22023';
  end if;
  if v_q.status = 'cancelled' then raise exception 'Phiếu đã huỷ.' using errcode = '22023'; end if;
  if p_status = 'cancelled' and nullif(btrim(p_reason), '') is null then
    raise exception 'Cần ghi lý do huỷ.' using errcode = '22023';
  end if;
  update customer_quotes set status = p_status,
    cancel_reason = case when p_status = 'cancelled' then btrim(p_reason) else cancel_reason end
  where id = p_id returning * into v_q;
  return v_q;
end $$;

revoke execute on function public.save_customer_quote(uuid, uuid, integer, jsonb, jsonb) from public, anon;
revoke execute on function public.set_customer_quote_status(uuid, integer, text, text) from public, anon;
grant execute on function public.save_customer_quote(uuid, uuid, integer, jsonb, jsonb) to authenticated;
grant execute on function public.set_customer_quote_status(uuid, integer, text, text) to authenticated;

commit;
