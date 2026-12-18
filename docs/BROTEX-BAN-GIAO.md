# Brotex – bàn giao (cập nhật 18/12/2026 21:15 giờ VN)

## Đã xong
- Thiết kế đã duyệt: docs/BROTEX-THIET-KE-DA-DUYET.md (mục 2.8), Dang duyệt 18/12 00:01.
- Migration supabase/migrations/20261218000005_brotex.sql (+ _down.sql) đã chạy trên Supabase DEV
  logistics-assistant-dev, Project Ref fzkpozzdpblzjasgrlk, lúc 12:31 18/12. Kiểm tra 42/42 PASS.
  Backup trước khi chạy: la_dev_truoc_brotex.dump trên Desktop của Dang. Snapshot tạm đã xoá.
- Dang test app local (nhánh brotex-wip, nối DEV) mục 1–7 OK lúc 20:51 18/12 (BK-2612-0003).
- Hướng dẫn nghiệm thu DEV: docs/BROTEX-NGHIEM-THU-DEV.md; script supabase/acceptance/brotex_1/2/9.
- Dữ liệu [TEST] còn trên DEV (khách "[TEST] BROTEX KCN PHƯỚC ĐÔNG", booking BK-2612-0003).

## Góp ý của Dang 18/12 20:58–21:09 (đã sửa, commit c0fbd88)
1. Ô lọc Brotex: dòng đầu đổi thành "All booking"; nút "Xoá lọc" luôn hiện (mờ khi không lọc).
2. Nút "Xuất Excel" cho mọi booking (src/lib/bookingExcel.ts): xuất đúng danh sách đang lọc,
   2 sheet Booking + Xe - Container, nội bộ, không giá, không ghi chú nội bộ, tối đa 5000 booking.
   (Excel chung vốn là Phase 4 trong ROADMAP; làm sớm theo yêu cầu của Dang.)

## Việc tiếp theo (cập nhật 19/12 00:52; Duet dừng, chuyển cho phiên gói Pro)
- Dang 19/12 00:48 DUYỆT CẢ Gói 1 và Gói 2, "không cần hỏi lại". Chi tiết từng gói: docs/GOI-1-VA-GOI-2.md.
- Migration chỉ chạy trên DEV (Project Ref fzkpozzdpblzjasgrlk) khi Dang tự dán SQL; không đụng Production, không dùng Supabase HUESA.

### Gói 1 – đã làm
- Migration 0006 supabase/migrations/20261219000006_unit_packing_area_inspection.sql (+ rollback trong supabase/rollback/):
  booking_units.packing_area text (≤100 ký tự), booking_units.inspection boolean default false.
  Đã test local: supabase/tests/run_db_tests.sh có mục 0006 (dữ liệu cũ không đổi, rollback + chạy lại OK), "ALL DB SUITES DONE". CHƯA chạy trên DEV.

### Gói 1 – còn làm (frontend), gợi ý cách làm
1. src/lib/database.types.ts: thêm packing_area, inspection vào BookingUnitRow.
2. src/components/UnitQuickEdit.tsx: thêm ô tích "Kiểm hoá" (mọi booking) và ô "Khu vực đóng hàng" (chỉ khi cont Brotex: truyền prop từ BookingDetail, dựa vào brx.containers). save_booking() liệt kê cột cụ thể nên không ghi đè 2 cột mới.
3. src/lib/bookings.ts BookingFilter: bỏ brotexStage; thêm customer (customer_name), vehicleType (bookings.vehicle_type hoặc booking_units.vehicle_type → danh sách id), supplier (bookings.supplier_name hoặc unit_trips.supplier_name state='active' → id), anchor 'yes'|'no' (brotex_containers_v anchor_days ≥ 1 → in / not in).
4. src/pages/BookingList.tsx: bỏ nút "Xuất Excel Brotex" + ô lọc Brotex (bstage); thêm 4 ô chọn (Khách hàng, Xe/Cont, Nhà vận tải, Neo) lấy từ src/lib/master.ts; Xoá lọc ở cuối thanh lọc. Giữ cột "Neo nhiều nhất" khi org có Brotex.
5. src/lib/bookingExcel.ts viết lại: 1 sheet "Tổng hợp", 19 cột theo docs/GOI-1-VA-GOI-2.md (cột 12 Khu vực đóng hàng, 13 Mục đích).
   Booking thường: mỗi xe 1 dòng (Bắt đầu = pickup_at, Hoàn thành = delivery_at, nhà vận tải = bookings.supplier_name).
   Brotex (unit có trong brotex_containers_v): đúng 2 dòng Đóng hàng / Giao hàng, lấy unit_trips state='active' theo purpose (tài xế sau cùng);
   Bắt đầu = trip_at, Hoàn thành = packed_at / delivered_at; Số ngày neo (anchor_days) chỉ ở dòng Giao hàng.
   Trạng thái 3 giá trị: Cancelled → Huỷ chuyến; Delivered/Completed hoặc đã có delivered_at → Đã giao; còn lại Chưa giao (chỉ trong Excel, app không đổi).
   Booking không có xe: vẫn 1 dòng thông tin booking. Kiểm hoá = "✓". Remark = special_instructions + unit.notes. Không giá, không internal_notes.
6. Xoá src/components/BrotexExportDialog.tsx, src/lib/brotexExcel.ts (+ test), loadBrotexExport/bookingIdsWithStage nếu không còn dùng. Cập nhật test src/lib/bookingExcel.test.ts.
7. Chạy npm run build, npm run lint, npm test, supabase/tests/run_db_tests.sh. Đẩy lên brotex-wip. Viết hướng dẫn DEV cho 0006 (backup, chạy, kiểm tra) giống docs/BROTEX-NGHIEM-THU-DEV.md.

### Gói 2 – chưa làm (Dang đã duyệt cả A, B, C, D)
Xem mục "Gói 2" trong docs/GOI-1-VA-GOI-2.md. A và D cần migration (DEV, Dang dán SQL). Làm sau Gói 1.

## Còn lại
- Commit c0fbd88: build, typecheck, lint, 33 unit test đều qua (18/12 21:15). e2e chưa chạy lại.
- Dang test lại 2 mục trên ở localhost:5173.
- Chưa làm: tiền cược cont, kiểm hoá (chờ Dang duyệt riêng). Chưa đụng Production.
- Không dùng Supabase HUESA. Không gửi mật khẩu/key qua chat.

## Cách chạy local (Windows, thư mục của Dang)
D:\AGENT AI\Logistics Assistant\logistics-assistant-brotex-wip\logistics-assistant-brotex-wip
- File .env.development.local trỏ tới DEV. Chạy: npm.cmd install, rồi npm.cmd run dev (cổng 5173).
