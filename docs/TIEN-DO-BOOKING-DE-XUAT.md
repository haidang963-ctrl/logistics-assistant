# Thanh tiến độ cho từng booking / xe-container: đề xuất (chờ Dang duyệt, CHƯA code)

Viết 20/12/2026 10:20 giờ VN. Mô phỏng: artboard "9. Tiến độ booking" trong bản mô phỏng Mobile – Hybrid.

## 1. Dữ liệu app đang có (không cần thêm gì)
- Mỗi xe/cont có **trạng thái xe**: Mới → Chờ xử lý → Đã xác nhận → **Đã điều xe** → **Đang vận chuyển** → **Đã giao** → Hoàn tất; Đã huỷ.
- Xe có tài xế / biển số; giờ lấy hàng và giờ giao hàng (kế hoạch).
- Brotex: **giai đoạn cont** Chờ đóng hàng → Đã đóng hàng → (Đang neo chờ CO) → Chờ giao hàng → Đã giao hàng; giờ đóng xong / giao xong thực tế; **lần điều xe** đóng và giao (Đang thực hiện / Đã thay / Đã huỷ); số ngày neo; kiểm hoá.
- **Lịch sử thay đổi** ghi lúc nào ai đổi trạng thái → hiện được giờ của từng bước.

## 2. Các bước đề xuất (đúng cách anh viết)

| Bước | Brotex (container) lấy từ | Booking thường (không cont) lấy từ |
|---|---|---|
| 1. Chưa điều xe | chưa có lần điều xe đóng hàng | chưa có tài xế / biển số |
| 2. Đã điều xe | có lần điều xe đóng hàng (tài xế, biển số) | có tài xế / biển số, hoặc trạng thái "Đã điều xe" |
| 3. Chờ đóng hàng | giai đoạn "Chờ đóng hàng" | (bỏ bước này) |
| 4. Đóng hàng xong | giai đoạn "Đã đóng hàng", giờ đóng xong | (bỏ bước này) |
| *(phụ)* Neo chờ CO | giai đoạn "Đang neo chờ CO", hiện số ngày neo | — |
| 5. Chờ giao | giai đoạn "Chờ giao hàng" (+ lần điều xe giao) | trạng thái "Đã xác nhận / Đã điều xe" trước giờ lấy hàng |
| 6. Đang giao | trạng thái xe "Đang vận chuyển" (nhân viên bấm ở Điều xe, đã có) | trạng thái "Đang vận chuyển" |
| 7. Đã giao | giai đoạn "Đã giao hàng", giờ giao xong | trạng thái "Đã giao / Hoàn tất" |

Booking thường hiện 5 bước (bỏ 3, 4). Mỗi bước đã qua hiện giờ (lấy từ dữ liệu / lịch sử); bước đang chờ hiện giờ kế hoạch.

**Trường hợp đặc biệt**
- **Huỷ chuyến**: thanh xám từ bước đang dừng, nhãn đỏ "Huỷ chuyến" + lý do (nếu có).
- **Đã thay xe**: ở bước "Đã điều xe" ghi "Đã thay 1 lần", bấm xem tài xế cũ (đã có trong lần điều xe).
- **Kiểm hoá (luồng đỏ)**: nhãn cam ở bước Đóng hàng xong / Chờ giao.
- **Quá hạn**: bước đang chờ đã qua giờ kế hoạch thì viền đỏ; nhắc việc liên quan (cut-off, trả rỗng) hiện ngay dưới bước.

## 3. Cách hiển thị
- **Danh sách booking / Điều xe (điện thoại và laptop)**: mỗi dòng có thanh tiến độ nhỏ 7 ô (5 ô cho booking thường), ô màu = bước của xe chậm nhất, kèm chữ "2/4 cont đã đóng · 1/4 đã giao". Laptop: thêm cột "Tiến độ", sắp xếp được.
- **Chi tiết booking**: đầu trang là tổng số xe ở từng bước; tab Xe-Container mỗi xe một thanh nhỏ; bấm vào xe ra **thanh dọc chi tiết** (bước, giờ, tài xế, ghi chú).
- **Laptop**: thanh ngang nằm trên chi tiết booking; bảng Điều xe có cột tiến độ.

