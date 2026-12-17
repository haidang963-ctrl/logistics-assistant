# Phase 2: Lịch và Nhắc việc — thiết kế hoàn chỉnh (bản 2)

Trạng thái: **chờ duyệt lần cuối**. Chưa viết code, chưa tạo migration, chưa thay đổi database.
Bản 2 (17/12/2026) cập nhật theo góp ý của chủ dự án: 9 loại nhắc việc mới, trạng thái Chưa xử lý / Đã hoàn thành / Đã hoãn, mức ưu tiên, nhóm Hôm nay · Ngày mai · 7 ngày tới · Quá hạn · Đã hoàn thành, và kiểm tra đến hạn **không phụ thuộc Supabase Cron hay Push**.

**Mục tiêu:** người dùng không bỏ sót thời hạn đặt xe, cut-off, đóng hàng, hạ container, trả rỗng và giao hàng.

---

## 1. Rà soát bảng `reminders` hiện có

| Có sẵn (migration 0001) | Đánh giá |
|---|---|
| `id, org_id, booking_id, title, due_at, done, notes, assigned_to, version, created_at/by, updated_at/by` | Dùng lại được phần lớn |
| `booking_id` có `on delete cascade` | Đổi thành `set null`, để xoá booking (sau này) không làm mất nhắc việc |
| `done boolean` | Thay bằng `status` 3 giá trị |
| RLS: thành viên xem; owner/admin/staff thêm/sửa/xoá | Siết lại: không ai xoá; staff chỉ sửa việc mình tạo hoặc được giao |
| Trigger `touch_row` (version) và `audit_changes` (lịch sử) | Giữ nguyên. Mở rộng `audit_changes` để lịch sử nhắc việc gắn được với booking |
| Index `(org_id, done, due_at)` | Thay bằng index theo `status`, `remind_at`, `assigned_to` |

Giao diện chưa từng ghi vào bảng này, nên bảng đang trống. Migration vẫn chuyển dữ liệu an toàn nếu có dòng nào (`done = true` → `status = 'done'`).
Không bảng nào của Phase 1 (`bookings`, `booking_units`, danh mục, lịch sử) bị đổi cấu trúc hay dữ liệu. Chỉ có hàm `audit_changes()` được thay bằng bản mở rộng, và hàm này vẫn ghi y như cũ cho bookings/booking_units.

---

## 2. Database

### 2.1 Quan hệ

```
organizations ─┬─< reminders >──── bookings (tuỳ chọn, set null)
               │       │  └─────── booking_units (tuỳ chọn, set null; phải thuộc đúng booking)
               │       │  └─────── customers (tuỳ chọn, cho nhắc việc độc lập)
               │       │  └─────── profiles: assigned_to, created_by, completed_by
               │       └──< notifications >── profiles (người nhận)
               └─< audit_logs (lịch sử, có sẵn)
```
Một booking có nhiều nhắc việc; một xe/container có nhiều nhắc việc; nhắc việc có thể không gắn gì.

