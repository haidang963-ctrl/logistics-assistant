# U1 – Khung app + Tổng quan mới: thử trên DEV

Không có migration. Cập nhật code: tải ZIP nhánh brotex-wip, giải nén đè (giữ file .env.development.local), `npm.cmd run dev`.
Điện thoại: `npm.cmd run dev -- --host`, mở địa chỉ "Network" trên iPhone cùng Wi-Fi.

1. **Laptop, thanh bên:** thứ tự Tổng quan, Booking, Lịch, Báo giá │ Điều xe, Nhắc việc │ Báo cáo, Dữ liệu & Sao lưu, Quản trị (có vạch mỏng giữa nhóm).
2. **Laptop, Tổng quan:** 4 ô New Booking, Current Booking, Lịch, Báo giá; số trên ô: booking tạo hôm nay, booking chưa hoàn thành, báo giá khách đã gửi. Bấm từng ô mở đúng trang. Bên dưới: "Hôm nay cần xử lý" (tối đa 5 dòng, chỉ đặt xe / cut-off / trả rỗng / hạn lệnh – neo) và "Booking cần theo dõi": mỗi dòng có mã + khách + số cont, tóm tắt từng cont (vd "1 neo chờ CO · 1 chờ đóng hàng · 1 đã giao · 1 chưa điều xe"), thanh tiến độ (7 ô Brotex, 5 ô booking thường) và chữ màu "Trễ N ngày: chưa điều xe" / "Làm hàng hôm nay" / "Còn N ngày" / "Đang làm" / "Đã giao"; booking trễ lên đầu. Bản gọn này tính theo ngày làm hàng của booking; trễ theo từng cont và ngày giao có ở bước U2.
3. **Nút xuất:** góc trên: Brotex đóng hàng, Brotex kéo giao ra đúng file như ở trang Booking (lấy các booking chưa hoàn thành); "Xuất toàn bộ" chỉ tài khoản owner thấy, ra file sao lưu.
4. **Điện thoại:** thanh dưới Tổng quan · Booking · Lịch · Báo giá · Thêm; "Thêm" có Điều xe, Nhắc việc (số quá hạn), Quản trị, bật thông báo, đổi mật khẩu, đăng xuất; không còn Báo cáo, Dữ liệu. Tổng quan: 4 ô 2×2, nút xuất bên dưới, "Hôm nay cần xử lý"; không có "Booking cần theo dõi".

Ảnh cần gửi: 1 ảnh Tổng quan laptop, 1 ảnh Tổng quan điện thoại (và ảnh chỗ nào thấy lệch).
