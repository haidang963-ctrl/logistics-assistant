# Phase 2B – Thử trên DEV (lịch + thông báo trên máy)

Cập nhật 20/12/2026 00:30 giờ VN. **Không cần chạy SQL**: 2B không có migration mới (DEV vẫn 0001–0013).

## Chuẩn bị (1 lần)
1. Tải ZIP nhánh **brotex-wip**, giải nén đè vào thư mục code cũ, **giữ file .env.development.local**.
2. PowerShell → cd vào thư mục → `npm.cmd run dev` → mở http://localhost:5173 bằng Chrome hoặc Edge trên laptop.
3. Dữ liệu thử ghi "[TEST]".

## Đợt 1 – Lịch (laptop)
1. Menu trái có **Lịch** ngay dưới "Nhắc việc". Mở ra: tháng này, hàng đầu là T2…CN, ngày hôm nay tô tròn đậm.
2. Bấm một ngày trong tháng, rồi bấm **Nhắc việc mới**: Deadline điền sẵn ngày đó lúc 09:00. Lưu một nhắc việc "[TEST] lịch" → hiện trong ô đúng ngày.
3. Bấm vào nhắc việc trên lịch → mở chi tiết như trang Nhắc việc (hoàn thành / hoãn / sửa). Thử **Ngày / Tuần / Tháng**, mũi tên ‹ › và **Hôm nay**.
4. Booking [TEST] có giờ lấy / giao hàng của xe: hiện trên lịch màu **xanh lá, viền nét đứt**. Bỏ tick **Giờ xe** thì ẩn đi. Bấm vào giờ xe → mở booking.

## Đợt 2 – Thông báo trên máy (laptop)
5. Bấm chuông → **Bật thông báo trên máy này** → Chrome hỏi → **Cho phép** → hiện một thông báo thử ở góc màn hình.
6. Tạo nhắc việc "[TEST] thông báo" có Deadline **2 phút trước giờ hiện tại** (thành quá hạn). Trong vòng 60 giây hiện thông báo hệ thống "Quá hạn: [TEST] thông báo". Bấm vào → app mở đúng nhắc việc đó.
7. Bấm F5 tải lại trang, chờ 1 phút: thông báo cũ **không** hiện lại.

Trả lời ngắn, ví dụ "1-7 OK" hoặc "4 lỗi" kèm 1 ảnh màn hình chỗ lỗi.

## Giới hạn (đúng như đề xuất đã duyệt)
- Thông báo chỉ hiện khi app / tab đang mở (kể cả chạy nền). Đóng hẳn app thì không có.
- Windows: chế độ *Focus assist / Do not disturb* có thể ẩn thông báo.
- Điện thoại: chỉ thử được khi app đã lên web thật (bước Production), vì localhost chỉ chạy trên laptop. iPhone cần **thêm app vào Màn hình chính** (iOS 16.4 trở lên) mới có thông báo.
