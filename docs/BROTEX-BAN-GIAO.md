# Brotex – bàn giao (cập nhật 19/12/2026 giờ VN, phiên Pro)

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

### Gói 1 – XONG (phiên Pro, 19/12 ~01:30 giờ VN)
- Migration 0006 supabase/migrations/20261219000006_unit_packing_area_inspection.sql (+ rollback): booking_units.packing_area (≤100 ký tự), booking_units.inspection (mặc định false). CHƯA chạy trên DEV.
- Hướng dẫn DEV: docs/GOI-1-NGHIEM-THU-DEV.md (đối chiếu Ref, backup, chạy 0006, kiểm tra supabase/acceptance/goi1_2_verify_0006.sql, thử app, rollback).
- Màn hình cont (UnitQuickEdit): ô tích "Kiểm hoá" (mọi booking), ô "Khu vực đóng hàng" (chỉ cont Brotex). Thẻ cont hiện 2 giá trị; lịch sử ghi tiếng Việt. Chỉ gửi cột đã đổi (trước 0006 app vẫn chạy, chỉ việc tích/nhập 2 ô mới báo lỗi).
- Danh sách booking: bỏ "Xuất Excel Brotex" + ô lọc Brotex; thêm lọc Khách hàng, Loại xe/cont (cả loại của từng xe), Nhà vận tải (cả NVT lần đóng/giao đang thực hiện của Brotex), Neo (Có neo ≥1 ngày / Không neo; chỉ hiện khi tổ chức có khách Brotex). Xoá lọc ở cuối thanh. Giữ cột "Neo nhiều nhất".
- Excel (src/lib/bookingExcel.ts): 1 sheet "Tổng hợp", 19 cột. Booking thường mỗi xe 1 dòng; Brotex mỗi cont 2 dòng Đóng/Giao, lần điều xe đang thực hiện mới nhất; neo chỉ ở dòng Giao ("N (tạm tính)" khi chưa giao). Trạng thái: Huỷ chuyến (xe hoặc booking huỷ) / Đã giao (xe Delivered/Completed; Brotex dòng Đóng = đã có giờ đóng, dòng Giao = đã có giờ giao) / Chưa giao.
- Đã xoá BrotexExportDialog.tsx, brotexExcel.ts (+test), bookingIdsWithStage, loadBrotexExport.
- Kiểm tra: build, lint (0 lỗi), vitest, run_db_tests.sh, toàn bộ e2e (smoke, polish, phase1-final, responsive, reminders, acceptance-2a, brotex 19 bước) PASS. e2e/brotex.mjs đã thêm vào npm run test:e2e.

### Gói 2 – tiến độ (phiên Pro)
- B XONG: Tổng quan 3 khối (src/pages/Dashboard.tsx): Việc gấp = nhắc quá hạn + hôm nay của tôi, chỉ 4 loại (MAIN_KINDS trong src/lib/reminders.ts), đỏ khi quá hạn, gộp "Cần chú ý"; Xe chạy hôm nay và ngày mai (loadDispatch 2 ngày, viền đỏ + "Chưa có tài xế"); Cont đang neo (loadAnchoredContainers, chỉ hiện khi có). Giữ 3 ô: Nhắc việc quá hạn, Nhắc việc hôm nay, Sắp tới (7 ngày). Bỏ "Cập nhật gần đây".
- C XONG: thẻ cont Brotex (src/components/BrotexContainer.tsx, TripBox): 2 ô Đóng hàng / Giao hàng, tài xế sau cùng; "Điều xe …" / "Đổi tài xế" sửa ngay trong ô (database vẫn dùng add_trip / replace_trip, lần cũ "Đã thay"); "Huỷ chuyến" có lý do; lịch sử sau nút "Xem lịch sử". Bỏ số lần, nhãn trạng thái lần điều xe. Không cần migration.
- e2e/brotex.mjs cập nhật theo giao diện mới (20 bước PASS).
- A, D: đang làm (xem dưới).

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
