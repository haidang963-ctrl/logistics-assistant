# Phase 2: Lịch và Nhắc việc — thiết kế bản cuối (bản 3)

Trạng thái: **chờ duyệt bản cuối**. Sau khi được duyệt mới bắt đầu migration và code **Phase 2A**. Không chạy migration trên production khi chưa được đồng ý.

Lịch sử tài liệu:
- Bản 1: đề xuất ban đầu.
- Bản 2: 9 loại nhắc việc, ưu tiên, kiểm tra đến hạn không phụ thuộc Cron.
- Bản 3 (17/12/2026), theo quyết định của chủ dự án:
  - Trạng thái gồm Chưa hoàn thành / Đã hoàn thành / Đã huỷ. "Quá hạn" do hệ thống tự tính. Hoãn không còn là một trạng thái.
  - Điện thoại có 5 ô điều hướng, trong đó có ô "Thêm".
  - Bộ lọc gồm 6 mục.
  - Nhắc việc liên kết được với khách hàng.

**Mục tiêu:** người dùng không bỏ sót thời hạn đặt xe, cut-off, đóng hàng, hạ container, trả rỗng và giao hàng.

**Phạm vi đã duyệt**
- **Phase 2A:** database, quản lý nhắc việc, hộp thông báo trong ứng dụng.
- **Phase 2B:** lịch xem theo ngày/tuần/tháng, thông báo trình duyệt.
- **Push khi ứng dụng đóng:** để giai đoạn sau.

Không làm tính năng ngoài phạm vi này. Không ảnh hưởng dữ liệu và nghiệp vụ Phase 1.

---

## 1. Rà soát bảng `reminders` hiện có

| Có sẵn (migration 0001) | Xử lý |
|---|---|
| `id, org_id, booking_id, title, due_at, done, notes, assigned_to, version, created_at/by, updated_at/by` | Dùng lại |
| `booking_id … on delete cascade` | Đổi thành `on delete set null`, để xoá booking (nếu sau này có) không làm mất nhắc việc |
| `done boolean` | Thay bằng `status`. Dòng có `done = true` chuyển thành `status = 'done'` |
| RLS: thành viên xem; owner/admin/staff thêm, sửa, **xoá** | Siết lại: **không ai xoá**; staff chỉ sửa việc mình tạo hoặc được giao |
| Trigger `touch_row` (version) và `audit_changes` (lịch sử) | Giữ nguyên. `audit_changes` mở rộng để lịch sử nhắc việc gắn với booking |
| Index `(org_id, done, due_at)` | Thay bằng index theo `status`, `due_at`, `remind_at`, `assigned_to` |

Bảng đang trống vì chưa có giao diện nào ghi vào. Không bảng nào của Phase 1 bị đổi cấu trúc hay dữ liệu: `bookings`, `booking_units`, danh mục, `audit_logs`.
Thay đổi duy nhất chạm tới code dùng chung là hàm `audit_changes()`. Bản mới ghi y hệt bản cũ cho bookings và booking_units; test DB của Phase 1 sẽ được chạy lại để chứng minh.

---

## 2. Database

### 2.1 Quan hệ

```
organizations ─┬─< reminders ──> bookings        (tuỳ chọn, on delete set null)
               │       │    ──> booking_units   (tuỳ chọn, set null; phải thuộc đúng booking)
               │       │    ──> customers       (tuỳ chọn)
               │       │    ──> profiles        (assigned_to, created_by, updated_by, completed_by, cancelled_by)
               │       └──< notifications ──> profiles (người nhận)
               └─< audit_logs (lịch sử, có sẵn)
```

- Một booking có nhiều nhắc việc. Một xe/container có nhiều nhắc việc.
- Một nhắc việc có thể gắn booking, xe, khách hàng, hoặc không gắn gì (nhắc việc độc lập).

