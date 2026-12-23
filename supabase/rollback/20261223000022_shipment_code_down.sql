-- Lùi 0022: mã mới trở lại dạng BK-2612-0001. Các shipment đã có mã HD… giữ nguyên mã.
create or replace function public.assign_booking_code() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_period text; v_no integer;
begin
  if new.booking_code is null or btrim(new.booking_code) = '' then
    v_period := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYMM');
    insert into booking_counters (org_id, period, last_no) values (new.org_id, v_period, 1)
    on conflict (org_id, period) do update set last_no = booking_counters.last_no + 1
    returning last_no into v_no;
    new.booking_code := 'BK-' || v_period || '-' || lpad(v_no::text, 4, '0');
  end if;
  return new;
end $$;
