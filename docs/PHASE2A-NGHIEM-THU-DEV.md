# Phase 2A — Hướng dẫn nghiệm thu trên Supabase DEV

Tài liệu này dành cho chủ dự án (Dang). Môi trường làm việc của Claude không truy cập được `*.supabase.co`,
nên các bước trên DEV do bạn chạy trong Supabase Dashboard. Mọi script đã được chạy thử trên database local
(có dữ liệu Phase 1), kể cả rollback và chạy lại.

**Không làm gì trên Production.** Hiện chưa có project Production. Khi có, cũng không chạy các bước dưới đây trên đó nếu chưa duyệt riêng.

Thứ tự: (1) xác nhận đúng DEV → (2) sao lưu → (3) chụp dữ liệu → (4) chạy migration → (5) kiểm tra PASS/FAIL → (6) thử app trên iPhone và laptop → (7) dọn bản chụp.

---

## 1. Xác nhận đúng project DEV

1. Mở https://supabase.com/dashboard. Trong danh sách project, chọn project DEV (nên đặt tên có chữ `dev`, ví dụ `logistics-assistant-dev`).
2. Ghi lại **Project ref**: là đoạn mã trong địa chỉ trình duyệt `supabase.com/dashboard/project/<ref>`, cũng có ở *Project Settings → General*.
3. Mở file `.env.development.local` trên laptop. Dòng `VITE_SUPABASE_URL` phải là `https://<ref>.supabase.co` với **cùng ref**, và `VITE_APP_ENV=development`.
4. Chạy app (`npm run dev`). Cạnh logo phải có nhãn vàng **development**. Bản Production không có nhãn này.
5. Nếu tổ chức Supabase có nhiều project: kiểm tra lại tên và ref ở góc trên bên trái của SQL Editor trước **mỗi** lần bấm Run.

Nếu chưa có project DEV: tạo project mới (gói Free, region Singapore). Chạy lần lượt `supabase/migrations/20261217000001_foundation.sql` và `20261217000002_booking_save.sql`, tạo tài khoản như hướng dẫn trong README, nhập vài booking `[TEST]`. Sau đó làm tiếp từ bước 2, để kiểm tra luôn việc migration không làm hỏng dữ liệu có sẵn.

## 2. Sao lưu trước khi chạy migration

Gói Free của Supabase **không có** bản sao lưu hằng ngày để tải về hoặc khôi phục từ Dashboard. Supabase khuyên tự xuất dữ liệu bằng CLI. Vì vậy cần tự sao lưu.

**Cách A (khuyên dùng): tải bản dump về máy.**
1. Cài PostgreSQL client bản 17 cho Windows, chỉ cần phần *Command Line Tools*.
2. Trong Dashboard, bấm **Connect**. Copy chuỗi **Session pooler** (cổng 5432) và thay `[YOUR-PASSWORD]` bằng mật khẩu database. Nếu quên mật khẩu, đặt lại ở *Database Settings*.
3. Trong PowerShell:

```powershell
pg_dump "postgresql://postgres.<ref>:<mật-khẩu>@<host-pooler>:5432/postgres" `
  --schema=public --format=custom --no-owner --file="la_dev_truoc_phase2a_17-12-2026.dump"
```

4. Kiểm tra file vừa tạo lớn hơn 0 KB, rồi cất vào một thư mục an toàn. Không gửi file này hay mật khẩu cho ai, kể cả vào khung chat.

Nếu đã cài Supabase CLI và Docker, có thể dùng cách chính thức: `supabase db dump --db-url "<chuỗi kết nối>" -f schema.sql`, sau đó `... -f data.sql --use-copy --data-only`.

**Cách B (lớp bảo vệ thêm, bắt buộc cho bước 5): chụp dữ liệu ngay trong database.** Xem bước 3.

Chỉ khôi phục từ dump khi có sự cố nghiêm trọng và sau khi đã thống nhất với nhau. Lệnh khôi phục sẽ ghi đè dữ liệu.

## 3. Chụp dữ liệu hiện có

SQL Editor → New query → dán toàn bộ `supabase/acceptance/2a_1_snapshot_before.sql` → Run.

- Script sao chép mọi bảng `public` sang schema riêng `la_backup_2a`, kèm số dòng và dấu vân tay (md5) của từng bảng. Schema này không mở ra API.
- Script không sửa và không xoá gì trong `public`.
- Script tự dừng nếu đã chụp trước đó hoặc nếu migration 0003 đã chạy rồi.
- Kết quả là một bảng liệt kê từng bảng kèm số dòng. Chụp màn hình bảng này.

## 4. Chạy migration 0003

SQL Editor → New query → dán **toàn bộ** `supabase/migrations/20261218000003_reminders.sql` → Run.

- Kết quả mong đợi: `Success. No rows returned`.
- Cả file nằm trong một transaction. Nếu báo lỗi, **không có gì thay đổi**. Hãy gửi mình nội dung lỗi, đừng sửa tay.

## 5. Kiểm tra PASS/FAIL bằng SQL

Dán `supabase/acceptance/2a_2_verify_after.sql` → Run. Script chỉ đọc, không ghi gì. Mọi dòng phải là **PASS**, riêng dòng đầu là INFO.

Script kiểm tra:
- Mọi bảng Phase 1 giữ nguyên số dòng và nội dung so với bản chụp.
- Lịch sử cũ không mất dòng nào.
- Nhắc việc cũ còn đủ, không trùng, và được chuyển đúng trạng thái.
- Không có thông báo trùng.
- RLS bật trên mọi bảng.
- Người chưa đăng nhập không có quyền gì.
- Không ai xoá được nhắc việc.
- Người dùng chỉ sửa được trạng thái đã đọc của thông báo.
- Đủ các hàm của Phase 2A.

Một dòng **CHECK** nghĩa là số dòng khớp nhưng nội dung khác. Trường hợp này thường do có người sửa dữ liệu trên DEV sau khi chụp. Gửi mình ảnh chụp để xem cùng.

## 6. Thử app trên laptop và iPhone (dữ liệu thử ghi `[TEST]`)

Trên laptop chạy `npm run dev -- --host`. Laptop mở `http://localhost:5173`. iPhone dùng cùng Wi-Fi, mở `http://<IP-laptop>:5173` bằng Safari. Đăng nhập cùng một tài khoản trên cả hai máy.

