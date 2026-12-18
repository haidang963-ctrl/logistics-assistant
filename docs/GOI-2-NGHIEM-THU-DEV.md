# Gói 1 + Gói 2 – Hướng dẫn chạy migration 0006, 0007, 0008 trên Supabase DEV và thử app

Phạm vi: docs/GOI-1-VA-GOI-2.md (Dang duyệt 19/12 00:48). **Chỉ DEV.** Không chạy trên Production, **không** dùng project HUESA SMART FARM.
Migration chỉ chạy khi Dang tự dán SQL. Claude không có quyền vào Supabase. Không gửi mật khẩu/key vào chat.

Thứ tự bắt buộc: **0006 → 0007 → 0008**. Mỗi file chạy một lần, cả file trong một transaction (lỗi thì không có gì thay đổi; gửi Claude nội dung lỗi, không chạy lại).

## 0. Đã PASS trên local (19/12/2026)
- `supabase/tests/run_db_tests.sh`: bộ test cũ + Gói 1 (0006), Gói 2A (0007, 6 kiểm tra), Gói 2D (0008); mỗi migration rollback rồi chạy lại OK.
- `npm test` (33 test), `npm run build`, `npm run lint` (0 lỗi).
- e2e trên database mới: smoke, polish, phase1-final, responsive, reminders (11), acceptance-2a (11), brotex (20), goi2 (7).
- Script kiểm tra `goi1_2_verify_0006.sql` và `goi2_2_verify_0007_0008.sql`: trước migration FAIL đúng chỗ, sau migration PASS hết, sau rollback FAIL đúng chỗ.

## 1. Đối chiếu Project Ref (bắt buộc)
Ghi chép đang có **hai cách viết** Ref DEV, khác nhau 1 ký tự:
- `fzkpozzdpblzjasgrlk` (trong BROTEX-BAN-GIAO.md)
- `fzpkpozzdpblzjasgrlk` (trong ghi chép dự án 17/12)

Mở Supabase Dashboard → project **logistics-assistant-dev** (tổ chức "Logistics Assistant"), đọc Ref trên thanh địa chỉ
`supabase.com/dashboard/project/<ref>` và tên project góc trên bên trái. Đúng DEV mới làm tiếp. Báo Claude Ref đúng để sửa ghi chép.

## 2. Sao lưu (bắt buộc, một lần trước 0006)
PowerShell (thay `<ref>`, `<mật-khẩu>`):
```powershell
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" "postgresql://postgres.<ref>:<mật-khẩu>@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres" `
  --schema=public --format=custom --no-owner --file="la_dev_truoc_goi1_goi2.dump"
