# Phase 5 – Thử trên DEV (thành viên, báo cáo, logo báo giá, nhật ký)

Cập nhật 20/12/2026 07:15 giờ VN. Chỉ chạy trên **DEV** (Ref `fzpkpozzdpblzjasgrlk`). Không đụng Production, không dùng HUESA SMART FARM.
Chạy **sau 0014** (Phase 4). Có **1 migration mới (0015)**: thêm cột "tạm khoá" thành viên, cột logo, 3 hàm quản lý thành viên. Không đổi dữ liệu cũ.

## 1. Sao lưu + chạy 0015
1. Kiểm tra thanh địa chỉ có `fzpkpozzdpblzjasgrlk`.
2. Nếu hôm nay đã sao lưu ngay trước 0014 và chưa nhập thêm gì: dùng lại file đó. Nếu không, chạy lại lệnh pg_dump ở docs/PHASE4-NGHIEM-THU-DEV.md mục 2, đổi tên file thành `la_dev_truoc_phase5.dump`.
3. Dán [20261220000015_members_logo.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/migrations/20261220000015_members_logo.sql) → Run → `Success. No rows returned`.
4. Dán [p5_2_verify_0015.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/acceptance/p5_2_verify_0015.sql) → Run → mục 1–4 đều **PASS**.

## 2. Thử trên app (tải ZIP brotex-wip, giải nén đè, `npm.cmd run dev`, đăng nhập tài khoản chủ)

Đợt 1
1. Menu trái có **Báo cáo** và **Quản trị**. Báo cáo → tab Sản lượng: số booking và số xe tháng này, bảng theo tháng / khách / nhà vận tải / tuyến. Bấm **Xuất Excel** → file có đủ các bảng đó.
2. Tab **Doanh thu & lãi** (chỉ chủ và người được xem giá mua): tổng giá bán, lãi, số "xe thiếu giá". Đổi khoảng ngày (Tháng trước, Năm nay) → số thay đổi theo.
3. Tab **Brotex** và **Đúng hạn** có bảng (có thể trống nếu tháng này chưa có cont / nhắc việc).

Đợt 2
4. **Báo giá → Thông tin in** (nút sửa thông tin công ty) → chọn **Logo** (PNG/JPG) → Lưu. Mở **In** một báo giá: logo ở góc trái.
5. **Quản trị → Thành viên**: thấy danh sách, vai trò. Nếu có tài khoản nhân viên thử: đổi vai trò "Chỉ xem" rồi đổi lại; bấm **Tạm khoá** → người đó đăng nhập thấy "đang bị tạm khoá"; **Mở khoá** → vào lại được.
6. **Quản trị → Nhật ký hoạt động**: thấy các thay đổi 7 ngày qua; lọc theo người và loại dữ liệu.

Trả lời ngắn, ví dụ "1-6 OK", hoặc số mục lỗi kèm 1 ảnh. Chưa có tài khoản nhân viên thì bỏ phần thử ở mục 5.

## Thêm người thật (khi cần)
Supabase → **Authentication → Users → Invite user** (email) → người đó đặt mật khẩu và đăng nhập app một lần → Quản trị → Thành viên → nhập email, chọn vai trò → Thêm.

## Nếu cần quay lại
Dán [20261220000015_members_logo_down.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/brotex-wip/supabase/rollback/20261220000015_members_logo_down.sql) → Run. Lưu ý: logo và trạng thái "tạm khoá" sẽ mất (người bị khoá vào lại được).
