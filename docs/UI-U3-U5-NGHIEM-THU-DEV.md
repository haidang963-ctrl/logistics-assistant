# U3–U5 (cùng U2): thử một lần trên DEV

Không có migration. Tải ZIP nhánh brotex-wip, giải nén đè (giữ .env.development.local), `npm.cmd run dev` (điện thoại: `npm.cmd run dev -- --host`).
Dữ liệu thử ghi "[TEST]".

1. **New Booking (ô New Booking ở Tổng quan):** form ngắn: Tên khách, Từ / Đến, Khu vực đóng hàng, Số lượng (− / +) + Loại cont, mỗi cont một dòng Số cont | Tài xế. Chọn tài xế có sẵn → hiện SĐT · biển số dưới tên. Gõ tên tài xế mới rồi rời ô → hỏi SĐT, lưu vào danh sách. "Ngày riêng" mở ngày đóng / giao cho riêng cont đó. Ngày đóng / giao chung ở dưới. Lưu → mở trang chi tiết booking mới. Thử 1 booking [TEST] Brotex 2 cont (1 cont có tài xế, 1 cont ngày riêng) → ở chi tiết: cont 1 có lần điều xe đóng hàng, ngày của cont 2 đúng.
2. **"Thêm chi tiết…"** mở form đầy đủ như trước (cut-off, ghi chú…). Sửa booking vẫn là form đầy đủ.
3. **Current Booking (điện thoại):** mỗi cont một dòng, kiểm hoá; "Xem chi tiết tiến độ" mở hàng vòng ngang từng cont + thanh ngày đóng / hôm nay / giao; bấm vòng → tài xế, SĐT, giờ, nút Điều xe / Gọi / Sửa booking.
4. **Booking trên laptop:** cột gọn: Mã (+ trạng thái), Khách · Tuyến, Số lượng, Tóm tắt từng cont, Tiến độ, Chi tiết. Lọc: tìm + Trạng thái + Khách + ngày; "Lọc thêm" mở Loại vận chuyển, Loại xe, Nhà vận tải, Neo.
5. **Báo giá:** 2 ô lớn "Báo giá từ nhà cung cấp" (Tra giá, Giá nhà vận tải, Quyền xem giá mua) và "Báo giá cho khách". Ô Báo giá ở Tổng quan mở thẳng phần khách.

Ảnh cần gửi: New Booking điện thoại (đã nhập 2 cont), Current Booking đã mở tiến độ, bảng Booking laptop, trang Báo giá. Lỗi gì gửi chung một lần.
Còn khác bản vẽ: nút Điều xe trong bảng nhỏ của vòng tròn mở trang chi tiết booking (chưa có form điều xe ngay trong bảng nhỏ).