### 2.2 `reminders` (sửa bảng có sẵn)

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| `kind` | text, bắt buộc | `book_truck` Đặt xe · `confirm_supplier` Xác nhận nhà vận tải · `cutoff` Cut-off · `stuffing` Hạn đóng hàng · `container_drop` Hạn hạ container · `empty_return` Hạn trả container rỗng · `delivery` Hạn giao hàng · `free_time` Hết miễn phí neo container · `other` Nhắc việc khác |
| `title` | text, bắt buộc | Tự gợi ý theo loại + booking, ví dụ "Cut-off · BK-2612-0012". Sửa được |
| `notes` | text | Nội dung tự do (loại "Khác" dùng ô này là chính) |
| `booking_id` | uuid, tuỳ chọn | Booking liên quan |
| `unit_id` | uuid, tuỳ chọn, **mới** | Xe/container. Trigger kiểm tra xe thuộc đúng booking và tổ chức |
| `customer_id` | uuid, tuỳ chọn, **mới** | Chỉ dùng cho nhắc việc độc lập. Khi có booking thì khách hàng lấy theo booking |
| `due_at` | timestamptz, bắt buộc | **Thời hạn** nghiệp vụ (giờ cut-off, giờ lấy hàng…) |
| `remind_at` | timestamptz, bắt buộc, **mới** | **Ngày giờ cần nhắc**. Mặc định = thời hạn − "nhắc trước", hoặc nhập tay |
| `remind_before_min` | integer, **mới** | Số phút nhắc trước đã chọn (0, 30, 120, 1440…) để hiển thị lại "trước 1 ngày". Trống = nhập tay |
| `source` | text, **mới** | Thời hạn lấy từ đâu: `manual`, `booking_transport`, `unit_pickup`, `unit_delivery`. Dùng để cảnh báo khi giờ booking/xe đổi |
| `priority` | text, **mới** | `low` Thấp · `normal` Bình thường · `high` Cao. Mặc định `normal` |
| `status` | text, **mới** | `open` Chưa xử lý · `done` Đã hoàn thành · `snoozed` Đã hoãn |
| `snooze_count` | integer, **mới** | Số lần đã hoãn |
| `completed_at`, `completed_by` | **mới** | Ghi bởi hàm phía DB (giờ máy chủ, người đăng nhập) |
| `assigned_to` | có sẵn | Người phụ trách. Mặc định là người tạo |
| `version`, `created_*`, `updated_*` | có sẵn | Khoá lạc quan, người tạo/sửa |

**Trạng thái hiển thị** (tính khi đọc, không lưu, nên luôn đúng trên mọi máy):
- **Quá hạn**: chưa hoàn thành và `due_at < bây giờ`. Hiện đỏ, không bao giờ tự ẩn hay tự xoá, kể cả đang hoãn.
- **Đến giờ nhắc**: chưa hoàn thành, `remind_at <= bây giờ`, chưa quá hạn.
- **Đã hoãn**: `status = snoozed` và `remind_at` còn ở tương lai. Khi tới `remind_at` mới, việc hiện lại như "Đến giờ nhắc".

**Hoãn nhắc** chỉ dời `remind_at` (lựa chọn: 1 giờ, 3 giờ, 8:00 sáng mai, chọn giờ), **không dời thời hạn**. Muốn dời thời hạn thì dùng Chỉnh sửa (có ghi lịch sử).
Đến hạn **không** đổi trạng thái booking hay xe/container. Không có quyền xoá nhắc việc.

### 2.3 `notifications` (mới): hộp thông báo trong app

| Cột | Ý nghĩa |
|---|---|
| `id, org_id, user_id` | Người nhận (chỉ người đó đọc được) |
| `reminder_id` | Nhắc việc |
| `kind` | `remind` (đến giờ nhắc) · `due` (đến thời hạn) · `overdue` (quá hạn) · `assigned` (được giao việc) |
| `trigger_at` | Mốc thời gian gây ra thông báo (giá trị `remind_at`/`due_at` lúc đó) |
| `title, body` | Nội dung hiện ra |
| `created_at, read_at` | Đã đọc đồng bộ giữa các máy |

**Chống trùng:** khoá duy nhất `(reminder_id, user_id, kind, trigger_at)`. Dù hai máy cùng kiểm tra một lúc, hoặc kiểm tra lại nhiều lần, mỗi mốc chỉ có **một** thông báo cho mỗi người. Hoãn sang giờ mới thì `trigger_at` mới, nên được nhắc lại đúng một lần.
Mỗi nhắc việc có tối đa 3 lần nhắc tự nhiên: lúc **đến giờ nhắc**, lúc **đến thời hạn**, và khi **quá hạn**. Nhắc thêm lần nữa bằng nút Hoãn. (Nhiều mốc nhắc tuỳ ý trước hạn: xem mục 7, để sau.)

