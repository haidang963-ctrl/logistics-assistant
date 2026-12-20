# U2 – Current Booking + chi tiết tiến độ: thử trên DEV

Không có migration. Tải ZIP nhánh brotex-wip, giải nén đè (giữ .env.development.local), `npm.cmd run dev` (điện thoại: `-- --host`).
Mở từ Tổng quan → ô Current Booking (hoặc Booking, lọc "Đang hoạt động").

1. **Điện thoại, thẻ booking:** mã + trạng thái, khách, tuyến · số cont, giờ; mỗi cont một dòng "Cont 1/4 · số cont … trạng thái" (Brotex: chưa điều xe / đang đóng hàng / neo chờ CO n ngày / chờ giao / đang giao / đã giao; trễ thì chữ đỏ), dòng "Kiểm hoá luồng đỏ" nếu có cont tick kiểm hoá. Dưới thẻ: "Xem chi tiết tiến độ" (bình thường ẩn).
2. **Bấm "Xem chi tiết tiến độ":** Tiến độ chung (7 vòng Brotex / 5 vòng booking thường, theo cont chậm nhất, báo "n cont trễ") rồi từng cont: hàng vòng ngang, thanh ngày "Đóng dd/mm ✓ · vạch hôm nay · Giao dd/mm", chữ "Còn n ngày giao" / "Trễ n ngày…" / "Đã giao dd/mm".
3. **Bấm một vòng tròn:** bảng nhỏ: bước đó xong / đang / chưa tới, tài xế · biển số · SĐT, nhà vận tải, giờ; nút "Điều xe" hoặc "Đổi tài xế / cập nhật" (mở trang chi tiết booking như trước), "Gọi …", "Sửa booking".
4. **Laptop:** bảng Booking có thêm cột "Tiến độ" (thanh nhỏ + chữ màu) và nút "Chi tiết" cuối dòng, bấm mở cùng phần tiến độ ngay dưới dòng đó.

Ngày đóng / giao lấy theo thứ tự: Brotex giờ đóng xong / giao xong thực tế → giờ lần điều xe → giờ lấy / giao của xe. Xe chưa có ngày hiện "Chưa có ngày".
Ảnh cần gửi: 1 ảnh thẻ đã mở trên điện thoại, 1 ảnh bảng laptop đã mở "Chi tiết".
