# Phase 2: Lịch và Nhắc việc — rà soát và đề xuất thiết kế

Trạng thái: **chờ duyệt** (chưa viết code, chưa tạo migration). Ngày: 17/12/2026.

## 1. Rà soát hiện trạng (Bước 1)

**Đã có**
- Bảng `reminders` (từ migration 0001): `title`, `due_at`, `done` (true/false), `notes`, `assigned_to`, `booking_id`, `version`, người tạo/sửa. Có RLS (thành viên xem, owner/admin/staff ghi), trigger `touch_row` (version), trigger lịch sử `audit_changes`.
- Tổng quan có ô "Việc cần làm" đếm `reminders.done = false`. Không có giao diện nào tạo/sửa nhắc việc, nên bảng đang trống.
- App đã là PWA (service worker do vite-plugin-pwa tạo), cài được lên màn hình chính.
- Có sẵn: giờ Việt Nam (`src/lib/time.ts`), ô nhập ngày/giờ 24h, khoá lạc quan, lịch sử, dialog, responsive.

**Còn thiếu so với yêu cầu**
- Loại nhắc việc, gắn với xe/container, trạng thái 4 giá trị, người/thời điểm hoàn thành và huỷ.
- Nhắc nhiều lần trước hạn, chống trùng thông báo.
- Hộp thông báo trong app, quyền thông báo trình duyệt, đăng ký push, bộ lập lịch chạy nền.
- Trang Nhắc việc, lịch ngày/tuần/tháng, tạo nhanh, tạo từ booking/xe, số liệu trên Tổng quan.
- Lịch sử của nhắc việc chưa gắn vào booking (trigger lịch sử chỉ biết bookings/booking_units).
- Phân quyền theo người tạo / người phụ trách (hiện staff sửa được mọi dòng).

## 2. Thiết kế database (migration riêng `20261218000003_reminders.sql` + rollback)

Nâng cấp bảng `reminders` có sẵn (đang trống) thay vì tạo bảng mới; không đụng bảng Phase 1.

### 2.1 `reminders` (sửa)
| Cột | Ghi chú |
|---|---|
| `kind` | `dispatch` (đặt xe), `cutoff_si`, `cutoff_vgm`, `cutoff_cy` (hạ container), `cutoff_other`, `pickup`, `delivery`, `empty_return` (trả rỗng), `free_time` (hết hạn neo cont miễn phí), `custom` |
| `booking_id` | có sẵn, không bắt buộc. Đổi `on delete cascade` → `set null` để xoá booking không làm mất nhắc việc |
| `unit_id` (mới) | xe/container, không bắt buộc, `on delete set null`. Trigger kiểm tra xe thuộc đúng booking và tổ chức |
| `due_at` | bắt buộc (giờ UTC, hiển thị giờ VN) |
| `status` (mới) | `open` (Chưa xử lý), `done` (Đã xử lý), `cancelled` (Đã huỷ). Thay cho cột `done` (chuyển dữ liệu rồi bỏ cột; rollback tạo lại) |
| "Quá hạn" | **không lưu**, tính khi đọc: `status = open` và `due_at < now()`. Lý do: luôn đúng ngay lập tức, không cần job sửa dữ liệu, không lệch giữa các máy |
| `assigned_to` | có sẵn. Trống = người tạo phụ trách |
| `notes` | có sẵn |
| `completed_at`, `completed_by`, `cancelled_at`, `cancelled_by` (mới) | ghi bằng hàm `set_reminder_status()` phía DB (lấy `now()` và người đăng nhập, không tin giờ máy khách) |
| `created_at`, `created_by` | có sẵn |

Nhắc việc không bao giờ tự xoá; không có quyền DELETE cho ai (huỷ thay cho xoá). Đến hạn **không** đổi trạng thái booking/xe.

### 2.2 `reminder_alerts` (mới): các mốc nhắc trước hạn
`id`, `org_id`, `reminder_id`, `offset_minutes` (0 = đúng hạn, 30, 120, 1440…), `remind_at` (= `due_at − offset`, trigger tự tính lại khi đổi hạn), `fired_at`.
Một nhắc việc có nhiều mốc. Mặc định khi tạo: đúng hạn + 1 mốc theo loại (ví dụ cut-off: trước 1 ngày và 2 giờ). Người dùng thêm/bớt được.
Khi đổi `due_at`, các mốc chưa đến được tính lại và `fired_at` reset; mốc đã qua không bắn lại.

