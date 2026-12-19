# Logistics Assistant – Gói 1 (đã duyệt, chờ làm) và Gói 2 (đề xuất tinh gọn)
Cập nhật 19/12/2026 00:40 giờ VN.

## Gói 1 – Excel chung + bộ lọc (Dang duyệt 19/12 00:34, chờ làm)
- Một nút "Xuất Excel"; bỏ nút "Xuất Excel Brotex" và ô lọc Brotex "All booking".
- 1 sheet, mỗi chuyến xe 1 dòng. Booking thường: mỗi xe 1 dòng. Brotex: mỗi cont đúng 2 dòng (Đóng hàng, Giao hàng), lấy tài xế sau cùng; không ghi các lần đã thay/huỷ.
- Mã booking, khách hàng, tuyến lặp lại trên mọi dòng, kể cả dòng huỷ chuyến.
- Cột: 1 Mã booking, 2 Ngày booking, 3 Loại V/C, 4 Khách hàng, 5 Tuyến, 6 SL x Loại (1 × loại xe), 7 Nhà vận tải, 8 Tài xế, 9 Điện thoại, 10 Biển số xe, 11 Số cont, 12 Khu vực đóng hàng (Brotex, gõ tự do), 13 Mục đích, 14 Bắt đầu, 15 Hoàn thành, 16 Trạng thái, 17 Số ngày neo (Brotex, dòng giao), 18 Kiểm hoá (✓ theo từng cont), 19 Remark (Yêu cầu đặc biệt của booking + ghi chú cont).
- Mục đích booking thường: Xuất khẩu "Giao hàng xuất", Nhập khẩu "Giao hàng nhập", Nội địa "Giao hàng".
- Bắt đầu/Hoàn thành: Brotex đóng = giờ điều xe đóng / giờ "Đã đóng hàng"; Brotex giao = giờ điều xe giao / giờ "Đã giao hàng"; booking thường = giờ lấy / giờ giao của xe.
- Trạng thái trong Excel (mọi khách, cả Brotex): Chưa giao / Đã giao / Huỷ chuyến. Chỉ là cách ghi trong file; trạng thái và nhắc việc trong app không đổi.
- Phí cược: chưa có cột (Dang mô tả sau: ngày cược, số tiền, đơn vị chi cược).
- Xuất đúng danh sách đang hiện trên màn hình (theo bộ lọc).
- Bộ lọc trên thanh lọc: Trạng thái, Loại vận chuyển (giữ), thêm Khách hàng, Loại xe/cont, Nhà vận tải (Brotex tính cả nhà vận tải từng lần đóng/giao), Neo (Có neo ≥1 ngày / Không neo). Xoá lọc ở cuối thanh.
- Migration nhỏ trên DEV: booking_units.packing_area (text), booking_units.inspection (boolean). Thêm 2 ô này vào màn hình cont.

## Gói 2 – Tinh gọn app (đề xuất, chờ Dang chọn)
A. Nhắc việc: chỉ 4 loại – Đặt xe; Giao hàng trước cut-off; Hạn trả rỗng; Hết hạn lệnh / hết miễn phí neo. Các loại khác (Xác nhận NVT, Hạn đóng hàng, Hạ cont, Hạn giao hàng, Khác) ẩn khỏi form; nhắc cũ vẫn giữ, không xoá. Nhắc trước cố định (1 ngày + 2 giờ), không phải chọn.
   Đề xuất thêm: nhập 3 mốc ngày ngay trong booking (cut-off, hạn trả rỗng, hết hạn lệnh) → app tự tạo nhắc, không phải tạo tay (cần migration).
B. Trang tổng quan: 3 khối – (1) Việc gấp: nhắc quá hạn + hôm nay, chỉ 4 loại trên, đỏ khi quá hạn; (2) Xe chạy hôm nay và ngày mai, báo đỏ xe chưa có tài xế; (3) Cont đang neo (Brotex), số ngày neo. Bỏ 6 ô số liệu (giữ 3), bỏ "Cập nhật gần đây", gộp "Cần chú ý" vào Việc gấp.
C. Brotex trên màn hình cont: chỉ 2 ô Đóng hàng và Giao hàng, mỗi ô hiện tài xế sau cùng; "Đổi tài xế" sửa ngay trong ô; lịch sử đổi tài xế để sau nút nhỏ "Xem lịch sử". Bỏ số lần, nhãn trạng thái.
D. Nhập liệu: danh sách Tài xế (tên, SĐT, biển số, nhà vận tải) – chọn tài xế tự điền SĐT, biển số (cần migration). Khách hàng, nhà vận tải, loại xe, địa điểm đều chọn từ danh sách. Form booking trên điện thoại chỉ hiện ô bắt buộc, ô phụ để trong "Thêm chi tiết".

## Ước tính và lịch (19/12 00:42, chờ Dang đồng ý)
- Gói 1: 12–18 USD. Gói 2: A 10–15, B 5–8, C 4–6, D 10–15 USD.
- 19/12 sau 08:40: Gói 1 + B + C. 20/12: A + D.
- Mỗi phần xong: đẩy GitHub + cập nhật docs/BROTEX-BAN-GIAO.md. Còn ~15 USD: dừng việc nặng, bàn giao cho gói Pro.