### 2.4 Hàm phía DB
- `check_my_reminders()`: tạo thông báo còn thiếu cho **người đang đăng nhập** (việc mình phụ trách, hoặc mình tạo mà chưa giao ai). Trả về số chưa đọc và các thông báo vừa tạo. Chạy với quyền của người gọi (RLS vẫn áp dụng); không cần Cron.
- `complete_reminder(id, version)`, `snooze_reminder(id, version, until)`, `reopen_reminder(id, version)`: đổi trạng thái, ghi người và giờ máy chủ, kiểm tra quyền và version (báo xung đột PT409 như Phase 1).
- Trigger khi giao việc cho người khác: tạo thông báo `assigned` cho người được giao.
- `audit_changes()` mở rộng: dòng lịch sử của nhắc việc mang `booking_id`, nên hiện trong lịch sử booking.

### 2.5 Quyền (RLS) — mọi thứ chỉ trong tổ chức của người dùng

| Vai trò | Xem | Tạo | Sửa / hoãn / hoàn thành | Xoá |
|---|---|---|---|---|
| owner, admin | mọi nhắc việc của tổ chức | có | mọi nhắc việc | không ai |
| staff | mọi nhắc việc của tổ chức | có | việc mình tạo **hoặc** được giao | không ai |
| viewer | mọi nhắc việc của tổ chức | không | không | không ai |

`notifications`: mỗi người chỉ xem và đánh dấu đã đọc thông báo của mình. Không ai sửa hay xoá lịch sử.

---

## 3. Luồng nghiệp vụ

**Tạo**
1. Mở form từ trang Nhắc việc (nút "+"), từ trang chi tiết booking (thẻ "Nhắc việc"), hoặc từ một xe trong booking.
2. Chọn loại → tiêu đề tự điền; booking/xe điền sẵn nếu mở từ booking.
3. Chọn thời hạn:
   - lấy từ dữ liệu: giờ vận chuyển (booking), giờ lấy hàng của xe, giờ giao hàng của xe; hoặc
   - nhập tay (bắt buộc với cut-off, đóng hàng, hạ container, trả rỗng, miễn phí neo, vì booking chưa có các trường này).
4. Chọn "Nhắc trước": Đúng hạn · 30 phút · 2 giờ · 1 ngày · 2 ngày · Tự chọn ngày giờ. App tính `remind_at` và hiện rõ "Sẽ nhắc lúc 17/12/2026 08:00".
5. Người phụ trách (mặc định: mình), ưu tiên, nội dung → Lưu. Chỉ báo "Đã lưu" sau khi máy chủ xác nhận.

**Xử lý:** khi đến giờ nhắc, việc hiện trong nhóm Hôm nay, có thông báo trong hộp thư, và tăng số trên chuông. Người dùng chọn:
- **Hoàn thành**: ghi người và giờ hoàn thành, chuyển sang nhóm "Đã hoàn thành" (vẫn lưu, không xoá).
- **Hoãn nhắc**: chọn giờ nhắc lại.
- **Chỉnh sửa**: đổi thời hạn, người phụ trách, nội dung… Mọi thay đổi vào lịch sử.
- **Mở booking** liên quan.
- **Mở lại**: một việc đã hoàn thành có thể đưa về Chưa xử lý (có ghi lịch sử).

**Khi giờ booking/xe thay đổi**, thời hạn nhắc việc **không** tự dời. Nhắc việc có `source` khác `manual` sẽ hiện cảnh báo "Giờ lấy hàng đã đổi thành …" và nút "Cập nhật theo giờ mới". Chỉ đổi khi người dùng bấm.

---

## 4. Kiểm tra đến hạn trên Supabase Free (không phụ thuộc Cron/Push)