### 2.3 `notifications` (mới): hộp thông báo trong app
`id`, `org_id`, `user_id` (người nhận), `reminder_id`, `alert_id`, `kind` (`before`, `due`, `overdue`, `assigned`), `title`, `body`, `created_at`, `read_at`, `push_sent_at`.
**Chống trùng:** khoá duy nhất `(alert_id, user_id)` và `(reminder_id, user_id, kind='overdue')`. Job chạy lại, hai máy cùng mở, hay push gửi lại đều không tạo bản thứ hai.
Người nhận: người phụ trách (hoặc người tạo nếu chưa giao). Khi giao việc cho người khác, người đó nhận thông báo `assigned`.

### 2.4 `push_subscriptions` (mới, dùng ở bước 3 thông báo)
`id`, `user_id`, `endpoint` (duy nhất), `p256dh`, `auth`, `user_agent`, `created_at`, `last_success_at`, `fail_count`. Mỗi thiết bị một dòng; endpoint hết hạn (HTTP 404/410) thì tự gỡ.

### 2.5 Hàm phía DB
- `fire_reminder_alerts()` (security definer): tìm mốc `remind_at <= now()` chưa bắn của nhắc việc `open`, tạo `notifications`, ghi `fired_at`, tạo thông báo `overdue` một lần khi quá hạn. Chạy mỗi phút bằng **Supabase Cron (pg_cron)**.
- `set_reminder_status(id, status, version)`: hoàn thành / huỷ / mở lại, ghi người và giờ, kiểm tra quyền và version.
- `audit_changes()` mở rộng để lịch sử nhắc việc hiện trong lịch sử booking liên quan.

### 2.6 Quyền (RLS)
| Vai trò | Xem | Tạo | Sửa / huỷ | Hoàn thành |
|---|---|---|---|---|
| owner, admin | mọi nhắc việc của tổ chức | có | mọi nhắc việc | mọi nhắc việc |
| staff | mọi nhắc việc của tổ chức | có | nhắc việc mình tạo hoặc được giao | mình tạo hoặc được giao |
| viewer | mọi nhắc việc của tổ chức | không | không | không |

Thông báo và đăng ký push: mỗi người chỉ thấy/sửa của chính mình (đánh dấu đã đọc). Không ai xoá được lịch sử.

## 3. Kiến trúc thông báo (theo thứ tự ưu tiên)

| Mức | Cách làm | Khi nào hoạt động | Chi phí |
|---|---|---|---|
| 1. Trong app | Job DB tạo `notifications`; app nhận qua Supabase Realtime (dự phòng: hỏi lại mỗi 60 giây). Chuông có số chưa đọc + thông báo nổi | Khi app đang mở (bất kỳ thiết bị nào) | Miễn phí |
| 2. Trình duyệt/điện thoại | Khi người dùng bấm "Bật thông báo" và cho phép, app hiện thông báo hệ thống cho thông báo mới | Khi app/tab còn đang chạy (kể cả tab nền trên máy tính). iPhone: chỉ khi app đang mở | Miễn phí |
| 3. Push khi app đóng | Web Push chuẩn (VAPID). pg_cron gọi Edge Function `send-push` mỗi phút để gửi thông báo chưa push | Android/Windows/Mac: trình duyệt hỗ trợ push. **iPhone: iOS 16.4+, phải "Thêm vào Màn hình chính" và mở từ biểu tượng đó**, rồi bấm bật thông báo | Miễn phí trong giới hạn |

**Giới hạn cần biết (nói rõ, không hứa quá):**
- Độ trễ: job chạy mỗi phút, nên thông báo thường đến trong khoảng 1–2 phút sau mốc. Giao thông báo cuối cùng do Apple/Google quyết định, có thể chậm khi máy tiết kiệm pin, mất mạng hoặc bị tắt thông báo; không có cam kết đúng giờ tuyệt đối.
- **Dự án Supabase gói Free bị tạm dừng sau 1 tuần không hoạt động.** Khi bị dừng, job lập lịch và push cũng dừng. Dùng hằng ngày thì không bị; nếu nghỉ dài cần mở app hoặc lên Pro.
- Gói Free Supabase: 500.000 lượt gọi Edge Function/tháng (job mỗi phút dùng khoảng 44.000), Realtime 200 kết nối đồng thời, 2 triệu tin/tháng, DB 500 MB, tối đa 2 dự án đang chạy (đủ cho dev + prod). Gói Pro: từ 25 USD/tháng, chỉ cần khi vượt giới hạn hoặc không muốn bị tạm dừng.
- Không cần tài khoản Apple Developer để gửi Web Push.
- Không cần dịch vụ trả phí bên ngoài (OneSignal, Firebase…). Cloudflare Workers Cron (gói Free: 5 cron/tài khoản, 10 ms CPU) chỉ là phương án dự phòng, không dùng nếu Supabase Cron hoạt động.
- Việc cần làm ở phía bạn khi triển khai mức 3: bật extension `pg_cron` và `pg_net`, tạo cặp khoá VAPID và lưu vào Supabase Secrets (mình sẽ ghi từng bước). Khoá bí mật chỉ nằm ở Supabase, không bao giờ ở frontend.

