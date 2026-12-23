# Đề xuất chỉnh app điện thoại theo bản laptop (23/12/2026)

**Dang DUYỆT 23/12 toàn bộ A1–A4, B1–B22, kèm lịch chọn ngày bấm vào ô là hiện (laptop + điện thoại). Đã sửa app.** Trước đó đã chạy app cũ ở cỡ iPhone (390 px) với dữ liệu giả, so từng trang với laptop. Hình 1–8 trong thư mục này là mẫu (mau.html), dữ liệu giả.
Không cần migration: dùng migration 0021 đã chạy. Laptop giữ nguyên, trừ lịch chọn ngày.

## A. Lệch dữ liệu với laptop (nên làm trước)
| Số | Hiện tại trên điện thoại | Đề xuất |
|---|---|---|
| A1 | Tạo booking Brotex từ điện thoại: Xin CO không bật, laptop mất bước Neo chờ CO (đã thử) | Brotex tự bật Xin CO như laptop |
| A2 | Thêm xe vào booking nhập đã có hạn: xe mới không có hạn trả rỗng (đã thử) và không có ô để nhập | Hạn theo từng xe; xe thêm sau chép hạn của xe trước |
| A3 | Không xem, không tick được Xin CO, Kiểm dịch | 3 ô tick trên thẻ xe như laptop |
| A4 | Không chọn được loại hình Khác | Thêm Khác + ô gõ tay |

## B. Từng trang
### 1. Chi tiết booking (hình 1, 2, 3, 4, 5): đổi nhiều nhất
- B1. Đầu booking: ngày gom theo xe ("Xe 1: …", "2 xe: …") thay cho một ngày sớm nhất.
- B2. Ghi chú cam ngay dưới đầu booking, thẻ nào cũng thấy (nay chỉ nằm trong tab Xe).
- B3. 5 tab còn 4 thẻ màu: Xe (xanh dương), Chi phí (hồng), Việc (vàng), Khác (xanh lá, gồm lịch sử + Huỷ booking).
- B4. Chi phí có ở mọi loại hình (nay chỉ hàng nhập), thêm cước xe: giá bán, giá mua, lãi. Người không có quyền xem giá mua thì không thấy giá mua, lãi.
- B5. Bấm một xe: mở trang riêng của xe đó, đủ mọi ô, một nút Lưu (nay phải mở thêm một hộp sửa).
- B6. Tiến độ xếp dọc, bấm bước là tự ghi giờ thực tế, lùi thì hỏi lại (nay là ô chọn trạng thái). Có dự kiến và thực tế.
- B7. Bỏ thanh "Đổi trạng thái / Sửa booking" và bút chì trùng; còn một nút Sửa cho đầu booking. Trạng thái booking theo các xe.
- B8. Bỏ biển số rơ moóc (dữ liệu cũ giữ nguyên).
- Giữ: thẻ xe thu gọn, nút Gọi tài xế.

### 2. New Booking (hình 6)
- B9. Thứ tự ô (Dang góp ý 23/12): Tên khách → Từ / Đến → Khu vực đóng hàng → Loại hình → Nhà vận tải → Ghi chú → Xe.
- B10. Khu vực đóng hàng chọn nhiều A, B, C + gõ tay.
- B11. Mỗi xe có 3 ô tick và hạn theo loại hình: nhập có hạn lệnh, hạn trả rỗng; xuất có giờ cắt máng; Brotex không có hạn. Thêm xe thì chép loại xe, ngày, hạn.
- B12. Bỏ đường "Thêm chi tiết: mở form đầy đủ"; ghi chú có sẵn trong trang.

### 3. Danh sách Booking (hình 7)
- B13. Tuyến không bị cắt mất số xe; ngày gom theo xe; nhóm Đã giao mờ như laptop.
- B14. Bỏ dòng "Xem chi tiết tiến độ" vì bấm thẻ là vào chi tiết: mỗi thẻ ngắn hơn.
- Giữ: + Mới, Excel, Brotex, Lọc.

### 4. Tổng quan (hình 8)
- B15. "Hôm nay cần xử lý" đưa lên trên các ô.
- B16. Kiểm Dịch YT ghi "Đang làm tháng này", Phí cảng ghi "Nợ mọi tháng …" (nội dung PR #18, gộp vào đây).
- Giữ: 9 ô, biểu tượng, nút Đóng / Giao / Tất cả. Hình mẫu không vẽ biểu tượng.

### 5. Toàn app
- B17. Nút phẳng xanh đậm như laptop, bỏ bóng nước.
- B18. Khung "Chưa sao lưu" nay hiện ở mọi trang, chiếm khoảng 1/8 màn hình: thu còn một dòng, chỉ ở Tổng quan.

### 6. Chỉnh nhỏ (không vẽ mẫu)
- B19. Kiểm Dịch YT, Phí cảng: các ô lọc bị cắt chữ ("Thán", "Tất c"), xếp thành 2 hàng. Phí cảng: sửa câu hướng dẫn "tab Phí cảng" thành "thẻ Chi phí".
- B20. Báo cáo: ngày bị cắt ("01/12/202"), cột số nằm ngoài màn hình; thu cột tên để thấy số ngay.
- B21. Nhắc việc, Lịch: gom các ô lọc vào một nút Lọc như trang Booking.
- B22. Điều xe: nhãn "Mới" đổi thành tiến độ thật của xe; nút Cập nhật mở cùng trang xe ở hình 2.

### 7. Giữ nguyên
Báo giá, Quản trị, Dữ liệu & Sao lưu, menu Thêm, thanh dưới cùng.

## C. Thứ tự làm sau khi duyệt
1. A1–A4 cùng trang chi tiết và New Booking (dùng chung phần lưu của laptop, để hai bên không lệch nữa).
2. Danh sách Booking, Tổng quan, nút, chỉnh nhỏ.
3. Kiểm đủ bộ test + chạy thử cỡ iPhone + kiểm lại laptop không đổi, rồi gửi một PR + link xem trước.
