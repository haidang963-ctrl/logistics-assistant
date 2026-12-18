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

## Việc tiếp theo (19/12 00:44, Duet còn ~15 USD, dừng việc nặng)
- Gói 1 (Excel chung 1 sheet, bộ lọc mới, migration nhỏ packing_area + inspection): Dang ĐÃ DUYỆT 19/12 00:34, chưa làm. Chi tiết: docs/GOI-1-VA-GOI-2.md.
- Gói 2 (tinh gọn: A nhắc việc 4 loại, B tổng quan 3 khối, C màn hình cont Brotex 2 ô, D danh sách tài xế): mới đề xuất, Dang chưa chọn mục.
- Lịch đề xuất: 19/12 sau 08:40 làm Gói 1 + B + C; 20/12 làm A + D. Migration chỉ chạy trên DEV fzkpozzdpblzjasgrlk sau khi Dang xác nhận; Dang tự dán SQL.
- Nút Xoá lọc chuyển lên cạnh bộ lọc; nút "Xuất Excel Brotex" và ô lọc Brotex sẽ bỏ (thuộc Gói 1).

## Còn lại
- Commit c0fbd88: build, typecheck, lint, 33 unit test đều qua (18/12 21:15). e2e chưa chạy lại.
- Dang test lại 2 mục trên ở localhost:5173.
- Chưa làm: tiền cược cont, kiểm hoá (chờ Dang duyệt riêng). Chưa đụng Production.
- Không dùng Supabase HUESA. Không gửi mật khẩu/key qua chat.

## Cách chạy local (Windows, thư mục của Dang)
D:\AGENT AI\Logistics Assistant\logistics-assistant-brotex-wip\logistics-assistant-brotex-wip
- File .env.development.local trỏ tới DEV. Chạy: npm.cmd install, rồi npm.cmd run dev (cổng 5173).
