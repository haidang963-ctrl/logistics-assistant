-- 0022 (Dang duyệt 23/12/2026): mã shipment mới HD2612-001.
-- HD = Hải Đăng 108 Co., Ltd; 2612 = năm tháng tạo (giờ VN); 001 = số thứ tự trong tháng, quá 999 thì thành 1000.
-- Mã cũ BK-2612-0001 giữ nguyên. Tháng đang dùng đếm tiếp: sau BK-2612-0015 là HD2612-016 (dùng chung booking_counters).
-- Chỉ thay một hàm, không đổi bảng, không đổi dữ liệu. Chạy lại nhiều lần được.
create or replace function public.assign_booking_code() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_period text; v_no integer;
begin
  if new.booking_code is null or btrim(new.booking_code) = '' then
    v_period := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYMM');
    loop
      insert into booking_counters (org_id, period, last_no) values (new.org_id, v_period, 1)
      on conflict (org_id, period) do update set last_no = booking_counters.last_no + 1
      returning last_no into v_no;
      new.booking_code := 'HD' || v_period || '-' || lpad(v_no::text, greatest(3, length(v_no::text)), '0');
      -- khôi phục từ file sao lưu có thể đã đưa mã này vào: lấy số kế
      exit when not exists (select 1 from bookings where org_id = new.org_id and booking_code = new.booking_code);
    end loop;
  end if;
  return new;
end $$;
