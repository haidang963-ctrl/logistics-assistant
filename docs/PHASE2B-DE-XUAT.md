# Phase 2B — Đề xuất kế hoạch (chờ duyệt)

Trạng thái: **đã duyệt 19/12/2026 22:35–22:39, đã code 20/12/2026** (lịch theo Deadline; có giờ xe kèm công tắc; thông báo trên mọi máy đã bật, không migration). Hướng dẫn thử: docs/PHASE2B-NGHIEM-THU-DEV.md.
Phạm vi theo thiết kế đã duyệt (docs/PHASE2-NHAC-VIEC.md, mục 7): lịch xem theo ngày/tuần/tháng và thông báo trình duyệt.
Không có Push khi app đóng, không có nhắc việc lặp lại, không có quy tắc tự tạo nhắc việc, không dùng AI.

## 1. Lịch (2B-1)

**Vị trí**
- Mục "Lịch" nằm trong ô "Thêm" trên điện thoại và trên sidebar laptop, ngay sau "Nhắc việc".
- Đường dẫn `/calendar`.

**Hiện gì trên lịch**
- Nhắc việc chưa hoàn thành, đặt theo **Deadline**.
  - Màu theo loại. Việc quá hạn có viền đỏ.
  - Việc đã hoàn thành hoặc đã huỷ bị ẩn, có công tắc để hiện.
- Đề xuất thêm: giờ **lấy hàng** và **giao hàng** của từng xe, cùng giờ vận chuyển của booking.
  - Chỉ để xem, có công tắc bật/tắt.
  - Điều phối có thể thấy xe và hạn trên cùng một chỗ.
- Bộ lọc dùng chung với trang Nhắc việc: người phụ trách (mặc định "Của tôi"), loại, khách hàng.

**Các kiểu xem**
- **Tháng**
  - Laptop: lưới 7 cột, mỗi ô hiện tối đa 3 việc và "+N".
  - Điện thoại: lưới nhỏ chỉ có chấm màu; chạm vào ngày để hiện danh sách việc của ngày đó bên dưới.
- **Tuần**
  - Laptop: 7 cột, từ thứ Hai đến Chủ nhật.
  - Điện thoại: danh sách nhóm theo ngày.
- **Ngày**: danh sách theo giờ. Việc quá hạn và việc chưa có giờ đứng đầu.

**Thao tác**
- Chạm vào một việc: mở chi tiết nhắc việc như ở 2A (hoàn thành / hoãn / sửa / huỷ), hoặc mở booking.
- Nút "+" tạo nhắc việc với Deadline điền sẵn ngày đang xem, lúc 09:00.
- Nút "Hôm nay" và mũi tên để chuyển trước/sau.

**Kỹ thuật**
- Ngày tính theo giờ Việt Nam (00:00 +07), không phụ thuộc múi giờ của máy.
- Tự viết, không thêm thư viện.
- Chỉ tải dữ liệu trong khoảng đang xem.
- **Không cần đổi database** cho phần lịch.

## 2. Thông báo trình duyệt (2B-2)

**Bật thông báo**
- Có nút "Bật thông báo trên máy này" trong bảng Thông báo và trong ô "Thêm".
- Chỉ xin quyền khi người dùng bấm nút.
- Mỗi máy bật hoặc tắt riêng.

**Khi nào hiện**
- Đến giờ nhắc, hoặc khi việc quá hạn, máy hiện một thông báo hệ thống, ví dụ "🔔 Cut-off · BK-2612-0043 — Deadline 18/12/2026 10:00".
- Bấm vào thông báo sẽ mở app đúng nhắc việc đó.
- Chỉ hiện khi app hoặc tab đang mở, kể cả khi đang chạy nền. App đã đóng hẳn thì không có thông báo; phần đó thuộc giai đoạn Push sau này.

**Chống hiện trùng**
- Mỗi sự kiện chỉ hiện **một lần trên mỗi máy**: máy nhớ những thông báo đã hiện.
- Database đã chống trùng từ 2A, nên mỗi sự kiện chỉ có một thông báo.
- Theo phương án đề xuất ở mục 4.3 ("mọi máy"), app chỉ đọc bảng thông báo có sẵn, **không cần đổi database**.
- Nếu chọn "chỉ máy phát hiện đầu tiên", hàm `check_my_reminders` phải trả thêm danh sách thông báo mới.
  - Việc này cần migration 0004, gồm thay hàm, có rollback và có test.
  - Không thêm bảng, không đổi dữ liệu.

**Giới hạn cần biết trước**
- **iPhone:** Safari chỉ cho web app gửi thông báo khi app đã được **thêm vào Màn hình chính** (iOS 16.4 trở lên). Mở bằng tab Safari thường thì không có thông báo hệ thống, chỉ có chuông trong app. Mình sẽ kiểm tra thực tế trên iPhone của bạn trong lúc nghiệm thu 2B.
- **Laptop Windows:** Chrome hoặc Edge phải đang mở. Chế độ *Focus assist / Do not disturb* của Windows có thể ẩn thông báo.
- Thông báo có thể trễ tối đa 60 giây. Đây là chu kỳ app tự kiểm tra, như ở 2A.

## 3. Cách làm và kiểm thử

1. **2B-1 Lịch**: code → test → ảnh chụp → báo cáo ngắn.
2. **2B-2 Thông báo trình duyệt**: code → test → báo cáo. Chỉ khi chọn "chỉ máy đầu tiên" mới cần migration 0004; khi đó có rollback và chạy thử cả hai trên local.
3. Gửi hướng dẫn chạy trên DEV và bảng PASS/FAIL, giống cách làm của 2A.

Test tự động, chạy trên Chrome đặt giờ Mỹ/Nhật và giao diện tiếng Anh, ở các màn 360, 390, 768 và 1366px:
- Lịch: đổi tháng, đổi năm, tuần bắt đầu thứ Hai, việc lúc 23:30 và 00:30 rơi đúng ngày Việt Nam.
- Số việc trên lịch bằng số ở trang Nhắc việc.
- Mở chi tiết từ lịch; tạo nhắc việc từ lịch.
- Thông báo: chỉ hiện khi đã cho phép; không hiện lại khi mở lại app; hai máy cùng mở thì mỗi máy hiện một lần.
- Bấm thông báo mở đúng nhắc việc.
- Chạy lại toàn bộ test Phase 1 và 2A.

Không chạy gì trên Production. Không đổi dữ liệu của Phase 1 và 2A.

## 4. Cần bạn quyết định

1. Lịch đặt việc theo **Deadline** (đề xuất) hay theo **Thời điểm nhắc**?
2. Có hiện giờ lấy hàng / giao hàng của xe trên lịch không? Đề xuất là có, kèm công tắc bật/tắt.
3. Thông báo hệ thống hiện trên **mọi máy đã bật**, mỗi máy một lần (đề xuất)? Hay chỉ hiện trên máy phát hiện đầu tiên, như bản thiết kế cũ ghi?
   - Đề xuất "mọi máy" vì iPhone và laptop thường mở cùng lúc, và bạn muốn thấy trên máy đang cầm.
   - Nếu chọn "mọi máy", mục 7 của PHASE2-NHAC-VIEC.md sẽ được sửa theo.