### 2.2 `reminders`

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| `kind` | text, bắt buộc | `book_truck` Đặt xe · `confirm_supplier` Xác nhận nhà vận tải · `cutoff` Cut-off · `stuffing` Hạn đóng hàng · `container_drop` Hạn hạ container · `empty_return` Hạn trả container rỗng · `delivery` Hạn giao hàng · `free_time` Hết miễn phí neo container · `other` Nhắc việc khác |
| `title` | text, bắt buộc | Tự gợi ý theo loại và booking, ví dụ "Cut-off · BK-2612-0012". Người dùng sửa được |
| `notes` | text | Nội dung tự do. Loại "Khác" dùng ô này là chính |
| `booking_id` | uuid, tuỳ chọn | Booking liên quan |
| `unit_id` | uuid, tuỳ chọn, **mới** | Xe/container. Trigger kiểm tra xe thuộc đúng booking và đúng tổ chức |
| `customer_id` | uuid, tuỳ chọn, **mới** | Khách hàng. Khi chọn booking, tự điền khách hàng của booking (vẫn đổi được). Nhắc việc độc lập có thể chỉ gắn khách hàng |
| `due_at` | timestamptz, bắt buộc | **Deadline**: thời hạn hoàn thành |
| `remind_at` | timestamptz, bắt buộc, **mới** | **Reminder time**: thời điểm nhắc. Mặc định = Deadline − "nhắc trước", hoặc nhập tay |
| `remind_before_min` | integer, **mới** | Số phút nhắc trước đã chọn (0, 30, 120, 1440, 2880), để hiện lại "trước 1 ngày". Trống = nhập tay |
| `source` | text, **mới** | Deadline lấy từ đâu: `manual`, `booking_transport`, `unit_pickup`, `unit_delivery`. Dùng để cảnh báo khi giờ booking/xe đổi |
| `priority` | text, **mới** | `low` Thấp · `normal` Bình thường · `high` Cao. Mặc định `normal` |
| `status` | text, **mới** | `open` Chưa hoàn thành · `done` Đã hoàn thành · `cancelled` Đã huỷ |
| `snooze_count`, `snoozed_at` | **mới** | Số lần hoãn và lần hoãn gần nhất (để hiện nhãn "Đã hoãn đến …") |
| `completed_at`, `completed_by` | **mới** | Ghi bởi hàm phía DB (giờ máy chủ, người đăng nhập) |
| `cancelled_at`, `cancelled_by`, `cancel_reason` | **mới** | Ghi bởi hàm phía DB. Lý do huỷ không bắt buộc |
| `assigned_to` | có sẵn | Người phụ trách. Mặc định là người tạo |
| `version`, `created_at/by`, `updated_at/by` | có sẵn | Khoá lạc quan, người tạo, người sửa cuối |

**Ba trạng thái do người dùng thao tác:** Chưa hoàn thành, Đã hoàn thành, Đã huỷ.

**Nhãn do hệ thống tự tính** (không lưu, không ai chọn được, luôn đúng trên mọi máy):
- **Quá hạn**: Chưa hoàn thành và Deadline < bây giờ. Hiện màu đỏ, không bao giờ tự ẩn hay tự xoá, kể cả khi đã hoãn.
- **Đến giờ nhắc**: Chưa hoàn thành, Reminder time ≤ bây giờ, chưa quá hạn.
- **Đã hoãn đến HH:mm DD/MM**: Chưa hoàn thành, đã từng hoãn, Reminder time còn ở tương lai.

**Hoãn** chỉ đổi Reminder time, **tuyệt đối không đổi Deadline**. Các lựa chọn: 1 giờ, 3 giờ, 8:00 sáng mai, hoặc chọn giờ. Hệ thống không cho đặt giờ hoãn sau Deadline; nếu chọn như vậy thì app hỏi lại. Muốn dời Deadline thì phải dùng **Sửa**, và việc này có ghi lịch sử.

Đến hạn **không** đổi trạng thái booking hay xe/container. Nhắc việc đã hoàn thành hoặc đã huỷ **không bao giờ bị xoá**, và không ai có quyền xoá.

### 2.3 `notifications` (mới): hộp thông báo trong ứng dụng

| Cột | Ý nghĩa |
|---|---|
| `id, org_id, user_id` | Người nhận. Chỉ người đó đọc được |
| `reminder_id` | Nhắc việc |
| `kind` | `remind` (đến Reminder time) · `due` (đến Deadline) · `overdue` (quá hạn) · `assigned` (được giao việc) |
| `trigger_at` | Mốc gây ra thông báo (giá trị Reminder time hoặc Deadline tại thời điểm đó) |
| `title, body` | Nội dung hiện ra |
| `created_at, read_at` | Trạng thái đã đọc lưu trên máy chủ, nên đồng bộ giữa các máy |