- Mỗi lần mở app, khi quay lại app (tab/ứng dụng hiện lên lại), và **mỗi 60 giây khi app đang mở**, app gọi `check_my_reminders()`.
- Danh sách Nhắc việc và số trên Tổng quan luôn **đọc trực tiếp từ database** theo giờ máy chủ, nên đúng ngay cả khi chưa có thông báo nào được tạo.
- Số chưa đọc và trạng thái đã đọc lưu trên máy chủ: đọc trên iPhone thì laptop cũng thấy đã đọc.
- Không dùng Realtime để giữ đơn giản và tránh giới hạn kết nối; 60 giây hỏi lại là đủ cho nhắc việc.
- Mất mạng: app báo mất mạng như Phase 1 và hiển thị dữ liệu lần tải cuối; khi có mạng thì kiểm tra lại ngay.
- Giới hạn cần nói rõ: **khi mọi người đều đóng app, không có thông báo nào được gửi**. Lần mở app tiếp theo sẽ hiện đầy đủ việc đến hạn, quá hạn và thông báo chưa đọc. Thông báo đến trong vòng khoảng 1 phút khi app đang mở, không phải tuyệt đối đúng giờ.
- Supabase Free tạm dừng dự án sau 1 tuần không ai dùng; cơ chế này không đổi gì vì mở app là kiểm tra lại. Chi phí: 0 đồng.

---

## 5. Giao diện

### 5.1 Điều hướng
- **Máy tính:** thêm "Nhắc việc" vào sidebar (sau Điều xe) và chuông thông báo có số chưa đọc ở đầu sidebar.
- **Điện thoại (đề xuất):** thanh dưới vẫn 5 ô: Tổng quan · Booking · Điều xe · **Nhắc việc** (có số việc đến hạn) · **Thêm** (Báo giá, Dữ liệu & Sao lưu, Đăng xuất). Chuông ở thanh trên.
  Lý do: 6 ô ở màn 360px mỗi ô chỉ còn 60px, dễ bấm nhầm. Báo giá hiện chỉ là trang chờ Phase 3. Phương án khác nếu bạn muốn giữ nguyên: 6 ô.

### 5.2 Tổng quan
Thay ô "Việc cần làm" bằng 3 ô bấm được: **Quá hạn** (đỏ), **Hôm nay**, **7 ngày tới**. Thêm thẻ "Việc hôm nay" (tối đa 8 dòng, nút Hoàn thành ngay trên dòng). Thêm lý do "Chưa điều xe" vào thẻ "Cần chú ý" cho booking sắp chạy mà chưa có xe/tài xế; từ đó tạo nhắc "Đặt xe" bằng một chạm.

### 5.3 Trang Nhắc việc
- Nhóm theo thứ tự: **Quá hạn** · **Hôm nay** (gồm cả việc đã đến giờ nhắc từ trước mà chưa xử lý) · **Ngày mai** · **7 ngày tới** · **Sau đó** · **Đã hoàn thành** (30 ngày gần nhất, có "Xem thêm"). Mỗi nhóm hiện số lượng; nhóm Quá hạn luôn mở và ở trên cùng.
- Bộ lọc: khách hàng, booking (tìm theo mã), loại, người phụ trách (mặc định "Của tôi", chọn "Tất cả" được), ưu tiên. Bộ lọc nhớ trên URL để quay lại không mất.
- Mỗi dòng: giờ nhắc · biểu tượng loại · tiêu đề · booking/xe · khách hàng · thời hạn · người phụ trách · nhãn ưu tiên Cao (đỏ) · nhãn Quá hạn / Đã hoãn.
- **Điện thoại:** dạng thẻ. Vòng tròn bên trái = Hoàn thành một chạm (có "Hoàn tác" 5 giây). Chạm thẻ mở bảng chi tiết trượt từ dưới lên với 4 nút lớn: **Hoàn thành · Hoãn · Sửa · Mở booking**. Nút "+" nổi ở góc dưới, trên thanh điều hướng.
- **Máy tính:** bảng có cột như trên, nút thao tác ở cuối dòng; bấm dòng mở bảng chi tiết bên phải.

