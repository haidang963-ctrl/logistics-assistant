# Brotex — Nghiệm thu: kết quả local và hướng dẫn chạy trên Supabase DEV

Phạm vi: chỉ Brotex (container nhiều lần điều xe, trạng thái, ngày neo, Excel nội bộ).
Chưa làm tiền cược, kiểm hoá. **Không** chạy trên Production, **không** dùng project HUESA SMART FARM.

## 1. Đã PASS trên local (18/12/2026)

- `supabase/tests/run_db_tests.sh`: tất cả bộ test database PASS, gồm:
  - Test Brotex: ngày neo theo giờ VN (cả khi phiên đặt UTC / New York / Tokyo), 5 trạng thái, đổi tài xế/xe nguyên khối, không xoá lịch sử, phân quyền staff / viewer / tổ chức khác / chưa đăng nhập.
  - 0005 chạy trên dữ liệu Phase 1 + 2A có sẵn: dữ liệu cũ và quyền cũ giữ nguyên; rollback trả lại đúng như trước; chạy lại được.
  - 8 người đổi tài xế cùng lúc trên một lần điều xe: đúng 1 thành công, 7 được báo tải lại, không trùng số.
  - Bộ script nghiệm thu DEV (mục 3) chạy thử trước/sau migration, sau rollback, chạy lại 2 lần: không FAIL, dữ liệu thử tự huỷ sạch; và **bắt được** 13 kiểu lỗi cố ý gài vào (sửa/xoá dòng cũ, sai phiên bản hàm, tắt trigger, view lộ dữ liệu, cấp quyền thừa cho anon/PUBLIC, policy lộ dữ liệu, thiếu ràng buộc).
- Giao diện (theo báo cáo commit `88ded0b`, chưa chạy lại ở phiên này): vitest 32/32, `e2e/brotex.mjs` 18/18.

## 2. Các file dùng trên DEV

| Thứ tự | File | Việc |
|---|---|---|
| 1 | `supabase/acceptance/brotex_1_snapshot_before.sql` | Chụp dữ liệu trước migration (không sửa gì) |
| 2 | `supabase/migrations/20261218000005_brotex.sql` | **Migration 0005 Brotex** |
| 3 | `supabase/acceptance/brotex_2_verify_after.sql` | Bảng PASS / FAIL / CẢNH BÁO |
| khi cần quay lại | `supabase/rollback/20261218000005_brotex_down.sql` | Rollback 0005 |
| sau khi đạt | `supabase/acceptance/brotex_9_drop_snapshot.sql` | Xoá bản chụp |

## 3. Hướng dẫn từng bước trên DEV

### 3.1 Xác nhận đúng project DEV (bắt buộc, trước mọi bước)

1. Mở Supabase Dashboard, chọn project **DEV của Logistics Assistant** (không phải HUESA SMART FARM, không phải Production).
2. Đọc **Project ref** trong địa chỉ trình duyệt: `supabase.com/dashboard/project/<ref>`.
3. Gửi Claude: **tên project + Project ref**. Ref không phải mật khẩu nên gửi được. **Không** gửi mật khẩu database, khoá anon/service_role.
4. Claude nhắc lại tên migration + Ref. Chỉ khi bạn trả lời đồng ý bằng lời mới làm tiếp 3.2.
5. Trước **mỗi** lần bấm Run trong SQL Editor: nhìn tên project ở góc trên bên trái.

### 3.2 Sao lưu (bắt buộc)

1. Dashboard → **Connect** → copy chuỗi **Session pooler**, thay `[YOUR-PASSWORD]` bằng mật khẩu database.
2. Trong PowerShell (đã cài PostgreSQL 17 Command Line Tools như lần 2A):

```powershell
pg_dump "postgresql://postgres.<ref>:<mật-khẩu>@<host-pooler>:5432/postgres" `
  --schema=public --format=custom --no-owner --file="la_dev_truoc_brotex.dump"
```

3. Kiểm tra file lớn hơn 0 KB rồi cất giữ. Không gửi file hay mật khẩu vào chat.
4. Kiểm tra `<ref>` trong chuỗi trên đúng Ref ở 3.1.

### 3.3 Chụp dữ liệu (brotex_1)

SQL Editor → New query → dán toàn bộ `brotex_1_snapshot_before.sql` → Run.
- Dòng đầu bảng kết quả là **tên tổ chức** trong database: đối chiếu đúng DEV.
- Script tự dừng (không làm gì) nếu: không phải database Logistics, chưa có Phase 2A, đã có một phần 0005, hoặc đã chụp rồi.
- Chụp màn hình bảng kết quả.

### 3.4 Chạy migration 0005

New query → dán **toàn bộ** `20261218000005_brotex.sql` → Run → kết quả đúng là `Success. No rows returned`.
- Cả file chạy trong một transaction: báo lỗi thì không có gì thay đổi. Gửi Claude nội dung lỗi, không chạy lại.
- Migration chỉ **thêm**: 1 bảng `unit_trips`, 4 cột tuỳ chọn (`customers.flow` mặc định `standard`; `booking_units.cont_stage / packed_at / delivered_at` để trống), 1 view, hàm, trigger, RLS. Không sửa dữ liệu cũ.

### 3.5 Kiểm tra PASS/FAIL (brotex_2)

New query → dán `brotex_2_verify_after.sql` → Run. Chạy **ngay sau migration, trước khi mở app**.
- Đúng: mọi dòng PASS (khoảng 40 dòng). Dòng FAIL / CẢNH BÁO được xếp lên đầu, cột cuối ghi cách xử lý.
- Phần D tự tạo user + tổ chức `[TEST] BRX …` rồi **tự huỷ hết** trong cùng lệnh.
- Chụp màn hình gửi Claude.

### 3.6 Thử app trên laptop và iPhone (dữ liệu ghi `[TEST]`)

Chạy app từ nhánh `brotex-wip`, `.env.development.local` trỏ `https://<ref>.supabase.co` đúng Ref DEV, thấy nhãn vàng **development**.