**Chống trùng:** khoá duy nhất `(reminder_id, user_id, kind, trigger_at)`.
- Hai máy kiểm tra cùng lúc, hay một máy kiểm tra nhiều lần: mỗi mốc chỉ tạo **một** thông báo cho mỗi người.
- Sau khi hoãn, Reminder time mới là một mốc mới, nên người dùng được nhắc lại đúng một lần.
- Nhắc việc đã hoàn thành hoặc đã huỷ không tạo thêm thông báo.

Như vậy mỗi nhắc việc được nhắc ở: Reminder time, Deadline, khi quá hạn, và mỗi lần hoãn.

**Người nhận:** người phụ trách, hoặc người tạo nếu chưa giao cho ai.

### 2.4 Hàm phía DB

- `check_my_reminders()`
  - Tạo các thông báo còn thiếu cho **người đang đăng nhập**, gồm cả những mốc đã qua trong lúc ứng dụng đóng.
  - Trả về số thông báo chưa đọc, số việc quá hạn và danh sách thông báo vừa tạo.
  - Chạy với quyền của người gọi nên RLS vẫn áp dụng. Không cần Cron.
- `complete_reminder(id, version)`, `cancel_reminder(id, version, reason)`, `snooze_reminder(id, version, until)`, `reopen_reminder(id, version)`
  - Đổi trạng thái hoặc Reminder time.
  - Ghi người thực hiện và giờ máy chủ.
  - Kiểm tra quyền và version. Nếu bị xung đột thì báo lỗi PT409, giống Phase 1.
- Trigger giao việc: khi đổi `assigned_to` sang người khác, tạo thông báo `assigned` cho người được giao.
- `audit_changes()` mở rộng: dòng lịch sử của nhắc việc mang `booking_id`, để hiện cả trong lịch sử booking.

### 2.5 Lịch sử

Trigger `audit_changes` ghi mỗi trường thay đổi thành một dòng: người làm, thời điểm, trường, giá trị cũ, giá trị mới. Các thao tác được ghi:
- tạo
- sửa (Deadline, Reminder time, người phụ trách, ưu tiên, liên kết, nội dung)
- hoàn thành
- huỷ (kèm lý do)
- hoãn
- mở lại

Trang chi tiết nhắc việc hiện lịch sử này. Lịch sử của booking cũng hiện các thao tác trên nhắc việc gắn với nó.
Bảng `notifications` không ghi lịch sử, vì chỉ là bản sao để hiển thị.

### 2.6 Quyền (RLS): chỉ trong tổ chức của người dùng

| Vai trò | Xem | Tạo | Sửa / hoãn / hoàn thành / huỷ / mở lại | Xoá |
|---|---|---|---|---|
| owner, admin | mọi nhắc việc của tổ chức | có | mọi nhắc việc | không ai |
| staff | mọi nhắc việc của tổ chức | có | việc mình tạo **hoặc** được giao | không ai |
| viewer | mọi nhắc việc của tổ chức | không | không | không ai |

- `notifications`: mỗi người chỉ xem và đánh dấu đã đọc thông báo của chính mình.
- Người ở tổ chức khác không thấy gì.
- Không ai sửa hay xoá được lịch sử.

---

## 3. Luồng nghiệp vụ

**Tạo**
1. Mở form từ một trong các chỗ sau:
   - trang Nhắc việc (nút "+")
   - trang chi tiết booking (thẻ "Nhắc việc")
   - từng xe trong booking
   - mục "Cần chú ý" trên Tổng quan
2. Chọn loại. Tiêu đề tự điền. Booking, xe và khách hàng được điền sẵn nếu form mở từ booking.
3. Chọn **Deadline** bằng một trong hai cách:
   - Lấy từ dữ liệu có sẵn: giờ vận chuyển của booking, giờ lấy hàng của xe, hoặc giờ giao hàng của xe.
   - Nhập tay. Bắt buộc với cut-off, đóng hàng, hạ container, trả rỗng và miễn phí neo, vì booking chưa có các trường này.
