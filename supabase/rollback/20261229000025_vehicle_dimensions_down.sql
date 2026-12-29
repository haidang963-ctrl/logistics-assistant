-- Lùi 0025: bỏ kích thước lòng thùng (mất các số Dài / Rộng / Cao đã nhập), hàm lưu giá về như 0011. Giá và loại xe giữ nguyên.
begin;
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
  end if;

  insert into supplier_rates (org_id, rate_group_id, version_no, is_current, supplier_id, supplier_name, route_from, route_to,
    vehicle_type, base_price, fuel_pct, off_route_charge, inspection_charge, waiting_charge, loading_charge, vat_included,
    conditions, effective_date, expiry_date, created_by, updated_by)
  values (p_org, coalesce(p_group, gen_random_uuid()), coalesce(v_old.version_no, 0) + 1, true,
    (select s.id from suppliers s where s.org_id = p_org and lower(btrim(s.name)) = lower(v_name) limit 1), v_name,
    nullif(btrim(p_rate->>'route_from'), ''), nullif(btrim(p_rate->>'route_to'), ''), nullif(btrim(p_rate->>'vehicle_type'), ''),
    v_num, nullif(p_rate->>'fuel_pct', '')::numeric, nullif(p_rate->>'off_route_charge', '')::numeric,
    nullif(p_rate->>'inspection_charge', '')::numeric, nullif(p_rate->>'waiting_charge', '')::numeric,
    nullif(p_rate->>'loading_charge', '')::numeric, coalesce((p_rate->>'vat_included')::boolean, false),
    nullif(btrim(p_rate->>'conditions'), ''), v_eff, nullif(p_rate->>'expiry_date', '')::date, auth.uid(), auth.uid())
  returning * into v_new;
  return v_new;
end $$;
alter table public.supplier_rates drop constraint if exists supplier_rates_dims, drop column if exists len_m, drop column if exists width_m, drop column if exists height_m;
alter table public.vehicle_types drop constraint if exists vehicle_types_dims, drop column if exists len_m, drop column if exists width_m, drop column if exists height_m;
notify pgrst, 'reload schema';
commit;