1. Tạo booking **Domestic**, khách `[TEST] BROTEX KCN PHƯỚC ĐÔNG`, 2 container (`TESTBRX0001`, `TESTBRX0002`).
2. Đánh dấu khách này là Brotex (chưa có nút trên giao diện). SQL Editor:
   ```sql
   update public.customers set flow = 'brotex_cotton'
   where name = '[TEST] BROTEX KCN PHƯỚC ĐÔNG' returning id, name, flow;
   ```
   Phải ra **đúng 1 dòng**. Nếu ra 0 hoặc nhiều dòng: dừng, báo Claude.
3. Tải lại chi tiết booking: mỗi container có thẻ Brotex (số cont · seal · loại, trạng thái "Chờ đóng hàng").
4. Container 1: Đã đóng hàng (nhập 17/12 10:00) → Đang neo chờ CO → thấy "Neo: N ngày (tạm tính)". Đã giao hàng 20/12 08:00 → "Neo: 2 ngày".
5. Thử nhập ngày giao trước ngày đóng → app phải báo lỗi, không lưu.
6. **+ Lần điều xe** (Giao hàng) → **Đổi tài xế/xe** → dòng cũ mờ "Đã thay", dòng mới "Đang thực hiện"; trang Điều xe hiện tài xế mới. **Huỷ** một lần (có lý do) → dòng vẫn còn, ghi lý do.
7. Hai thiết bị: mở cùng container trên laptop và iPhone. Đổi tài xế trên laptop, rồi đổi trên iPhone → iPhone phải báo "Đã có người thay đổi, vui lòng tải lại".
8. Danh sách booking: lọc "Brotex: trạng thái container", cột "Neo nhiều nhất", **Xuất Excel Brotex** → file `BROTEX_NOI-BO_…`, 2 sheet (container, lịch sử điều xe), giờ VN, không có giá mua/lợi nhuận.
9. Booking của khách thường: không có thẻ Brotex, mọi thứ như cũ.
10. Chạy lại `brotex_2_verify_after.sql`: vẫn không FAIL. Bảng bookings/booking_units sẽ ghi "thêm N dòng mới" (dữ liệu thử của bạn): bình thường.

### 3.7 Sau khi nghiệm thu

- Đạt: chạy `brotex_9_drop_snapshot.sql` để xoá bản chụp. Giữ file dump đến khi lên Production.
- Cần quay lại: chạy `20261218000005_brotex_down.sql`, rồi `brotex_2_verify_after.sql` → dòng **A0** phải PASS.
  - **Mất** khi rollback: toàn bộ lần điều xe, trạng thái container, ngày đóng/giao, cờ khách Brotex. Dữ liệu khác giữ nguyên.
- Lên Production: **chưa được duyệt**, làm riêng sau.

## 4. Chỗ code khác thiết kế đã duyệt

1. **Số migration 0005**, không phải 0006 như đề xuất (thiết kế đã ghi "dùng số kế tiếp đúng với repo").
2. **Excel**: repo chưa có `src/lib/excel.ts`, nên viết mới `src/lib/brotexExcel.ts` (thư viện exceljs, chỉ tải khi bấm xuất).
3. **"Một lần điều xe đang thực hiện mỗi mục đích"** dùng ràng buộc loại trừ kiểm tra lúc commit, thay cho chỉ mục duy nhất một phần. Lý do: `replace_trip` thêm dòng mới trước rồi mới đổi dòng cũ thành "Đã thay". Mức bảo vệ như nhau, đã test 8 người đổi cùng lúc.
4. **Lịch sử (audit) của unit_trips** có `booking_id` trống, để không phải sửa hàm `audit_changes` của 2A (giữ nguyên dấu kiểm tra của 2A). Lịch sử vẫn đủ: giá trị cũ, mới, người sửa, thời điểm, mã lần điều xe.
5. **Đánh dấu khách Brotex** chưa có giao diện, phải chạy SQL (mục 3.6 bước 2). Database hiện cho owner/admin/staff đổi cờ này qua API.
6. **Sửa tài xế ở form booking hoặc ô sửa nhanh trên trang Điều xe** vẫn sửa được thẳng trên container, nên có thể khác với lần điều xe đang thực hiện (lần đổi tài xế/xe kế tiếp sẽ ghi đè lại). Thiết kế muốn mọi lần đổi đi qua "Đổi tài xế/xe".
7. App PWA tải sẵn cả exceljs (khoảng 256 KB nén) dù ít khi dùng.