4. Chọn **nhắc trước**: Đúng hạn · 30 phút · 2 giờ · 1 ngày · 2 ngày · Tự chọn ngày giờ. App tính **Reminder time** và hiện rõ, ví dụ "Sẽ nhắc lúc 17/12/2026 08:00".
5. Chọn người phụ trách (mặc định là mình), ưu tiên, nhập nội dung, rồi bấm Lưu. App chỉ báo "Đã lưu" sau khi máy chủ xác nhận.

**Xử lý**

Khi đến Reminder time:
- nhắc việc hiện trong bộ lọc "Hôm nay";
- có một thông báo trong hộp thông báo;
- số trên chuông tăng lên.

Người dùng có các thao tác:
- **Hoàn thành**: ghi người và giờ hoàn thành.
- **Hoãn**: chỉ đổi Reminder time.
- **Sửa**: mọi thay đổi được ghi lịch sử.
- **Huỷ**: lý do không bắt buộc. Nhắc việc vẫn được giữ, xem lại trong bộ lọc "Đã huỷ".
- **Mở booking** liên quan.
- **Mở lại**: đưa nhắc việc Đã hoàn thành hoặc Đã huỷ về Chưa hoàn thành. Có ghi lịch sử.

**Khi giờ booking hoặc xe thay đổi**
- Deadline **không** tự dời theo.
- Nếu Deadline được lấy từ booking/xe, nhắc việc hiện cảnh báo "Giờ lấy hàng đã đổi thành …" kèm nút "Cập nhật theo giờ mới".
- Deadline chỉ đổi khi người dùng bấm nút đó.

---

## 4. Kiểm tra đến hạn trên Supabase Free (không phụ thuộc Cron hay Push)

- App gọi `check_my_reminders()` vào các lúc:
  - khi mở app hoặc đăng nhập;
  - khi quay lại app (tab hoặc ứng dụng hiện lên lại);
  - mỗi 60 giây trong lúc app đang mở.
- Lần gọi đầu tiên sau khi mở app sẽ bù đủ mọi mốc đã đến hoặc đã quá hạn trong lúc app đóng.
- Danh sách nhắc việc, nhãn Quá hạn và các con số trên Tổng quan luôn **đọc trực tiếp từ database theo giờ máy chủ**. Vì vậy chúng đúng ngay cả khi chưa có thông báo nào được tạo.
- Số chưa đọc và trạng thái đã đọc lưu trên máy chủ. Đọc trên iPhone thì laptop cũng thấy là đã đọc.
- Không dùng Realtime, để giữ hệ thống đơn giản và tránh giới hạn số kết nối. Hỏi lại mỗi 60 giây là đủ cho nhắc việc.
- Khi mất mạng: app báo mất mạng như Phase 1 và giữ dữ liệu của lần tải cuối. Có mạng lại thì app kiểm tra ngay.
- **Giới hạn nói rõ:**
  - Khi mọi người đều đóng app, không có thông báo nào được gửi. Lần mở app tiếp theo sẽ hiện đầy đủ.
  - Khi app đang mở, thông báo đến trong vòng khoảng 1 phút. Không cam kết đúng giờ tuyệt đối.
  - Supabase Free tạm dừng dự án sau 1 tuần không ai dùng. Cơ chế trên không bị ảnh hưởng vì mỗi lần mở app đều kiểm tra lại.
- Chi phí: 0 đồng.

---

## 5. Giao diện

### 5.1 Điều hướng

**Điện thoại:** thanh dưới có 5 ô: Tổng quan · Booking · Điều xe · Báo giá · **Thêm**.
- Ô **Thêm** mở một bảng gồm:
  - Nhắc việc (có số việc quá hạn/hôm nay)
  - Lịch (thêm ở Phase 2B)
  - Dữ liệu
  - Sao lưu
  - Đăng xuất