### 5.4 Form tạo/sửa (ưu tiên iPhone)
Bảng trượt từ dưới lên (máy tính: hộp thoại). Thứ tự:
1. **Loại**: 9 ô chạm dạng lưới 3×3 có biểu tượng.
2. **Booking / Xe**: tìm theo mã booking; chọn xe nếu booking có nhiều xe ("Xe 2/3 · MSKU1234567"). Bỏ trống = độc lập (có thể chọn khách hàng).
3. **Thời hạn**: nút nhanh lấy giờ từ booking/xe, hoặc nhập ngày (DD/MM/YYYY) + giờ (24h).
4. **Nhắc trước**: chip Đúng hạn · 30 phút · 2 giờ · 1 ngày · 2 ngày · Tự chọn. Dòng xác nhận "Sẽ nhắc lúc …".
5. **Tiêu đề** (đã điền sẵn), **Người phụ trách**, **Ưu tiên** (3 nút), **Nội dung**.
Nút Lưu cố định cuối bảng, không bị bàn phím che (dùng lại cách đã làm ở Phase 1).

### 5.5 Trang chi tiết Booking
Thẻ "Nhắc việc (n)" dưới thẻ Xe/Container: các nhắc việc của booking, việc quá hạn lên đầu, nút "+ Thêm nhắc việc". Mỗi thẻ xe có nút "Nhắc việc cho xe này". Lịch sử booking hiện cả thao tác trên nhắc việc.

### 5.6 Hộp thông báo
Bấm chuông mở danh sách thông báo mới nhất (chưa đọc in đậm). Bấm một thông báo → mở nhắc việc và đánh dấu đã đọc. Có "Đánh dấu tất cả đã đọc". Khi lần kiểm tra tạo thông báo mới, app hiện một thông báo nổi ngắn (toast).

---

## 6. Làm ngay trong Phase 2

**Đợt 2A — cốt lõi**
- Migration `20261218000003_reminders.sql` + rollback + test DB.
- Trang Nhắc việc: nhóm, bộ lọc, tạo/sửa, hoàn thành, hoãn, mở lại, mở booking; thẻ trong booking và từng xe.
- Tổng quan: 3 ô số + "Việc hôm nay" + lý do "Chưa điều xe".
- Hộp thông báo trong app + kiểm tra đến hạn khi mở app và mỗi 60 giây.
- Lịch sử thao tác.

**Đợt 2B — sau khi 2A được nghiệm thu**
- Lịch xem theo ngày, tuần, tháng (tự viết, không thêm thư viện).
- Thông báo trình duyệt khi người dùng bấm "Bật thông báo" và cho phép. Chỉ hiện khi app/tab còn đang chạy. Chỉ máy vừa tạo thông báo hiện thông báo hệ thống, nên không hiện trùng trên nhiều máy.

## 7. Để giai đoạn sau (không làm trong Phase 2 nếu chưa được duyệt riêng)
- **Push khi app đóng** (Web Push + Edge Function + Supabase Cron, khoá VAPID). Trên iPhone cần iOS 16.4+ và cài app lên Màn hình chính. Miễn phí trong giới hạn gói Free, nhưng dừng khi dự án bị tạm dừng.
- Nhiều mốc nhắc tuỳ ý cho một nhắc việc (bảng `reminder_alerts`). Trong Phase 2 nhắc nhiều lần bằng: giờ nhắc + thời hạn + quá hạn + hoãn.
- Tự tạo nhắc việc theo quy tắc (ví dụ mỗi booking mới tự có nhắc "Đặt xe").
- Nhắc việc lặp lại (hằng ngày/tuần).
- Thêm trường cut-off / hạn trả rỗng vào booking (hiện nhập tay trong nhắc việc để không đổi bảng booking).
- Email/Zalo/SMS.

---

## 8. Kế hoạch migration và rollback

