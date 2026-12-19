# Phase 3 – Báo giá: đề xuất thiết kế (chờ Dang duyệt)

Viết 19/12/2026 09:20 giờ VN. Theo ROADMAP: "Báo giá nhà vận tải (giá mua) và khách hàng (giá bán), lưu lịch sử giá".
Chưa code, chưa migration. Dang duyệt (và trả lời 6 câu hỏi ở mục 6) rồi mới làm. Chỉ làm trên local + DEV; Production làm một lần khi xong mọi phase.

## 1. Mục tiêu
- Ghi lại **giá mua** của từng nhà vận tải (NVT) và **giá bán** cho từng khách theo **tuyến + loại xe/cont**, có thời hạn hiệu lực.
- Khi tạo booking: thấy ngay giá NVT rẻ nhất còn hiệu lực và giá đã báo cho khách, không phải lục Zalo/Excel.
- Lưu lịch sử: giá cũ không bao giờ bị xoá hay ghi đè; đổi giá = tạo bảng giá mới, bảng cũ thành "Hết hiệu lực".
- Gửi báo giá cho khách: một trang in / lưu PDF có logo công ty, **không bao giờ** hiện giá mua hay lợi nhuận.

## 2. Màn hình (menu "Báo giá", trên điện thoại là ô thứ 4 ở thanh dưới, đã chừa sẵn)
Ba tab:

**2.1 Tra giá** (dùng nhiều nhất)
- Chọn Điểm lấy, Điểm giao, Loại xe/cont (chọn từ danh sách, như booking). Có thể chọn thêm Khách hàng.
- Kết quả: danh sách giá NVT còn hiệu lực, rẻ nhất ở trên (NVT, giá, phụ phí, hạn hiệu lực, người liên hệ). Nếu chọn khách: dòng "Giá đã báo khách" và **lãi dự kiến** = giá bán − giá mua rẻ nhất.
- Không có giá đúng tuyến: hiện giá gần nhất cùng loại xe (cùng điểm lấy hoặc cùng điểm giao) và ghi rõ "tuyến gần giống".

**2.2 Giá nhà vận tải** (giá mua)
- Danh sách lọc theo NVT, tuyến, loại xe, trạng thái (Còn hiệu lực / Sắp hết hạn 7 ngày / Hết hiệu lực).
- Thêm giá: NVT, Điểm lấy, Điểm giao, Loại xe, **Giá** (VND), Đã gồm VAT? (có/không), Hiệu lực từ ngày – đến ngày (để trống = chưa hạn), Phụ thu (chọn từ danh mục: Biến động xăng dầu, Hạ trái tuyến, Kiểm hoá, Neo xe, Nâng hạ, hoặc gõ loại khác; số tiền hoặc % đơn giá), Ghi chú.
- Nhập nhanh nhiều tuyến một lần cho cùng một NVT (bảng nhiều dòng), vì NVT thường gửi cả bảng giá.
- "Cập nhật giá": tạo dòng mới, dòng cũ tự chuyển Hết hiệu lực từ ngày dòng mới bắt đầu. Xem lịch sử giá của một tuyến theo thời gian.

**2.3 Báo giá khách hàng** (giá bán)
- Một **phiếu báo giá** cho một khách gồm nhiều dòng (tuyến + loại xe + giá + phụ phí), số phiếu tự tạo `BG-2612-0001`, ngày báo giá, hiệu lực đến, điều kiện (thanh toán, VAT, ghi chú).
- Mỗi dòng có thể bấm "Lấy giá mua" để xem giá NVT rẻ nhất và gõ % lãi → app gợi ý giá bán (làm tròn nghìn). Giá mua chỉ hiện trên màn hình nội bộ.
- Trạng thái phiếu: Nháp → Đã gửi → Khách đồng ý / Khách từ chối; quá hạn tự thành "Hết hạn" (tính theo ngày, không cần chạy nền). Không xoá, chỉ Huỷ.
- **In / PDF**: trang báo giá gọn A4 (tên công ty mình, khách, bảng tuyến – loại xe – giá, điều kiện, người lập), dùng nút In của trình duyệt → "Lưu PDF". Không có giá mua, không có lãi, không có ghi chú nội bộ.
- "Sao chép phiếu" để báo lại giá mới cho khách mà không gõ lại.

## 3. Nối với booking (nhẹ, không đổi cách booking đang chạy)
- Form booking: khi đã có Khách + Điểm lấy + Điểm giao + Loại xe, hiện một dòng gợi ý: "Giá đã báo khách: 4.500.000 (BG-2612-0003) · Giá NVT rẻ nhất: 3.800.000 (NVT A)". Chỉ là gợi ý, không tự điền.
- Thêm 2 ô **không bắt buộc** cho mỗi xe/cont: **Giá bán**, **Giá mua** (bấm "Lấy theo báo giá" để điền). Từ đó Phase 5 làm báo cáo lãi theo tháng / khách / NVT.
- Brotex: mỗi cont có lần Đóng hàng và Giao hàng có thể khác NVT → giá mua ghi theo từng lần điều xe (unit_trips), giá bán theo cont. (Xem câu hỏi 4.)