- Ô Thêm hiện một chấm đỏ có số khi có việc quá hạn hoặc thông báo chưa đọc.
- Để Nhắc việc vẫn mở được trong một chạm, thanh trên có **chuông thông báo** kèm số chưa đọc. Bấm chuông mở hộp thông báo, trong đó có nút "Mở Nhắc việc".
- "Dữ liệu" và "Sao lưu" hiện là cùng một trang (Dữ liệu & Sao lưu): "Dữ liệu" mở phần danh mục, "Sao lưu" mở phần sao lưu.

**Máy tính:**
- Sidebar thêm mục "Nhắc việc" ngay sau Điều xe. Phase 2B thêm mục "Lịch".
- Chuông thông báo nằm ở đầu sidebar.

### 5.2 Tổng quan

- Thay ô "Việc cần làm" bằng 3 ô bấm được:
  - **Quá hạn** (màu đỏ)
  - **Hôm nay**
  - **Sắp tới**: trong 7 ngày tới

  Bấm một ô sẽ mở Nhắc việc với bộ lọc tương ứng.
- Thêm thẻ "Việc hôm nay": tối đa 8 dòng, có nút Hoàn thành ngay trên dòng.
- Thẻ "Cần chú ý" thêm lý do "Chưa điều xe" cho booking sắp chạy mà chưa có xe hoặc tài xế. Từ đó có thể tạo nhắc "Đặt xe" bằng một chạm.

### 5.3 Trang Nhắc việc

**Bộ lọc chính** (thanh tab trên cùng, mỗi tab có số lượng):

| Tab | Gồm |
|---|---|
| **Hôm nay** | Chưa hoàn thành, chưa quá hạn, Reminder time từ hôm nay trở về trước (bao gồm việc đã đến giờ nhắc từ trước mà chưa xử lý) |
| **Ngày mai** | Chưa hoàn thành, chưa quá hạn, Reminder time trong ngày mai |
| **Sắp tới** | Chưa hoàn thành, chưa quá hạn, Reminder time từ ngày kia trở đi |
| **Quá hạn** | Chưa hoàn thành và Deadline đã qua (màu đỏ) |
| **Đã hoàn thành** | Mới nhất trước, có "Xem thêm" |
| **Đã huỷ** | Mới nhất trước, có "Xem thêm", hiện lý do huỷ |

- Mỗi việc Chưa hoàn thành nằm đúng ở một trong bốn tab đầu, nên không việc nào bị lọt.
- Khi có việc quá hạn, các tab khác hiện một dải đỏ "N việc quá hạn" ở trên cùng, bấm vào để chuyển sang tab Quá hạn.
- Mở trang lần đầu: vào tab Quá hạn nếu có việc quá hạn, nếu không thì vào tab Hôm nay.
- Ngày tính theo giờ Việt Nam.

**Bộ lọc phụ:** khách hàng, booking (tìm theo mã), loại, người phụ trách (mặc định "Của tôi", có thể chọn "Tất cả"), ưu tiên. Bộ lọc được lưu trên URL, nên quay lại trang không bị mất.

**Mỗi dòng hiện:** Reminder time · biểu tượng loại · tiêu đề · booking/xe · khách hàng · Deadline · người phụ trách · nhãn ưu tiên Cao (đỏ) · nhãn Quá hạn hoặc Đã hoãn.

**Điện thoại:**
- Nhắc việc hiện dạng thẻ. Vòng tròn bên trái để Hoàn thành bằng một chạm, có "Hoàn tác" trong 5 giây.
- Chạm vào thẻ mở bảng chi tiết trượt từ dưới lên, với các nút lớn: **Hoàn thành · Hoãn · Sửa · Huỷ · Mở booking**.
- Nút "+" nổi ở góc dưới, phía trên thanh điều hướng.

**Máy tính:** dạng bảng. Nút thao tác ở cuối dòng. Bấm vào dòng mở bảng chi tiết bên phải, có kèm lịch sử.

### 5.4 Form tạo và sửa (ưu tiên iPhone)

Trên điện thoại, form là bảng trượt từ dưới lên; trên máy tính là hộp thoại. Các mục theo thứ tự:
1. **Loại**: 9 ô chạm dạng lưới 3×3, có biểu tượng.
2. **Liên kết**:
   - Booking: tìm theo mã.
   - Xe: chọn khi booking có nhiều xe, ví dụ "Xe 2/3 · MSKU1234567".
   - Khách hàng: tự điền theo booking, hoặc chọn tay khi nhắc việc độc lập.
   - Có thể bỏ trống tất cả.