1. **Viết và test local:** migration + rollback chạy trên PostgreSQL thử: áp dụng → test → rollback → áp dụng lại, để chắc chắn rollback sạch.
2. **Dự án dev (bạn chạy trong SQL Editor):** trước khi chạy, chạy `select count(*) from reminders;` để ghi lại số dòng. Chạy migration, rồi chạy câu kiểm tra mình gửi kèm (số cột mới, chính sách RLS, số dòng không đổi).
3. **Production:** chỉ khi bạn duyệt sau khi nghiệm thu trên dev. Trước khi chạy: sao lưu bảng `reminders` (đang trống) bằng CSV trong Table Editor.
4. **Rollback** (`supabase/rollback/20261218000003_reminders_down.sql`): xoá `notifications`, các hàm và trigger mới; khôi phục cột `done` từ `status`; bỏ các cột mới; khôi phục FK `on delete cascade`, RLS và index cũ; khôi phục `audit_changes()` bản cũ. Dữ liệu Phase 1 không liên quan nên không bị ảnh hưởng. Mất mát duy nhất khi rollback: các thông tin chỉ có ở Phase 2 (loại, ưu tiên, giờ nhắc, thông báo). Phần lịch sử của nhắc việc trong `audit_logs` vẫn còn.
5. Migration chạy trong một transaction: lỗi giữa chừng thì không thay đổi gì.

## 9. Kế hoạch kiểm thử

**Test database** (SQL, chạy local):
- RLS từng vai trò: owner, admin, staff (người tạo / được giao / người khác), viewer; người của tổ chức khác không thấy gì.
- Gắn xe của booking khác hoặc tổ chức khác bị từ chối.
- Chống trùng: gọi `check_my_reminders()` nhiều lần và đồng thời → mỗi mốc 1 thông báo. Hoãn → đúng 1 thông báo mới.
- Hoàn thành/hoãn/mở lại ghi đúng người và giờ; version cũ bị từ chối (PT409).
- Không có quyền xoá; lịch sử ghi đủ; dữ liệu Phase 1 không đổi (so sánh trước/sau).

**Test e2e** (Chrome, trình duyệt cố ý để tiếng Anh và giờ New York; màn 360, 390, 768, 1366px):
- Tạo nhắc việc độc lập; từ booking; cho từng xe của booking 3 xe.
- Nhắc trước hạn (giờ nhắc đã qua, chưa quá hạn) và quá hạn: đúng nhóm, đỏ, không tự ẩn.
- Hoàn thành, hoãn, sửa, mở lại, mở booking.
- Đồng bộ điện thoại/laptop: hoàn thành trên máy này, máy kia thấy sau khi tải lại hoặc sau tối đa 60 giây; đọc thông báo trên máy này thì máy kia thấy đã đọc.
- Phân quyền: staff không sửa được việc của người khác; viewer chỉ xem.
- Giờ Việt Nam DD/MM/YYYY HH:mm ở mọi chỗ.
- Hai máy mở cùng lúc không tạo thông báo trùng.
- Tải lại trang hoặc đăng nhập máy khác không mất nhắc việc.
- Không tràn ngang, nút Lưu không bị thanh điều hướng/bàn phím che.
- Chạy lại toàn bộ test Phase 1 (smoke, polish, phase1-final, responsive) để chắc không hỏng gì.

Dữ liệu thử chỉ ở DB local và dự án **dev**, thuộc tổ chức "Công ty Test", tiêu đề bắt đầu bằng `[TEST]`.

---

## 10. Cần bạn chốt (nếu không có ý kiến, mình làm theo đề xuất)

1. **Huỷ nhắc việc không còn cần:** yêu cầu mới có 3 trạng thái (không có "Đã huỷ"). Đề xuất: **thêm trạng thái "Đã huỷ"** (có lý do, ghi lịch sử, không xoá), vì nếu không, việc tạo nhầm sẽ nằm mãi ở nhóm Quá hạn hoặc phải bấm "Hoàn thành" sai sự thật.
2. **Thanh điều hướng điện thoại:** đề xuất 5 ô với ô "Thêm" (mục 5.1), hay giữ 6 ô.

## Nguồn đã kiểm tra (17/12/2026)
- Supabase pricing (gói Free: tạm dừng sau 1 tuần không hoạt động, 500.000 lượt gọi Edge Function/tháng): https://supabase.com/pricing
- Apple, Web Push cho web app iOS 16.4+: https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
- Supabase Cron: https://supabase.com/modules/cron
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
