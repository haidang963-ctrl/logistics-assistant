# Nghiệm thu Phase 3 (Giá nhà vận tải, Tra giá, Báo giá khách hàng, Giá trong booking) trên DEV

Chỉ chạy trên **DEV** (project logistics-assistant-dev, Project Ref `fzpkpozzdpblzjasgrlk`). Không đụng Production, không dùng project HUESA SMART FARM.
Claude không vào được Supabase: anh tự dán SQL (trên GitHub bấm nút **Copy raw file** → Supabase **SQL Editor → New query** → dán → **Run**).

Chạy theo thứ tự **0010 → 0011 → 0012 → 0013**, mỗi file xong thì chạy file kiểm tra ngay sau nó. 0010 (tài xế CCCD/GPLX, khách hàng người liên hệ) anh từng bảo khoan: nếu vẫn muốn khoan thì bỏ bước 3, 0011–0013 không cần 0010 (chỉ phần "Tên công ty / Người liên hệ" trên bản in sẽ trống).

## 1. Đối chiếu Project Ref
Thanh địa chỉ phải là `supabase.com/dashboard/project/fzpkpozzdpblzjasgrlk`, góc trên bên trái là **logistics-assistant-dev**.

## 2. Sao lưu (bắt buộc)
PowerShell **mới** (thay `<mật-khẩu>`, không dán mật khẩu vào chat):
```powershell
cd C:\Users\LENOVO
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" "postgresql://postgres.fzpkpozzdpblzjasgrlk:<mật-khẩu>@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres" `
  --schema=public --format=custom --no-owner --file="C:\Users\LENOVO\la_dev_truoc_phase3.dump"
dir C:\Users\LENOVO\la_dev_truoc_phase3.dump
```
File phải lớn hơn 0 KB.

## 3. Chạy 0010 rồi kiểm tra (nếu anh đồng ý chạy luôn)
1. Dán [20261219000010_driver_papers_customer_contact.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/migrations/20261219000010_driver_papers_customer_contact.sql) → Run → `Success. No rows returned`.
2. Dán [goi3_2_verify_0010.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/acceptance/goi3_2_verify_0010.sql) → Run → không có FAIL.

## 4. Chạy 0011 rồi kiểm tra
1. Dán [20261219000011_supplier_rates.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/migrations/20261219000011_supplier_rates.sql) → Run → `Success. No rows returned`.
2. Dán [p3a_2_verify_0011.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/acceptance/p3a_2_verify_0011.sql) → Run → mục 1–7 đều **PASS**.

## 5. Chạy 0012 (Báo giá khách hàng) rồi kiểm tra
1. Dán [20261219000012_customer_quotes.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/migrations/20261219000012_customer_quotes.sql) → Run → `Success. No rows returned`.
2. Dán [p3b_2_verify_0012.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/acceptance/p3b_2_verify_0012.sql) → Run → mục 1–7 đều **PASS**.

## 6. Chạy 0013 (giá bán / giá mua theo xe) rồi kiểm tra
1. Dán [20261219000013_unit_prices.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/migrations/20261219000013_unit_prices.sql) → Run → `Success. No rows returned`.
2. Dán [p3c_2_verify_0013.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/acceptance/p3c_2_verify_0013.sql) → Run → mục 1–5 đều **PASS**.

## 7. Thử trên app (localhost, tải lại ZIP nhánh brotex-wip, giải nén đè)
1. **Báo giá → Giá nhà vận tải → Thêm giá NVT**: chọn NVT, thêm 2 tuyến ("Thêm tuyến"), nhập đơn giá và các phụ thu (xăng dầu %, hạ trái tuyến, kiểm hoá, neo xe/ngày, nâng hạ/lần) → Lưu. Mỗi phụ thu là một cột riêng.
2. Thêm giá cùng tuyến cho NVT khác, rẻ hơn. **Tra giá**: nhập điểm lấy, điểm giao, loại xe → NVT rẻ nhất ở đầu, có nhãn "Rẻ nhất".
3. Bấm vào một dòng giá → **Cập nhật giá** → đổi đơn giá → Lưu. Mở lại: bảng lịch sử còn giá cũ. **Huỷ giá** (ghi lý do) → giá đó không còn ở Tra giá.
4. **Quyền xem giá mua** (chỉ anh thấy tab này): đăng nhập tài khoản nhân viên → Báo giá báo "Bạn chưa được xem giá mua". Anh tích "Được xem giá mua" cho nhân viên → nhân viên tải lại thấy giá. Bỏ tích → hết thấy.
5. **Báo giá khách hàng → Thông tin in** (chỉ anh thấy): nhập tên công ty, địa chỉ, MST, ĐT, email in trên báo giá.
6. **Lập báo giá**: chọn khách, nhập tuyến. Tuyến có giá NVT thì hiện "Giá mua rẻ nhất" và "Lãi" (nền vàng, chỉ người được xem giá mua thấy). Gõ % rồi "Điền giá gợi ý" để điền đơn giá còn trống. Nhập phụ thu từng cột, Điều kiện, Ghi chú nội bộ → **Lập phiếu** (số BG-2612-0001).
7. **In / PDF** (mở tab mới, bấm "In / Lưu PDF", chọn A4 Ngang) và **Xuất Excel**: kiểm tra KHÔNG có giá mua, lãi, ghi chú nội bộ.
8. Đổi trạng thái (Đã gửi khách, Khách đồng ý…), **Sao chép phiếu**, **Huỷ phiếu** (phải ghi lý do, phiếu huỷ không sửa được).
9. **Giá trong booking**: Sửa booking có khách + điểm lấy + điểm giao đã có báo giá → dưới mục 3 hiện "Giá đã báo khách … · Giá NVT rẻ nhất … · Lãi dự kiến" (chỉ gợi ý, không tự điền).
10. Trong booking bấm **Cập nhật** một xe → phần **Giá**: "Lấy theo báo giá" điền Giá bán, "Giá NVT rẻ nhất" điền Giá mua, hiện Lãi dự kiến → Lưu. Thẻ xe hiện Giá bán / Giá mua / Lãi. Cont Brotex: giá mua riêng cho lần Đóng hàng và lần Giao hàng.
11. Nhân viên chưa được anh cho xem giá mua: chỉ thấy và sửa Giá bán.
12. Dữ liệu thử ghi "[TEST]" ở tên NVT / khách.

## Nếu cần quay lại
- 0013: dán [supabase/rollback/20261219000013_unit_prices_down.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/rollback/20261219000013_unit_prices_down.sql) (mất giá bán / giá mua đã nhập theo xe).
- 0012: dán [supabase/rollback/20261219000012_customer_quotes_down.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/rollback/20261219000012_customer_quotes_down.sql) (mất các phiếu báo giá đã lập).
- 0011: dán [supabase/rollback/20261219000011_supplier_rates_down.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/rollback/20261219000011_supplier_rates_down.sql) (giá NVT nhập sau 0011 sẽ mất cột phụ thu mới).
- Hoặc khôi phục toàn bộ từ file `la_dev_truoc_phase3.dump` (hỏi Claude trước khi làm).
