-- 0025 (Dang duyệt 29/12/2026): kích thước lòng thùng (mét) để tính CBM.
-- Loại xe: số chuẩn. Giá nhà vận tải: chỉ ghi khi xe của nhà vận tải đó khác chuẩn (để trống = theo loại xe).
-- Chỉ thêm cột trống, không đổi giá cũ. Điền sẵn số thông dụng cho Cont 20 / 40 / 40HC nếu đang trống. Chạy lại nhiều lần được.
begin;
set local lock_timeout = '10s';

alter table public.vehicle_types add column if not exists len_m numeric(5,2);
alter table public.vehicle_types add column if not exists width_m numeric(5,2);
alter table public.vehicle_types add column if not exists height_m numeric(5,2);
alter table public.supplier_rates add column if not exists len_m numeric(5,2);
alter table public.supplier_rates add column if not exists width_m numeric(5,2);
alter table public.supplier_rates add column if not exists height_m numeric(5,2);

-- Đủ cả ba hoặc trống cả ba; tính bằng mét (chặn gõ nhầm cm)
alter table public.vehicle_types drop constraint if exists vehicle_types_dims;
alter table public.vehicle_types add constraint vehicle_types_dims check (num_nonnulls(len_m, width_m, height_m) = 0
  or (num_nonnulls(len_m, width_m, height_m) = 3 and len_m > 0 and len_m <= 20 and width_m > 0 and width_m <= 5 and height_m > 0 and height_m <= 5));
alter table public.supplier_rates drop constraint if exists supplier_rates_dims;
alter table public.supplier_rates add constraint supplier_rates_dims check (num_nonnulls(len_m, width_m, height_m) = 0
  or (num_nonnulls(len_m, width_m, height_m) = 3 and len_m > 0 and len_m <= 20 and width_m > 0 and width_m <= 5 and height_m > 0 and height_m <= 5));
comment on column public.vehicle_types.len_m is 'Dài lòng thùng (m), số chuẩn của loại xe';
comment on column public.supplier_rates.len_m is 'Dài lòng thùng (m) khi xe của nhà vận tải khác chuẩn; trống = theo loại xe';

update public.vehicle_types t set len_m = d.l, width_m = 2.35, height_m = d.h
from (values ('20', 5.90, 2.39), ('40', 12.03, 2.39), ('40hc', 12.03, 2.69)) d(k, l, h)
where t.len_m is null
  and regexp_replace(regexp_replace(lower(t.name), '[^a-z0-9]', '', 'g'), '^cont(ainer)?|(dc|gp|ft)$', '', 'g') = d.k;

create or replace function public.save_supplier_rate(p_org uuid, p_group uuid, p_expected_version integer, p_rate jsonb)
returns public.supplier_rates
language plpgsql security definer set search_path = public as $$
declare
  v_old public.supplier_rates;
  v_new public.supplier_rates;
  v_name text := nullif(btrim(p_rate->>'supplier_name'), '');
  v_eff date := nullif(p_rate->>'effective_date', '')::date;
  v_num numeric;
begin
  if not public.can_see_buy_price(p_org) then
    raise exception 'Bạn không có quyền xem / sửa giá nhà vận tải.' using errcode = '42501';
  end if;
  if v_name is null then raise exception 'Chưa chọn nhà vận tải.' using errcode = '22023'; end if;
  v_num := nullif(p_rate->>'base_price', '')::numeric;
  if v_num is null or v_num < 0 then raise exception 'Đơn giá không hợp lệ.' using errcode = '22023'; end if;

  if p_group is not null then
    select * into v_old from supplier_rates where org_id = p_org and rate_group_id = p_group and is_current for update;
    if not found or v_old.version_no <> p_expected_version then
      raise exception 'CONFLICT: Giá này vừa được người khác cập nhật, vui lòng tải lại.' using errcode = 'PT409';
    end if;
    update supplier_rates set is_current = false, updated_by = auth.uid(), updated_at = now(),
      expiry_date = case when v_eff is not null and v_old.effective_date is not null and v_eff > v_old.effective_date
                              and (v_old.expiry_date is null or v_old.expiry_date >= v_eff)
                         then v_eff - 1 else v_old.expiry_date end
    where id = v_old.id;
    -- App bản cũ không gửi kích thước: giữ số của lần trước
    if not p_rate ? 'len_m' then
      p_rate := p_rate || jsonb_build_object('len_m', v_old.len_m, 'width_m', v_old.width_m, 'height_m', v_old.height_m);
    end if;
  end if;

  insert into supplier_rates (org_id, rate_group_id, version_no, is_current, supplier_id, supplier_name, route_from, route_to,
    vehicle_type, base_price, fuel_pct, off_route_charge, inspection_charge, waiting_charge, loading_charge, vat_included,
    conditions, effective_date, expiry_date, len_m, width_m, height_m, created_by, updated_by)
  values (p_org, coalesce(p_group, gen_random_uuid()), coalesce(v_old.version_no, 0) + 1, true,
    (select s.id from suppliers s where s.org_id = p_org and lower(btrim(s.name)) = lower(v_name) limit 1), v_name,
    nullif(btrim(p_rate->>'route_from'), ''), nullif(btrim(p_rate->>'route_to'), ''), nullif(btrim(p_rate->>'vehicle_type'), ''),
    v_num, nullif(p_rate->>'fuel_pct', '')::numeric, nullif(p_rate->>'off_route_charge', '')::numeric,
    nullif(p_rate->>'inspection_charge', '')::numeric, nullif(p_rate->>'waiting_charge', '')::numeric,
    nullif(p_rate->>'loading_charge', '')::numeric, coalesce((p_rate->>'vat_included')::boolean, false),
    nullif(btrim(p_rate->>'conditions'), ''), v_eff, nullif(p_rate->>'expiry_date', '')::date,
    nullif(p_rate->>'len_m', '')::numeric, nullif(p_rate->>'width_m', '')::numeric, nullif(p_rate->>'height_m', '')::numeric,
    auth.uid(), auth.uid())
  returning * into v_new;
  return v_new;
end $$;

notify pgrst, 'reload schema';
commit;