## 4. Phân loại thay đổi
**Chỉ giao diện (không đổi database, migration, API, RLS, nghiệp vụ)**: toàn bộ mục 2 và 3. Tính bước từ dữ liệu có sẵn (1 hàm dùng chung + test), component thanh ngang / thanh dọc / thanh nhỏ. Ước tính **8–14 USD** (đoán); làm chung với bước U2–U3 của giao diện Hybrid thì rẻ hơn.

**Cần đổi nghiệp vụ (chỉ làm nếu anh muốn, tách riêng)**
- Brotex có bước **"Đang giao" riêng trong giai đoạn cont** (thay vì dùng trạng thái xe "Đang vận chuyển"): thêm 1 giai đoạn, cần migration + rollback + test. ~5–8 USD.
- **Giờ thực tế lấy hàng** cho booking thường (hiện chỉ có giờ kế hoạch; giờ giao lấy từ lịch sử): thêm 1 cột giờ. ~4–6 USD.
- Tự **thông báo khi xe chuyển bước**: chức năng mới, chưa đề xuất.

## 5. Cần anh chọn
1. Bước "Đang giao" của Brotex: **dùng trạng thái xe "Đang vận chuyển" có sẵn** (đề xuất, không đổi database) hay thêm giai đoạn riêng?
2. Có hiện bước phụ **"Neo chờ CO"** không? Đề xuất **có**, chỉ hiện khi cont thật sự neo.
3. Làm **chung với giao diện Hybrid** (đề xuất) hay làm riêng trước?

## Bổ sung theo ý anh Dang (20/12 10:10): dòng "Tiến độ" dưới mỗi booking

- Dưới mỗi thẻ booking (điện thoại) có dòng **Tiến độ: <bước hiện tại> (n/7)**, chữ đậm, tô màu (cam = đang làm, xanh = xong, xám = huỷ).
- Bấm vào dòng đó: mở ra hàng 7 vòng tròn nằm ngang, vòng đã qua tô xanh có dấu ✓, vòng hiện tại viền cam, vòng chưa tới màu xám; đường nối giữa các vòng tô xanh tới bước hiện tại. Nhãn bước nằm dưới mỗi vòng.
- Booking nhiều cont: vòng hiện tại = cont chậm nhất; dưới hàng vòng ghi "2/4 cont đã đóng · 1/4 đã giao", nhãn Kiểm hoá nếu có, và "Xem từng cont ›" mở thanh dọc từng cont.
- Booking thường (không đóng hàng) bỏ 2 vòng "Chờ đóng hàng / Đóng hàng xong" (5 vòng), nếu anh muốn đủ 7 vòng cho mọi booking thì 2 vòng đó tự đánh dấu "bỏ qua".
- Laptop: cùng hàng vòng tròn trong trang chi tiết; bảng danh sách có cột Tiến độ (thanh 7 ô).
- Mô phỏng: artboard 11 trong bản mô phỏng Mobile.
- Vẫn chỉ đổi giao diện, không đổi dữ liệu. Ước tính gộp vào 8–14 USD ở trên (đoán).

## Bổ sung 20/12 10:48: bấm vòng tròn để xem thêm

- Bấm vòng "Đã điều xe" (hoặc Đóng/Giao): mở bảng trượt từ dưới lên "Điều xe · <mã booking>". Theo từng cont: chuyến Đóng / Giao với giờ, NVT, tài xế, biển số, SĐT (nút gọi). Chuyến "Đã thay" / "Đã huỷ" hiện mờ, gạch ngang. Nút "Mở trang Điều xe" và "Điều xe / Thay xe" (mở đúng form đang có).
- Toàn bộ lấy từ unit_trips (Brotex) và thông tin xe của booking thường đã có; không đổi dữ liệu. Giá mua không hiện ở đây.
- Bấm các vòng khác: Chờ/Đóng hàng xong → giờ hẹn và giờ đóng từng cont; Chờ giao/Đã giao → giờ hẹn giao, giờ giao; Neo chờ CO → số ngày neo.
- Mô phỏng: artboard 12. Ước tính thêm 2–4 USD (đoán), gộp với phần thanh tiến độ.

## Gộp 20/12 10:50

- Danh sách: hàng 7 vòng ngang (màn 11). Bấm "Xem từng cont" hoặc bấm một cont: mở thanh dọc từng cont (màn 9), mỗi bước có giờ, tài xế, biển số, nút gọi. Bấm vòng "Đã điều xe": bảng trượt điều xe cả booking (màn 12).
