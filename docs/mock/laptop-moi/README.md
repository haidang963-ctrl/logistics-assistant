# Mẫu giao diện laptop mới (22/12/2026)

Chỉ là bản mẫu, dữ liệu giả, CHƯA sửa app. Điện thoại giữ nguyên. Chờ Dang duyệt đủ rồi triển khai một lần.
Mở mau.html bằng trình duyệt để bấm thử (`#o=0009`, `#o=0007`, `#o=0004`, `#o=0008`, `#n=Import`, `#o=0009&tab=phi`).

| Hình | Trạng thái |
|---|---|
| 01 Tổng quan | Dang đã duyệt |
| 06 Chi phí | Đã duyệt nội dung thẻ; kiểu tệp hồ sơ chờ duyệt |
| 07 Nhắc việc, 08 Khác | Tạm duyệt nội dung thẻ; kiểu tệp hồ sơ chờ duyệt |
| 02–05 thẻ xe 4 loại hình, 09 New Booking, 11 Sửa booking, 10 Tìm kiếm | Chờ duyệt (bản lần 5: 3 thẻ xe nằm ngang, từ 4 xe có thanh trượt; xem 5 xe: `#o=0009&nx=5`) |

Cần migration khi triển khai: Xin CO + Kiểm dịch theo xe; hạn lệnh, hạn trả rỗng, giờ cắt máng theo xe; loại phí mới; loại hình "Khác".

## Dang đã chốt (22/12)
- Thẻ xe: không có khu vực đóng hàng, không có biển số rơ moóc (dữ liệu cũ giữ nguyên, chỉ không hiện). Có dự kiến + thực tế; thực tế tự ghi khi bấm tiến độ, sửa được.
- Đầu booking: ngày dự kiến tự gom từ thẻ xe, trùng ngày giờ thì gộp ("2 xe: ..."), mọi xe giống nhau thì 1 dòng, chưa có ngày thì ghi rõ; từ 4 nhóm thì hiện 3 dòng + "xe khác".
- Khu vực đóng hàng: mọi booking, chọn nhiều (A, B, C) + gõ tay, để trống được; hiện sau tên khách.
- Tối đa 3 thẻ xe một trang, từ 4 xe có thanh trượt ngang; nút + nằm ngay cạnh tên xe cuối cùng; thêm xe xong tự trượt tới xe mới.