```
File phải lớn hơn 0 KB.

## 3. Chạy 0006 (Gói 1) rồi kiểm tra
Làm đúng bước 3 và 4 của docs/GOI-1-NGHIEM-THU-DEV.md:
dán `supabase/migrations/20261219000006_unit_packing_area_inspection.sql` → Run → `Success. No rows returned`;
rồi dán `supabase/acceptance/goi1_2_verify_0006.sql` → Run → không có FAIL.

## 4. Chạy 0007 (mốc ngày booking → nhắc việc tự động)
SQL Editor → New query → dán **toàn bộ** `supabase/migrations/20261219000007_booking_deadlines_reminders.sql` → Run → `Success. No rows returned`.
- Thêm 3 cột tuỳ chọn vào `bookings`: hạn cut-off, hạn trả rỗng, hết hạn lệnh (để trống).
- Khi booking có ngày này, database tự tạo **1** nhắc việc cho mỗi mốc (nhắc trước 1 ngày, và thông báo trước 2 giờ). Đổi ngày thì nhắc việc dời theo; xoá ngày thì nhắc việc chuyển "Đã huỷ" (không xoá).
- Thêm hàm `save_booking_v2`; hàm `save_booking` cũ giữ nguyên.
- Sửa 2 hàm `check_my_reminders`, `reminder_kind_label`. Vì vậy nếu chạy lại script cũ `2a_2_verify_after.sql`, 2 hàm này sẽ báo khác bản 0003: **đúng như dự kiến**, không phải lỗi.
- Không sửa dữ liệu cũ, không đụng nhắc việc đã có.

## 5. Chạy 0008 (danh sách tài xế)
New query → dán **toàn bộ** `supabase/migrations/20261219000008_drivers.sql` → Run → `Success. No rows returned`.
- Tạo bảng `drivers` (tên, điện thoại, biển số, nhà vận tải), riêng từng tổ chức, có lịch sử. Không xoá được (chỉ thêm/sửa). Không đụng bảng cũ.

## 6. Kiểm tra 0007 + 0008
New query → dán `supabase/acceptance/goi2_2_verify_0007_0008.sql` → Run.
- Dòng 0 là tên tổ chức: đối chiếu đúng DEV.
- Đúng: không có dòng FAIL. Chỉ đọc, không sửa dữ liệu. Có FAIL thì chụp màn hình gửi Claude.

## 7. Thử app (nhánh brotex-wip, nối DEV, dữ liệu `[TEST]`)
`git pull` (hoặc tải ZIP nhánh brotex-wip) → `npm.cmd install` → `npm.cmd run dev` → http://localhost:5173.
1. Thử Gói 1: bước 5 của docs/GOI-1-NGHIEM-THU-DEV.md.
2. **Tổng quan**: 3 ô Nhắc việc quá hạn / hôm nay / Sắp tới (7 ngày); khối **Việc gấp**, **Xe chạy hôm nay và ngày mai** (xe chưa có tài xế viền đỏ), **Cont đang neo** (chỉ hiện khi có cont neo). Không còn "Cập nhật gần đây".
3. Mở booking `[TEST]` → Sửa → khối **Mốc hạn**: nhập Hạn cut-off (vd ngày mai 17:00) → Lưu. Vào **Nhắc việc**: có nhắc "Giao hàng trước cut-off · BK-…", nguồn tự động, Deadline không sửa được ở đây. Sửa lại ngày trong booking → nhắc việc dời theo. Xoá ngày → nhắc việc thành "Đã huỷ".
4. **Thêm nhắc việc** tay: chỉ 4 loại (Đặt xe, Giao hàng trước cut-off, Hạn trả rỗng, Hết hạn lệnh / hết miễn phí neo); không còn ô "Nhắc trước"; dòng xem trước ghi giờ nhắc (trước 1 ngày) và (trước 2 giờ).
5. Cont Brotex (BK-2612-0003): 2 ô **Đóng hàng** / **Giao hàng**, tài xế sau cùng; "Đổi tài xế" sửa ngay trong ô; "Huỷ chuyến" hỏi lý do; lần cũ xem ở "Xem lịch sử".
6. **Dữ liệu → Tài xế**: thêm 1 tài xế `[TEST]` (tên, SĐT, biển số, NVT). Sau đó ở ô Tài xế (sửa xe/cont, form booking, ô Brotex) chọn tên → SĐT và biển số tự điền.
7. Trên điện thoại (hoặc thu nhỏ cửa sổ): **Tạo booking** chỉ hiện các ô bắt buộc; phần còn lại sau nút **Thêm chi tiết**.

Nếu app mở trước khi chạy 0007/0008: app vẫn chạy; chỉ việc lưu mốc ngày trong booking báo cần chạy 0007, và danh sách tài xế báo chưa có bảng.

## 8. Quay lại (nếu cần) – ngược thứ tự: 0008 → 0007 → 0006
- `supabase/rollback/20261219000008_drivers_down.sql`: **mất** danh sách tài xế (tài xế đã ghi trên xe/cont vẫn còn).
- `supabase/rollback/20261219000007_booking_deadlines_reminders_down.sql`: **mất** 3 mốc ngày trong booking; nhắc việc đã sinh ra từ đó **giữ lại** (thành nhắc việc thường); 2 hàm trả về đúng bản 0003.
- `supabase/rollback/20261219000006_unit_packing_area_inspection_down.sql`: xem bước 6 của GOI-1-NGHIEM-THU-DEV.md.
Sau rollback chạy lại script kiểm tra: FAIL "KHÔNG CÓ" là đúng (đã gỡ sạch). Dữ liệu khác giữ nguyên.

Lên Production: **chưa được duyệt**, làm riêng sau.
