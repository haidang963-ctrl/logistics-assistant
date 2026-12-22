# Mẫu giao diện laptop mới (22/12/2026)

Chỉ là bản mẫu, dữ liệu giả, CHƯA sửa app. Điện thoại giữ nguyên. Chờ Dang duyệt đủ rồi triển khai một lần.
Mở mau.html bằng trình duyệt để bấm thử (`#o=0009`, `#o=0007`, `#o=0004`, `#o=0008`, `#n=Import`, `#o=0009&tab=phi`).

| Hình | Trạng thái |
|---|---|
| 01 Tổng quan | Dang đã duyệt |
| 06 Chi phí | Đã duyệt nội dung thẻ; kiểu tệp hồ sơ chờ duyệt |
| 07 Nhắc việc, 08 Khác | Tạm duyệt nội dung thẻ; kiểu tệp hồ sơ chờ duyệt |
| 02–05 thẻ xe 4 loại hình, 09 New Booking, 11 Sửa booking, 10 Tìm kiếm | Chờ duyệt (bản lần 3: 3 thẻ xe nằm ngang, từ 4 xe có thanh trượt; xem 5 xe: `#o=0009&nx=5`) |

Cần migration khi triển khai: Xin CO + Kiểm dịch theo xe; hạn lệnh, hạn trả rỗng, giờ cắt máng theo xe; loại phí mới; loại hình "Khác".