| # | Hạng mục | Cách làm | Kết quả đúng |
|---|---|---|---|
| 1 | Phase 1 vẫn chạy | Mở 2–3 booking cũ, Điều xe, tạo 1 booking `[TEST]` có 2 xe, đổi trạng thái 1 xe | Như trước; trạng thái booking không tự đổi theo xe |
| 2 | Đặt xe | Booking `[TEST]` → Thêm nhắc việc → Đặt xe → chip "Giờ vận chuyển" → Nhắc trước 1 ngày | Tiêu đề tự điền; "Sẽ nhắc lúc" = giờ vận chuyển − 1 ngày |
| 3 | Xác nhận NVT và tài xế | Chuông ở dòng Xe 1 → Xác nhận NVT → chip "Giờ lấy hàng xe 1" → giao cho nhân viên | Gắn Xe 1; nhân viên nhận 1 thông báo giao việc |
| 4 | Cut-off, đóng hàng, giao hàng, hạ cont, trả rỗng | Mỗi loại một nhắc việc, gắn booking hoặc từng xe | Đúng loại, đúng xe, đúng khách hàng |
| 5 | Neo container, phát sinh | Loại "Miễn phí neo"; loại "Khác" chỉ gắn khách hàng | Hiện đúng ở tab theo thời điểm nhắc |
| 6 | Deadline và Thời điểm nhắc độc lập | Hoãn 1 giờ; sửa riêng Deadline; sửa riêng Thời điểm nhắc | Hoãn chỉ đổi giờ nhắc; sửa cái nào chỉ đổi cái đó; lịch sử ghi giờ cũ → mới |
| 7 | Đổi giờ xe | Sửa giờ lấy hàng của Xe 1 trong booking | Deadline không tự đổi; chi tiết nhắc việc báo giờ đã đổi, có nút "Cập nhật theo giờ mới" |
| 8 | Quá hạn | Tạo nhắc việc có Deadline đã qua vài phút, đóng app 2 phút rồi mở lại trên cả 2 máy | Đúng 1 thông báo "Quá hạn"; chấm đỏ ở "Thêm"; đọc thông báo hay hoãn đều vẫn nằm ở tab Quá hạn |
| 9 | Đồng bộ | Hoàn thành trên iPhone, quay lại laptop (hoặc chờ ≤ 60 giây) | Laptop tự cập nhật, không cần tải lại |
| 10 | Sửa trùng | Mở cùng nhắc việc trên 2 máy, lưu ở máy này rồi lưu ở máy kia | Máy lưu sau bị từ chối, dữ liệu máy trước giữ nguyên |
| 11 | Giờ Việt Nam | Đổi múi giờ laptop sang Tokyo hoặc Mỹ, tải lại | Mọi giờ vẫn là giờ Việt Nam, DD/MM/YYYY 24h |
| 12 | Sắp tới (7 ngày) | Bấm ô này trên Tổng quan | Mở danh sách 7 ngày tới, cùng con số |
| 13 | Đã hoàn thành / Đã huỷ | Mở 2 tab này | Số trên tab là tổng thật; mỗi lần hiện 50 mục, có "Xem thêm" |

Ghi PASS hoặc FAIL cho từng dòng. Dòng nào FAIL, gửi mình ảnh chụp màn hình kèm giờ xảy ra.

## 7. Sau khi nghiệm thu

- Đạt: chạy `supabase/acceptance/2a_9_drop_snapshot.sql` để xoá bản chụp. Giữ file dump ít nhất đến khi lên Production.
- Cần quay lại: chạy `supabase/rollback/20261218000003_reminders_down.sql`, rồi chạy lại `2a_2_verify_after.sql`. Mục "Sau rollback" phải PASS.
  - Dữ liệu Phase 1 giữ nguyên.
  - Phần chỉ có ở Phase 2A sẽ mất khi rollback: loại, ưu tiên, giờ nhắc, liên kết xe/khách hàng, thông báo.

## Lưu ý

- Nhắc việc cũ không có hạn sẽ lấy Deadline bằng ngày tạo. Nếu chưa xong, chúng sẽ hiện Quá hạn. Script ở bước 5 báo số lượng những nhắc việc này. Trong Phase 1 app chưa có chỗ tạo nhắc việc, nên con số này thường là 0.
- Thông báo chỉ xuất hiện khi app đang mở (theo thiết kế 2A).