## 4. Database (migration 0011, có rollback + test, như các lần trước)
- `supplier_rates`: org, supplier (id + tên), pickup/delivery location (id + tên), vehicle_type (id + tên), price numeric(14,0), vat_included bool, valid_from date, valid_to date null, surcharges jsonb (danh sách: loại, cách tính số tiền/% , đơn vị chuyến/ngày/lần, số, ghi chú), notes, state (active / superseded / cancelled), superseded_by, audit + version.
- `customer_quotes` (phiếu): org, quote_code `BG-YYMM-NNNN`, customer, quote_date, valid_to, status, terms, internal_notes, audit + version. `customer_quote_lines`: quote, seq, pickup, delivery, vehicle_type, price, surcharges jsonb, notes.
- `booking_units`: thêm `sell_price`, `buy_price` (null được); `unit_trips`: thêm `buy_price` cho Brotex.
- RLS theo tổ chức như mọi bảng; không ai xoá (chỉ huỷ / hết hiệu lực); lịch sử ghi bằng audit_changes sẵn có. Tiền lưu số nguyên VND, hiển thị `4.500.000`.
- Giá mua chỉ người có quyền sửa (owner/admin/staff) xem được; vai trò "chỉ xem" (viewer) không thấy giá mua (chặn ở database, không chỉ ẩn trên màn hình). Xem câu hỏi 5.

## 5. Chia nhỏ để nghiệm thu từng phần
- **3A** Giá NVT + Tra giá + lịch sử giá (migration 0011 phần 1).
- **3B** Phiếu báo giá khách + trang In/PDF + gợi ý giá bán từ giá mua.
- **3C** Gợi ý giá trong form booking + ô Giá bán / Giá mua từng xe/cont (+ lần điều xe Brotex).
Mỗi phần: code + test (DB, unit, e2e) → đẩy GitHub → hướng dẫn chạy SQL trên DEV → Dang thử → phần sau.

**Không làm trong Phase 3** (để sau, trừ khi Dang muốn): nhập bảng giá từ file Excel của NVT (thuộc Phase 4 Excel), gửi email/Zalo tự động, tỷ giá USD, công nợ / hoá đơn, báo cáo lãi (Phase 5).

## 6. Câu hỏi cần Dang chọn
1. **Đơn vị giá:** chỉ VND, giá **chưa VAT** và ghi ô "đã gồm VAT" khi cần? (đề xuất: có)
2. **Phụ thu:** ĐÃ CHỐT (Dang 19/12 10:03) có danh mục phụ thu sẵn, chọn nhanh, vẫn gõ thêm được loại khác:
   - **Phụ thu biến động xăng dầu**: theo % trên đơn giá hoặc số tiền/chuyến (vd "+5% khi giá dầu DO tăng trên 10%"), có ô ghi điều kiện áp dụng.
   - **Phụ thu hạ trái tuyến**: số tiền/chuyến (hạ cont ở cảng/depot khác tuyến báo giá).
   - **Phụ thu kiểm hoá**: số tiền/lần (nối với ô tích Kiểm hoá của xe/cont ở booking, 3C gợi ý cộng phụ thu này).
   - Neo xe (tiền/ngày), Nâng hạ (tiền/lần) và loại khác gõ tự do.
   Mỗi phụ thu có: loại, cách tính (số tiền / % đơn giá), đơn vị (chuyến / ngày / lần), ghi chú điều kiện. In ra cho khách đầy đủ trong cột Phụ thu và phần Điều kiện.
3. **Giá theo tuyến hay theo khu vực:** giá gắn với đúng Điểm lấy – Điểm giao (đề xuất), hay theo khu vực/tỉnh (vd "KCN Phước Đông → Cát Lái")?
4. **Ô Giá bán / Giá mua trong booking (3C):** làm luôn trong Phase 3 (đề xuất, để Phase 5 có báo cáo lãi), hay để sau?
5. **Ai thấy giá mua và lãi:** tất cả người sửa được (owner/admin/staff), viewer không thấy (đề xuất); hay chỉ owner/admin?
6. **Mẫu in báo giá:** dùng tên + địa chỉ + MST công ty trong phần Tổ chức, logo tải lên một lần? Anh có mẫu báo giá đang dùng (ảnh/Excel) để em làm giống không?

## 7. Ước tính
3A: 1 buổi · 3B: 1 buổi · 3C: nửa buổi (gồm test + hướng dẫn DEV). Mỗi phần 1 file SQL cho Dang dán (0011, 0012, 0013) hoặc gộp 1 file nếu Dang muốn dán một lần.
