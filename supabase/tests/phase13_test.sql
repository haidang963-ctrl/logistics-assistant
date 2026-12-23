-- Đổi mã BK cũ thành HD (migration 0023), chạy sau khi có dữ liệu mã BK. Throwaway database only.
\set ON_ERROR_STOP 1
do $$ begin
  assert (select array_agg(booking_code order by booking_code) = array['HD2611-1000', 'HD2612-001', 'HD2612-008', 'KH-RIENG-1'] from bookings), 'mã shipment';
  assert (select count(*) = 1 from reminders where title = 'Hạn trả rỗng · HD2612-008 · Xe 2' and notes = 'xem HD2612-001 và HD2611-1000, số ngoài BK-26-1'), 'nhắc việc';
  assert (select status = 'done' and completed_at = '2026-12-20 10:00+07' from reminders where title like 'Hạn trả%'), 'việc đã xong giữ nguyên giờ xong';
  assert (select title = 'Quá hạn: HD2612-008' and body = 'HD2612-008 · KH' from notifications), 'thông báo';
  assert (select count(*) = 1 from audit_logs where field = 'booking_code' and old_value = 'BK-2612-0008' and new_value = 'HD2612-008'), 'lịch sử ghi mã cũ';
end $$;
\echo 'ALL PHASE 13 DATABASE TESTS PASSED'
