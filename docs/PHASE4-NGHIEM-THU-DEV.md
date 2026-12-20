# Phase 4 – Thử trên DEV (sao lưu / khôi phục Excel)

Cập nhật 20/12/2026 00:55 giờ VN. Chỉ chạy trên **DEV** (logistics-assistant-dev, Ref `fzpkpozzdpblzjasgrlk`). Không đụng Production, không dùng HUESA SMART FARM.
Có **1 migration mới (0014)**: chỉ thêm hàm khôi phục, không thêm bảng, không đổi dữ liệu cũ.

## 1. Đối chiếu Project Ref
Thanh địa chỉ phải là `supabase.com/dashboard/project/fzpkpozzdpblzjasgrlk`, góc trên trái là **logistics-assistant-dev**.

## 2. Sao lưu database (bắt buộc)
PowerShell **mới** (thay `<mật-khẩu>`, không dán mật khẩu vào chat):
```powershell
cd C:\Users\LENOVO
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" "postgresql://postgres.fzpkpozzdpblzjasgrlk:<mật-khẩu>@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres" `
  --schema=public --format=custom --no-owner --file="C:\Users\LENOVO\la_dev_truoc_phase4.dump"
dir C:\Users\LENOVO\la_dev_truoc_phase4.dump
```
File phải lớn hơn 0 KB.

## 3. Chạy 0014 rồi kiểm tra
1. Dán [20261220000014_backup_restore.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/migrations/20261220000014_backup_restore.sql) (nút **Copy raw file**) → SQL Editor → Run → `Success. No rows returned`.
2. Dán [p4_2_verify_0014.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/acceptance/p4_2_verify_0014.sql) → Run → mục 1–4 đều **PASS**.

## 4. Thử trên app
Tải ZIP nhánh brotex-wip, giải nén đè (giữ .env.development.local), `npm.cmd run dev`, đăng nhập tài khoản **chủ** → **Dữ liệu & Sao lưu → Sao lưu / Khôi phục**.

Đợt 1
1. Bấm **Tải file sao lưu** → mở file Excel: có sheet "Thông tin" và các sheet Khách hàng, Booking, Xe - Container, Nhắc việc…; giờ dạng DD/MM/YYYY HH:mm.
2. Tick **Kèm lịch sử thay đổi** → tải lần nữa → có thêm sheet "Lịch sử thay đổi". Khung "Lịch sử xuất file" có 2 dòng.
3. **Khôi phục**: chọn file vừa tải → **Gộp** → **Kiểm tra** → bảng xem trước: cột Thêm và Sửa đều 0 (file giống dữ liệu hiện tại).

Đợt 2 (dùng dữ liệu [TEST])
4. Trong app, sửa 1 booking [TEST] (ví dụ đổi ghi chú). Khôi phục bằng file cũ, chọn **Toàn bộ** → Kiểm tra → Booking: Sửa 1 → bấm **Khôi phục** → app tự tải thêm 1 file sao lưu trước, rồi khôi phục. Booking đó trở về như trong file.
5. Tạo 1 booking [TEST] mới (không có trong file). Khôi phục **Toàn bộ** bằng file cũ → xem trước cột "Huỷ / ngưng" của Booking là 1 → Khôi phục → booking mới thành **Đã huỷ** (không bị xoá). Nhắc việc tạo sau lúc tải file cũng thành Đã huỷ; muốn lấy lại thì khôi phục **Gộp** bằng file app vừa tự tải.

Trả lời ngắn, ví dụ "1-5 OK", hoặc số mục lỗi kèm 1 ảnh.

## Ghi chú
- Chỉ **chủ tổ chức** thấy nút Khôi phục; quản trị viên chỉ tải được file sao lưu.
- Khôi phục chạy một lần duy nhất ở database: lỗi một dòng là huỷ hết, dữ liệu không đổi. Bấm "Kiểm tra" để xem trước dòng lỗi.
- Không khôi phục: Lần điều xe Brotex và Lịch sử thay đổi (chỉ có trong file để xem). Giá NVT: chỉ thêm bản giá còn thiếu, không sửa lịch sử giá.
- Mẫu Excel riêng theo khách (4C): chưa làm vì hiện chỉ có Brotex (đã có Excel riêng). Khi có khách mới cần mẫu, gửi file mẫu khách đang dùng.

## Nếu cần quay lại
Dán [20261220000014_backup_restore_down.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/rollback/20261220000014_backup_restore_down.sql) → Run (chỉ xoá các hàm khôi phục, không đụng dữ liệu).
