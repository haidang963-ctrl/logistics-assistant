# Nghiệm thu Phase 3A (Giá nhà vận tải + Tra giá) trên DEV

Chỉ chạy trên **DEV** (project logistics-assistant-dev, Project Ref `fzpkpozzdpblzjasgrlk`). Không đụng Production, không dùng project HUESA SMART FARM.
Claude không vào được Supabase: anh tự dán SQL (trên GitHub bấm nút **Copy raw file** → Supabase **SQL Editor → New query** → dán → **Run**).

Migration 0010 (tài xế CCCD/GPLX, khách hàng người liên hệ) vẫn đang chờ. Có thể chạy cùng lúc với 0011: chạy 0010 trước, rồi 0011.

## 1. Đối chiếu Project Ref
Thanh địa chỉ phải là `supabase.com/dashboard/project/fzpkpozzdpblzjasgrlk`, góc trên bên trái là **logistics-assistant-dev**.

## 2. Sao lưu (bắt buộc)
PowerShell **mới** (thay `<mật-khẩu>`, không dán mật khẩu vào chat):
```powershell
cd C:\Users\LENOVO
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" "postgresql://postgres.fzpkpozzdpblzjasgrlk:<mật-khẩu>@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres" `
  --schema=public --format=custom --no-owner --file="C:\Users\LENOVO\la_dev_truoc_0010_0011.dump"
dir C:\Users\LENOVO\la_dev_truoc_0010_0011.dump
```
File phải lớn hơn 0 KB.

## 3. Chạy 0010 rồi kiểm tra (nếu anh đồng ý chạy luôn)
1. Dán [20261219000010_driver_papers_customer_contact.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/migrations/20261219000010_driver_papers_customer_contact.sql) → Run → `Success. No rows returned`.
2. Dán [goi3_2_verify_0010.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/acceptance/goi3_2_verify_0010.sql) → Run → không có FAIL.

## 4. Chạy 0011 rồi kiểm tra
1. Dán [20261219000011_supplier_rates.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/migrations/20261219000011_supplier_rates.sql) → Run → `Success. No rows returned`.
2. Dán [p3a_2_verify_0011.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/acceptance/p3a_2_verify_0011.sql) → Run → mục 1–7 đều **PASS**.

## 5. Thử trên app (localhost, tải lại ZIP nhánh brotex-wip, giải nén đè)
1. **Báo giá → Giá nhà vận tải → Thêm giá NVT**: chọn NVT, thêm 2 tuyến ("Thêm tuyến"), nhập đơn giá và các phụ thu (xăng dầu %, hạ trái tuyến, kiểm hoá, neo xe/ngày, nâng hạ/lần) → Lưu. Mỗi phụ thu là một cột riêng.
2. Thêm giá cùng tuyến cho NVT khác, rẻ hơn. **Tra giá**: nhập điểm lấy, điểm giao, loại xe → NVT rẻ nhất ở đầu, có nhãn "Rẻ nhất".
3. Bấm vào một dòng giá → **Cập nhật giá** → đổi đơn giá → Lưu. Mở lại: bảng lịch sử còn giá cũ. **Huỷ giá** (ghi lý do) → giá đó không còn ở Tra giá.
4. **Quyền xem giá mua** (chỉ anh thấy tab này): đăng nhập tài khoản nhân viên → Báo giá báo "Bạn chưa được xem giá mua". Anh tích "Được xem giá mua" cho nhân viên → nhân viên tải lại thấy giá. Bỏ tích → hết thấy.
5. Dữ liệu thử ghi "[TEST]" ở tên NVT.

## Nếu cần quay lại
- 0011: dán [supabase/rollback/20261219000011_supplier_rates_down.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/rollback/20261219000011_supplier_rates_down.sql) (giá NVT nhập sau 0011 sẽ mất cột phụ thu mới).
- Hoặc khôi phục toàn bộ từ file `la_dev_truoc_0010_0011.dump` (hỏi Claude trước khi làm).