3. **Deadline**: dùng nút lấy nhanh giờ từ booking/xe, hoặc nhập ngày (DD/MM/YYYY) và giờ (24h).
4. **Reminder time**: chọn chip Đúng hạn · 30 phút · 2 giờ · 1 ngày · 2 ngày · Tự chọn. Bên dưới có dòng xác nhận "Sẽ nhắc lúc …".
5. **Tiêu đề** (đã điền sẵn), **Người phụ trách**, **Ưu tiên** (3 nút), **Nội dung**.

Nút Lưu cố định ở cuối bảng và không bị bàn phím che, dùng lại cách đã làm ở Phase 1.

### 5.5 Trang chi tiết Booking

- Thêm thẻ "Nhắc việc (n)" dưới thẻ Xe/Container. Việc quá hạn lên đầu, sau đó là việc chưa hoàn thành, cuối cùng là việc đã hoàn thành/huỷ (thu gọn). Có nút "+ Thêm nhắc việc".
- Mỗi thẻ xe có nút "Nhắc việc cho xe này".

### 5.6 Hộp thông báo

- Bấm chuông mở danh sách thông báo mới nhất. Thông báo chưa đọc hiện chữ đậm.
- Bấm một thông báo sẽ mở nhắc việc đó và đánh dấu đã đọc.
- Có nút "Đánh dấu tất cả đã đọc".
- Khi lần kiểm tra tạo ra thông báo mới, app hiện một thông báo nổi ngắn.

---

## 6. Phase 2A (làm sau khi bản cuối được duyệt)

- Migration `20261218000003_reminders.sql`, file rollback và test DB.
- Trang Nhắc việc:
  - 6 tab, bộ lọc phụ
  - tạo, sửa, hoàn thành, hoãn, huỷ, mở lại, mở booking
  - chi tiết kèm lịch sử
- Nhắc việc trên trang booking và cho từng xe.
- Thanh điều hướng 5 ô có ô "Thêm", chuông thông báo.
- Tổng quan: 3 ô số, thẻ "Việc hôm nay", lý do "Chưa điều xe".
- Hộp thông báo trong app. Kiểm tra đến hạn khi mở app, khi quay lại app và mỗi 60 giây.

## 7. Phase 2B (sau khi 2A được nghiệm thu)

- Lịch xem theo ngày, tuần, tháng. Tự viết, không thêm thư viện. Thêm mục "Lịch" vào ô Thêm và sidebar.
- Thông báo trình duyệt:
  - Chỉ bật khi người dùng bấm "Bật thông báo" và cho phép.
  - Chỉ hiện khi app hoặc tab còn đang chạy.
  - (Dang duyệt 19/12/2026) Hiện trên **mọi máy đã bật**, mỗi máy một lần (máy tự nhớ thông báo đã hiện). Không cần migration.

## 8. Để giai đoạn sau (cần duyệt riêng)

- **Push khi ứng dụng đóng**: dùng Web Push, Edge Function, Supabase Cron và khoá VAPID. Trên iPhone cần iOS 16.4 trở lên và phải cài app lên Màn hình chính. Miễn phí trong giới hạn gói Free, nhưng ngừng hoạt động khi dự án bị tạm dừng.
- Nhiều mốc nhắc tuỳ ý cho một nhắc việc.
- Tự tạo nhắc việc theo quy tắc.
- Nhắc việc lặp lại.
- Thêm các trường cut-off và hạn trả rỗng vào bảng booking.
- Gửi qua email, Zalo hoặc SMS.

---

## 9. Kế hoạch migration và rollback

1. **Thử ở máy local:**
   - chạy migration và rollback trên PostgreSQL thử theo vòng: áp dụng → test → rollback → áp dụng lại;
   - chạy lại test DB của Phase 1.
2. **Dự án dev** (bạn chạy trong SQL Editor):
   - Trước khi chạy: `select count(*) from reminders;` và `select count(*) from bookings;`.
   - Chạy migration.
   - Chạy câu kiểm tra mình gửi kèm: cột mới, chính sách RLS, số dòng không đổi.
