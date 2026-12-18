# Gói 1 – Hướng dẫn chạy migration 0006 trên Supabase DEV và thử app

Phạm vi: Gói 1 (docs/GOI-1-VA-GOI-2.md). **Chỉ DEV.** Không chạy trên Production, **không** dùng project HUESA SMART FARM.
Migration chỉ chạy khi Dang tự dán SQL. Claude không có quyền vào Supabase.

## 0. Đã PASS trên local (19/12/2026)
- `supabase/tests/run_db_tests.sh`: mục 0006 (dữ liệu cũ không đổi, giới hạn 100 ký tự, rollback rồi chạy lại OK) + toàn bộ bộ test cũ.
- `npm test` (vitest), `npm run build`, `npm run lint`.
- `e2e/brotex.mjs` (19 bước): ô Khu vực đóng hàng + Kiểm hoá, 4 bộ lọc mới, Excel 1 sheet 19 cột; cùng các bộ e2e Phase 1 / 2A.
- `supabase/acceptance/goi1_2_verify_0006.sql`: thử trước 0006 (FAIL đúng chỗ), sau 0006 (PASS), sau rollback (FAIL đúng chỗ).

## 1. Đối chiếu Project Ref (bắt buộc)
Ghi chép đang có **hai cách viết** Ref DEV, khác nhau 1 ký tự:
- `fzkpozzdpblzjasgrlk` (ghi trong BROTEX-BAN-GIAO.md)
- `fzpkpozzdpblzjasgrlk` (ghi trong ghi chép dự án ngày 17/12)

Trước khi dán SQL: mở Supabase Dashboard → project **logistics-assistant-dev** (tổ chức "Logistics Assistant"),
đọc Ref trên thanh địa chỉ `supabase.com/dashboard/project/<ref>`, và nhìn tên project góc trên bên trái.
Đúng project DEV thì mới làm tiếp. (Nhờ Claude sửa lại ghi chép cho đúng Ref thật.)

## 2. Sao lưu (bắt buộc)
PowerShell, như lần Brotex (thay `<ref>`, `<mật-khẩu>`, host pooler `aws-1-ap-southeast-1.pooler.supabase.com`):
```powershell
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" "postgresql://postgres.<ref>:<mật-khẩu>@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres" `
  --schema=public --format=custom --no-owner --file="la_dev_truoc_goi1.dump"
```
File phải lớn hơn 0 KB. Không gửi file hay mật khẩu vào chat.

## 3. Chạy migration 0006
SQL Editor → New query → dán **toàn bộ** `supabase/migrations/20261219000006_unit_packing_area_inspection.sql` → Run.
- Đúng: `Success. No rows returned`.
- Cả file trong một transaction: lỗi thì không có gì thay đổi. Gửi Claude nội dung lỗi, không chạy lại.
- Chỉ **thêm** 2 cột tuỳ chọn vào `booking_units`: `packing_area` (chữ, ≤ 100 ký tự, để trống) và `inspection` (đúng/sai, mặc định sai). Không sửa dữ liệu cũ.

## 4. Kiểm tra (goi1_2)
New query → dán `supabase/acceptance/goi1_2_verify_0006.sql` → Run.
- Dòng 0 là tên tổ chức: đối chiếu đúng DEV.
- Đúng: không có dòng FAIL; dòng 4 ghi "0 đã có khu vực đóng hàng hoặc kiểm hoá".
- Chụp màn hình gửi Claude nếu có FAIL.

## 5. Thử app (nhánh brotex-wip, nối DEV, dữ liệu `[TEST]`)
`git pull` (hoặc tải ZIP nhánh brotex-wip) → `npm.cmd install` → `npm.cmd run dev` → http://localhost:5173.
1. Danh sách Booking: **không còn** nút "Xuất Excel Brotex" và ô "All booking". Thanh lọc có: Trạng thái, Loại vận chuyển, Khách hàng, Loại xe/cont, Nhà vận tải, Neo, ngày; **Xoá lọc** ở cuối.
2. Lọc **Khách hàng** = `[TEST] BROTEX KCN PHƯỚC ĐÔNG` → chỉ còn booking Brotex. **Neo** = Có neo → chỉ booking có cont neo ≥ 1 ngày. **Nhà vận tải** = nhà vận tải của một lần đóng/giao → booking Brotex đó hiện ra.
3. Mở BK-2612-0003 → **Cập nhật** một cont → có ô **Khu vực đóng hàng** và ô tích **Kiểm hoá** → lưu → thẻ cont hiện "Khu vực đóng hàng" và "Có kiểm hoá"; Lịch sử ghi "Khu vực đóng hàng", "Kiểm hoá".
4. Booking khách thường → Cập nhật xe → chỉ có **Kiểm hoá** (không có Khu vực đóng hàng).
5. **Xuất Excel** → file `BOOKING_NOI-BO_xuat-….xlsx`, 1 sheet "Tổng hợp", 19 cột. Cont Brotex: đúng 2 dòng Đóng hàng / Giao hàng, tài xế sau cùng; số ngày neo chỉ ở dòng Giao hàng. Xe thường: 1 dòng, Mục đích "Giao hàng" / "Giao hàng xuất" / "Giao hàng nhập". Trạng thái: Chưa giao / Đã giao / Huỷ chuyến. Không có giá, không có ghi chú nội bộ.

Nếu app mở trước khi chạy 0006: danh sách, chi tiết và Excel vẫn chạy (2 cột mới để trống); chỉ việc **tích Kiểm hoá / nhập Khu vực đóng hàng** sẽ báo lỗi cho tới khi chạy 0006.

## 6. Quay lại (nếu cần)
Dán `supabase/rollback/20261219000006_unit_packing_area_inspection_down.sql` → Run, rồi chạy lại bước 4: dòng 1, 2, 3 FAIL "KHÔNG CÓ" là đúng (đã gỡ sạch).
**Mất** khi rollback: mọi giá trị Khu vực đóng hàng và Kiểm hoá đã nhập. Dữ liệu khác giữ nguyên.

Lên Production: **chưa được duyệt**, làm riêng sau.
