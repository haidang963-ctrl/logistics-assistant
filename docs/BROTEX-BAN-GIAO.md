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

## Còn lại
- Commit c0fbd88: build, typecheck, lint, 33 unit test đều qua (18/12 21:15). e2e chưa chạy lại.
- Dang test lại 2 mục trên ở localhost:5173.
- Chưa làm: tiền cược cont, kiểm hoá (chờ Dang duyệt riêng). Chưa đụng Production.
- Không dùng Supabase HUESA. Không gửi mật khẩu/key qua chat.

## Cách chạy local (Windows, thư mục của Dang)
D:\AGENT AI\Logistics Assistant\logistics-assistant-brotex-wip\logistics-assistant-brotex-wip
- File .env.development.local trỏ tới DEV. Chạy: npm.cmd install, rồi npm.cmd run dev (cổng 5173).