3. **Production:** chỉ chạy khi bạn duyệt, sau khi đã nghiệm thu trên dev. Trước khi chạy, sao lưu bảng `reminders` ra CSV trong Table Editor.
4. **Rollback** (`supabase/rollback/20261218000003_reminders_down.sql`):
   - Xoá `notifications`, các hàm và trigger mới.
   - Khôi phục cột `done` (`done = status = 'done'`).
   - Bỏ các cột mới.
   - Khôi phục FK `on delete cascade`, RLS, index và hàm `audit_changes()` bản cũ.
   - Dữ liệu Phase 1 không bị ảnh hưởng. Dữ liệu chỉ có ở Phase 2 sẽ mất khi rollback: loại, ưu tiên, Reminder time, liên kết xe/khách hàng, thông báo. Lịch sử nhắc việc trong `audit_logs` vẫn còn.
5. Toàn bộ migration chạy trong một transaction. Lỗi ở giữa chừng thì không có gì bị thay đổi.

## 10. Kế hoạch kiểm thử

**Test database** (SQL, chạy local):
- RLS theo từng vai trò:
  - owner, admin
  - staff: người tạo, người được giao, người khác
  - viewer
  - người của tổ chức khác không thấy gì
- Gắn xe của booking khác hoặc của tổ chức khác thì bị từ chối.
- Hoãn chỉ đổi Reminder time, Deadline giữ nguyên.
- Hoàn thành, huỷ và mở lại ghi đúng người và giờ. Version cũ bị từ chối (PT409).
- Chống trùng:
  - Gọi `check_my_reminders()` nhiều lần, kể cả đồng thời, thì mỗi mốc chỉ có 1 thông báo.
  - Hoãn thì có đúng 1 thông báo mới.
  - Việc đã hoàn thành hoặc đã huỷ không tạo thông báo.
- Mốc đã qua trong lúc "app đóng" được bù ở lần gọi đầu tiên.
- Không có quyền xoá. Lịch sử ghi đủ.
- Test DB Phase 1 vẫn đạt. Dữ liệu Phase 1 không đổi (so sánh trước và sau).

**Test e2e** (Chrome, trình duyệt cố ý để tiếng Anh và giờ New York; màn 360, 390, 768, 1366px):
- Tạo nhắc việc theo từng cách:
  - độc lập
  - chỉ gắn khách hàng
  - từ booking
  - cho từng xe của một booking 3 xe
- Bộ lọc 6 tab đúng nội dung. Việc quá hạn có màu đỏ và không tự ẩn.
- Thao tác: hoàn thành, hoãn (Deadline không đổi), sửa, huỷ, mở lại, mở booking.
- Hộp thông báo:
  - Thông báo xuất hiện khi mở app sau một mốc đã qua.
  - Không trùng khi hai máy mở cùng lúc.
  - Đã đọc trên máy này thì máy kia cũng thấy đã đọc.
- Đồng bộ điện thoại và laptop: sau khi tải lại, hoặc chậm nhất sau 60 giây.
- Phân quyền: staff không sửa được việc của người khác; viewer chỉ xem.
- Giờ Việt Nam hiện dạng DD/MM/YYYY HH:mm ở mọi chỗ.
- Tải lại trang hoặc đăng nhập máy khác không làm mất nhắc việc.
- Thanh điều hướng 5 ô và ô Thêm: không tràn ngang; nút Lưu không bị thanh điều hướng hay bàn phím che.
- Chạy lại toàn bộ test Phase 1 (smoke, polish, phase1-final, responsive). Test nào chạm vào thanh điều hướng sẽ được cập nhật theo 5 ô mới.

Dữ liệu thử chỉ nằm ở DB local và dự án **dev**, thuộc tổ chức "Công ty Test", tiêu đề bắt đầu bằng `[TEST]`.

## Nguồn đã kiểm tra (17/12/2026)
- Supabase pricing (gói Free: tạm dừng sau 1 tuần không hoạt động): https://supabase.com/pricing
- Apple, Web Push cho web app trên iOS 16.4+: https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