## 4. Giao diện

- **Điều hướng:** thêm mục "Nhắc việc" (biểu tượng chuông/lịch). Điện thoại: thanh dưới giữ 5 mục: Tổng quan, Booking, Điều xe, **Nhắc việc**, **Thêm** (Báo giá, Dữ liệu & Sao lưu, Bật thông báo, Đăng xuất). Máy tính: thêm vào sidebar. Chuông có số chưa đọc ở thanh trên (điện thoại) và sidebar (máy tính).
- **Tổng quan:** thay ô "Việc cần làm" bằng 3 số bấm được: **Hôm nay** (hạn trong hôm nay, còn mở), **Sắp đến hạn** (7 ngày tới), **Quá hạn** (đỏ). Thêm danh sách "Việc hôm nay".
- **Trang Nhắc việc:** 2 chế độ **Danh sách** và **Lịch**.
  - Danh sách nhóm theo: Quá hạn, Hôm nay, Ngày mai, Sau đó. Mỗi dòng: giờ, loại, tiêu đề, booking/xe, người phụ trách; nút ✓ Hoàn thành ngay trên dòng.
  - Bộ lọc: khoảng ngày, loại, trạng thái (mặc định: Chưa xử lý + Quá hạn), người phụ trách (mặc định "Của tôi" / "Tất cả").
  - Lịch: Ngày / Tuần / Tháng. Tháng là lưới có chấm màu theo trạng thái; bấm ngày để xem danh sách. Trên điện thoại, Tuần hiển thị dạng danh sách theo ngày cho dễ đọc. Tự viết, không thêm thư viện.
- **Tạo nhanh:** nút "+" nổi trên trang Nhắc việc (điện thoại) và nút "Nhắc việc mới". Form ngắn: Loại (chạm chọn), Tiêu đề (tự gợi ý theo loại), Ngày giờ hạn, Nhắc trước (chip: Đúng hạn, 30 phút, 2 giờ, 1 ngày), Người phụ trách, Booking/xe (không bắt buộc), Ghi chú.
- **Từ Booking:** trang chi tiết booking có thẻ "Nhắc việc" (danh sách + nút thêm). Từng xe có nút tạo nhắc việc riêng. Gợi ý sẵn hạn từ dữ liệu: Nhắc lấy hàng = giờ lấy hàng của xe, Nhắc giao hàng = giờ giao, Nhắc đặt xe = giờ vận chuyển của booking. Chỉ là gợi ý; người dùng xác nhận mới lưu.
- **Nhắc đặt xe tự động?** Đề xuất: không tạo tự động. Tổng quan đã có danh sách "Cần chú ý"; thêm lý do "Chưa điều xe" cho booking sắp chạy mà chưa có xe/tài xế. Người dùng tạo nhắc việc từ đó bằng một chạm.
- Đổi giờ booking/xe **không** tự dời hạn nhắc việc; nhắc việc gắn booking sẽ hiện cảnh báo "Giờ booking đã đổi" để người dùng tự quyết.

## 5. Kế hoạch làm và test (sau khi duyệt)

1. Migration + rollback + test DB (RLS từng vai trò, chống trùng, job bắn mốc, chuyển trạng thái).
2. Trang Nhắc việc (danh sách, lọc, tạo/sửa/hoàn thành/huỷ), tạo từ booking/xe, Tổng quan.
3. Lịch ngày/tuần/tháng.
4. Thông báo mức 1 và 2 (hộp thông báo, Realtime, quyền trình duyệt).
5. Mức 3 push (Edge Function + cron), làm sau cùng và chỉ bật sau khi bạn tạo khoá VAPID.

Mỗi bước có test e2e ở 360, 390, 768, 1366px: tạo độc lập, từ booking, cho từng xe; nhắc trước hạn và quá hạn (giả lập giờ trong DB test); hoàn thành, huỷ, sửa; đồng bộ iPhone/laptop; quyền người tạo/người phụ trách/viewer; giờ VN khi trình duyệt để giờ Mỹ; không trùng thông báo; tải lại/đăng nhập máy khác không mất dữ liệu.
Dữ liệu thử chỉ ở DB local và dự án dev, tiêu đề bắt đầu bằng `[TEST]`. Không chạy migration trên production khi chưa được bạn đồng ý.

## Nguồn đã kiểm tra (17/12/2026)
- Supabase pricing: https://supabase.com/pricing
- Supabase Cron: https://supabase.com/modules/cron , lập lịch Edge Function: https://supabase.com/docs/guides/functions/schedule-functions
- Apple, Web Push cho web app iOS 16.4+: https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
