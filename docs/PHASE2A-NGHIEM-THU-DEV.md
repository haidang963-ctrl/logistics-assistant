# Phase 2A — Nghiệm thu: kết quả local và hướng dẫn chạy trên Supabase DEV

Cập nhật 17/12/2026 (vòng rà soát nghiệp vụ thứ 2). Người chạy trên DEV: Dang.
Môi trường làm việc của Claude không truy cập được `*.supabase.co`. Vì vậy mọi bước trên DEV do bạn chạy trong Supabase Dashboard.

**Không làm gì trên Production.** Không chạy bất kỳ bước nào trên một project chưa được xác nhận đúng là DEV (xem mục 3.1).
Tài khoản Supabase của bạn có project HUESA SMART FARM. **Không chạy gì trong project đó.**

---

## 1. Tổng hợp trạng thái

| Nhóm | PASS trên local | PASS trên Supabase DEV |
|---|---|---|
| Migration 0003 + rollback + chạy lại, dữ liệu Phase 1 giữ nguyên | ✅ | ⏳ chưa chạy |
| Nhắc việc cũ không có Deadline giữ nguyên, không bị coi là quá hạn | ✅ | ⏳ |
| RLS, phân quyền, không xoá được nhắc việc, khách ẩn danh không truy cập được | ✅ | ⏳ (script mục 3.5 kiểm tra) |
| Chống trùng thông báo (12 lần kiểm tra cùng lúc, 2 máy mở lại cùng lúc) | ✅ | ⏳ |
| 9 loại nhắc việc, cấp booking và cấp từng xe | ✅ | ⏳ (mục 3.6) |
| Giờ vận chuyển / giờ xe đổi, đổi Deadline, hoãn nhiều lần, hoàn thành, huỷ | ✅ | ⏳ |
| iPhone ↔ laptop (đồng bộ, sửa trùng bị từ chối) | ✅ (giả lập 2 trình duyệt) | ⏳ (thiết bị thật) |
| Giờ Việt Nam khi máy để múi giờ khác | ✅ | ⏳ |
| Trên 300 việc đã hoàn thành / đã huỷ | ✅ (648 / 620 việc) | ⏳ |
| Test Phase 1 (smoke, polish, phase1-final, responsive) | ✅ | ⏳ |

Khi chạy xong trên DEV, bạn điền cột cuối. Mình sẽ cập nhật tài liệu này theo kết quả bạn gửi.

### 1.1 Đã PASS trên local

Môi trường local gồm PostgreSQL 16 + PostgREST và app thật chạy trên Chrome. Trình duyệt được đặt tiếng Anh và giờ Mỹ/Nhật để bắt lỗi múi giờ.

**Database** (`supabase/tests/run_db_tests.sh`)
- Test Phase 1.
- 12 phần test nhắc việc:
  - tạo mới;
  - chặn liên kết sang tổ chức khác;
  - RLS theo vai trò;
  - giao việc;
  - chống trùng;
  - hoãn (kể cả 3 lần liên tiếp);
  - hoàn thành / huỷ / mở lại;
  - thông báo riêng tư;
  - nhắc việc cũ không Deadline;
  - cấp booking / cấp xe / xe bị xoá khỏi booking;
  - khách ẩn danh.
- Chạy vòng migration → rollback → migration trên dữ liệu Phase 1 có sẵn: dữ liệu Phase 1 giống hệt từng byte.
- Script nghiệm thu DEV (mục 3) đã chạy thử 4 lượt: sau migration, sau rollback, sau khi chạy lại, và chạy lại lần nữa. Không có FAIL, phần RLS chạy hết, không để lại dữ liệu thử.
- Script cũng được thử với 10 kiểu cố tình làm hỏng database, và lần nào cũng báo FAIL đúng mục:
  - bản 0003 khác;
  - cấp quyền qua PUBLIC: bảng, hàm, quyền xoá;
  - thừa quyền trên thông báo;
  - tắt RLS;
  - chính sách lộ dữ liệu khi đọc, sửa, thêm;
  - mất ràng buộc chống trùng.

**Giao diện và nghiệp vụ** (`e2e/acceptance-2a.mjs`, 11 bước)
1. Tạo đủ 9 loại trên giao diện, kiểm tra từng trường trong database: loại, booking, xe, khách hàng, người phụ trách, nguồn Deadline, Deadline, thời điểm nhắc.
2. Người phụ trách:
   - nhân viên thấy việc được giao ở "Của tôi";
   - nhân viên nhận đúng 1 thông báo giao việc.
3. Deadline và Thời điểm nhắc độc lập:
   - sửa riêng Deadline thì giữ giờ nhắc tự chọn;
   - sửa riêng giờ nhắc thì giữ Deadline;
   - hoãn chỉ đổi giờ nhắc;
   - đổi giờ xe thì Deadline không tự đổi, có nút "Cập nhật theo giờ mới", và nút này giữ giờ đã hoãn.
4. Việc quá hạn:
   - 2 máy mở lại 3 lần + kiểm tra lặp → đúng 1 thông báo;
   - đã đọc thông báo hay đã hoãn thì việc vẫn ở mục Quá hạn, chấm đỏ vẫn còn.
5. Trên 300 việc đã xong / đã huỷ:
   - số trên tab là tổng thật;
   - mỗi trang 50 việc;
   - lọc trên toàn bộ dữ liệu.
6. Múi giờ: điện thoại để giờ Mỹ nhập 08:00 thì lưu đúng; laptop để giờ Nhật vẫn hiện 08:00 giờ Việt Nam.
7. Hai thiết bị:
   - lưu từ bản cũ bị từ chối, không ghi đè;
   - hoàn thành trên điện thoại thì laptop tự cập nhật.
8. "Sắp tới (7 ngày)" mở đúng danh sách, đúng con số.
9. Nhắc việc cũ không Deadline:
   - nằm ở mục riêng;
   - không quá hạn, không thông báo, không hoãn được;
   - đặt Deadline sau thì thành nhắc việc bình thường.
10. Đổi giờ vận chuyển:
    - nhắc "Đặt xe" không tự đổi, có nút cập nhật;
    - nhắc việc của Xe 1 không bị ảnh hưởng;
    - xoá Xe 2 khỏi booking thì nhắc việc của Xe 2 vẫn còn và ghi rõ "Xe 2 · số container (đã xoá khỏi booking)".
11. Hoãn 3 lần trên điện thoại:
    - Deadline giữ nguyên, có 3 dòng lịch sử;
    - hoàn thành hoặc huỷ việc quá hạn thì việc rời mục Quá hạn, không có thông báo mới.

**Các bộ khác**
- `e2e/reminders.mjs`: 11 bước.
- Phase 1: smoke 11, polish 5, phase1-final 8, responsive ở 5 khổ màn hình.
- Unit test: 30/30, typecheck và build đạt.

### 1.2 Đã PASS trên Supabase DEV

Chưa có mục nào. Chưa có project DEV, và Claude không truy cập được Supabase. Mục 3 hướng dẫn bạn chạy.

### 1.3 Chưa kiểm tra được (cần bạn làm trên DEV hoặc thiết bị thật)

- Chạy migration bằng SQL Editor của Supabase thật (Postgres bản Supabase, quyền và cấu hình mặc định của Supabase).
- Đăng nhập thật bằng Supabase Auth. Ở local dùng token giả lập.
- iPhone thật (Safari, bàn phím, vùng tai thỏ, mạng 4G) và laptop Windows thật. Ở local là Chrome giả lập kích thước.
- Độ trễ mạng thật giữa Việt Nam và máy chủ Singapore.
- Dữ liệu thật của bạn trên DEV (nếu có), với script so sánh trước/sau.

### 1.4 Việc còn tồn tại

- **Thông báo chỉ hiện khi app đang mở.** App kiểm tra khi mở, khi quay lại và mỗi 60 giây. Push khi app đóng thuộc giai đoạn sau.
- **Booking chưa có trường riêng** cho cut-off, hạn đóng hàng, hạn trả rỗng, hạn miễn phí neo. Các loại này phải nhập Deadline bằng tay, và lần sau đổi lịch cũng không có nút "Cập nhật theo giờ mới". Đề xuất cho giai đoạn sau: thêm các trường này vào booking (đã ghi trong thiết kế, mục 8).
- **Tiêu đề tự điền chứa "Xe 3/3".** Nếu sau đó xoá một xe khác, số thứ tự xe đổi theo (Xe 3 thành Xe 2) nhưng tiêu đề đã lưu thì không đổi. Liên kết xe vẫn đúng: dòng "Booking / xe" luôn hiện số xe và số container hiện tại.
- **"Nhắc trước X" đi theo Deadline khi sửa Deadline.** Có dòng "Sẽ nhắc lúc…" để xem trước. Muốn giữ cố định thì chọn "Tự chọn".
- Mỗi lần mở trang, danh sách việc chưa hoàn thành tải tối đa 5.000 việc. Với quy mô hiện tại là đủ.
- Số trên Tổng quan và chấm đỏ chỉ tính việc "của tôi".

## 2. Rà soát 9 loại nhắc việc

| Loại | Cấp nên dùng | Deadline lấy từ | Nhắc trước gợi ý | Kết quả |
|---|---|---|---|---|
| Đặt xe | Booking | Chip "Giờ vận chuyển" | 1 ngày | PASS. Đổi giờ vận chuyển thì có cảnh báo và nút cập nhật |
| Xác nhận nhà vận tải / tài xế | Từng xe | Chip "Giờ lấy hàng xe N" | 2 giờ | PASS. Gắn đúng xe; giao được cho nhân viên |
| Cut-off | Booking | Nhập tay (booking chưa có trường cut-off) | 1 ngày | PASS |
| Hạn đóng hàng | Từng xe | Chip "Giờ lấy hàng xe N" | 2 giờ | PASS. Đổi giờ xe thì có cảnh báo; giờ đã hoãn được giữ |
| Hạn giao hàng | Từng xe | Chip "Giờ giao hàng xe N" | 2 giờ | PASS |
| Hạn hạ container | Từng xe | Chip "Giờ giao hàng xe N" hoặc nhập tay | 1 ngày | PASS |
| Hạn trả container rỗng | Từng xe | Nhập tay | Tự chọn hoặc 1 ngày | PASS. Giờ nhắc tự chọn được giữ khi sửa Deadline |
| Hết miễn phí neo container | Booking hoặc từng xe | Nhập tay | 2 ngày | PASS. Hoãn 3 lần, Deadline giữ nguyên |
| Khác (phát sinh) | Khách hàng, booking hoặc độc lập | Nhập tay | Tuỳ việc | PASS. Gắn riêng khách hàng được |

**Chống nhầm xe trong cùng booking**
- Nút chuông ở từng dòng xe tạo nhắc việc cho đúng xe đó.
- Ô "Xe / container" ghi "Xe n/N · số container · biển số".
- Database chặn gắn nhắc việc vào xe của booking khác.
- Đổi giờ của xe này không làm nhắc việc của xe khác báo động.
- Xe bị xoá khỏi booking:
  - nhắc việc của xe đó được giữ và chuyển về cấp booking;
  - dòng thông tin ghi rõ "Xe 2 · số container (đã xoá khỏi booking)", có cảnh báo vàng;
  - nhắc việc không tự nhảy sang xe khác.

Nhãn "Xác nhận nhà vận tải" đổi thành **"Xác nhận nhà vận tải / tài xế"** cho đúng nghiệp vụ.

## 3. Hướng dẫn nghiệm thu trên DEV

Thứ tự: 3.1 xác nhận DEV → 3.2 sao lưu → 3.3 chụp dữ liệu → 3.4 migration → 3.5 kiểm tra PASS/FAIL → 3.6 thử app → 3.7 dọn dẹp.
Dùng các file trong thư mục `sql-dev-phase2a`, bản theo commit `ccf7f0a`. Đây là bản mới, đã thay bản gửi trước đó.

### 3.1 Xác nhận đúng project DEV

1. Nên tạo một **tổ chức riêng** "Logistics Assistant" trong Supabase, tách khỏi HUESA SMART FARM. Trong đó tạo project `logistics-assistant-dev` ở region Singapore, gói Free.
   - Gói Free cho tối đa 2 project đang hoạt động, tính chung mọi tổ chức. HUESA đã dùng 1.
2. Ghi lại **Project ref**: đoạn mã trong địa chỉ `supabase.com/dashboard/project/<ref>`.
3. Ở thư mục dự án, tạo **file mới** `.env.development.local` từ `.env.example`. Không sửa file `.env` đang có.
   - `VITE_SUPABASE_URL=https://<ref>.supabase.co`, đúng ref vừa ghi.
   - `VITE_SUPABASE_ANON_KEY`: khoá anon hoặc publishable. **Không** dùng service_role hoặc secret.
   - `VITE_APP_ENV=development`.
4. Chạy `npm run dev`. Cạnh logo phải có nhãn vàng **development**.
5. Trước **mỗi** lần bấm Run trong SQL Editor, nhìn tên project ở góc trên bên trái phải là `logistics-assistant-dev`.

Nếu project DEV mới tạo (chưa có dữ liệu):
- Chạy lần lượt `20261217000001_foundation.sql` và `20261217000002_booking_save.sql`.
- Tạo tài khoản theo README.
- Nhập vài booking `[TEST]` (có booking nhiều xe) để bước so sánh dữ liệu có ý nghĩa.

### 3.2 Sao lưu (bắt buộc)

Gói Free không có bản sao lưu tải về được trong Dashboard. Bạn tự xuất như sau:
1. Cài PostgreSQL 17 *Command Line Tools* cho Windows.
2. Dashboard → **Connect** → copy chuỗi **Session pooler**. Thay `[YOUR-PASSWORD]` bằng mật khẩu database.
3. Chạy trong PowerShell:

```powershell
pg_dump "postgresql://postgres.<ref>:<mật-khẩu>@<host-pooler>:5432/postgres" `
  --schema=public --format=custom --no-owner --file="la_dev_truoc_phase2a.dump"
```

4. Kiểm tra file lớn hơn 0 KB rồi cất giữ. Không gửi file này hay mật khẩu vào chat.

### 3.3 Chụp dữ liệu (2a_1)

SQL Editor → dán `2a_1_snapshot_before.sql` → Run.
- Script tạo schema riêng `la_backup_2a` chứa bản sao mọi bảng, kèm số dòng và md5 của từng bảng.
- Script không sửa gì trong `public`.
- Script tự dừng nếu đã chụp rồi, hoặc nếu migration 0003 đã chạy.
- Chụp màn hình bảng kết quả.

### 3.4 Chạy migration 0003

Dán **toàn bộ** `20261218000003_reminders.sql` → Run → kết quả đúng là `Success. No rows returned`.
- Cả file chạy trong một transaction: nếu báo lỗi thì không có gì thay đổi. Gửi mình nội dung lỗi.

### 3.4b Chạy migration 0004 (thu hồi quyền thừa, sau 0003)

Dán toàn bộ `20261218000004_revoke_truncate_anon_sequences.sql` → Run → kết quả đúng là `Success`.
- File chỉ thu hồi quyền **TRUNCATE** (anon, authenticated, PUBLIC) và quyền dùng **sequence** của anon.
- Không đổi quyền đọc, thêm, sửa, xoá của Phase 1 và 2A, không đổi dữ liệu.
- Rollback: `20261218000004_revoke_truncate_anon_sequences_down.sql`. File này trả lại đúng các quyền cũ. Nếu cần rollback cả 0003 thì chạy file này trước.

### 3.5 Kiểm tra PASS/FAIL (2a_2)

Dán `2a_2_verify_after.sql` → Run. Kết quả là một bảng gồm các cột: Hạng mục / Kết quả / Chi tiết / **Cách xử lý nếu không PASS**. Dòng FAIL được xếp lên đầu.

**An toàn khi chạy:**
- Chạy lại bao nhiêu lần cũng được. Script không sửa, không xoá dữ liệu.
- Phần D (RLS thực tế) tạm tạo 3 user thử có email `la-rls-…@example.invalid` và 2 tổ chức "[TEST] RLS …", rồi huỷ toàn bộ ngay trong cùng lần chạy. Không có gì được để lại.

| Phần | Kiểm tra |
|---|---|
| A. Phiên bản | Migration 0003 đã áp dụng đủ. Đúng **bản mới nhất (commit ccf7f0a)**: so dấu vân tay của 9 hàm, toàn bộ cột, ràng buộc, chính sách, trigger, chỉ mục. Sau rollback: kiểm tra không còn sót gì của 2A |
| B. Dữ liệu | Từng bảng Phase 1 không mất, không sai, không nhân đôi so với bản chụp; nhắc việc cũ chuyển đúng; nhắc việc không có hạn vẫn "Chưa thiết lập Deadline" |
| C. Quyền | Tính **quyền thực tế**, gồm quyền cấp thẳng, quyền kế thừa từ `PUBLIC` và từ vai trò cha. Cụ thể: RLS bật trên mọi bảng; anon không có quyền trên bảng nào; anon không gọi được hàm nghiệp vụ nào; hàm nội bộ không ai gọi được; hàm của app chỉ dành cho user đã đăng nhập; không ai có quyền xoá nhắc việc; thông báo chỉ sửa được `read_at`; bản chụp không lộ qua API |
| D. RLS thực tế | User chủ tổ chức A: thấy dữ liệu của mình (đối chứng); không đọc được dòng nào của tổ chức khác ở mọi bảng, kể cả dữ liệu thật trên DEV; 15 thao tác sửa/xoá dữ liệu B không chạm dòng nào; 7 thao tác thêm/gắn vào B đều bị từ chối; 5 lệnh gọi hàm nhắm vào B đều bị từ chối. Người chỉ xem của A đọc được nhưng không sửa được. Chưa đăng nhập thì không đọc/gọi được gì |
| E. Thông báo | Không có thông báo trùng; ràng buộc chống trùng còn hiệu lực |

**Kết quả đúng sau 0004: tất cả PASS, không FAIL, không CẢNH BÁO.** Nếu chạy file kiểm tra trước 0004, sẽ có 2 dòng **CẢNH BÁO** (C3, C10); đó là bình thường. Cả hai đều là mặc định của Supabase, không khai thác được từ trình duyệt, và không chặn việc nghiệm thu:
- C3: anon dùng được bộ đếm id của lịch sử.
- C10: user đã đăng nhập có quyền TRUNCATE trên các bảng.

Migration 0004 (mục 3.4b) đã chặn hẳn hai quyền này.

**Nếu có FAIL:**
1. Dừng lại, chưa đưa dữ liệu thật vào DEV.
2. Không sửa tay.
3. Làm theo cột "Cách xử lý" của dòng đó, rồi gửi mình ảnh chụp.

Dữ liệu gốc vẫn còn trong `la_backup_2a` và trong file dump.

### 3.6 Thử app trên laptop và iPhone (dữ liệu ghi `[TEST]`)

Laptop chạy `npm run dev -- --host`. iPhone dùng cùng Wi-Fi, mở `http://<IP-laptop>:5173` bằng Safari. Đăng nhập cùng một tài khoản trên hai máy.

| # | Việc cần làm | Kết quả đúng | PASS/FAIL |
|---|---|---|---|
| 1 | Mở booking cũ, Điều xe; tạo booking `[TEST]` có 3 xe; đổi trạng thái 1 xe | Phase 1 như trước; trạng thái booking không tự đổi theo xe | |
| 2 | Booking `[TEST]` → Thêm nhắc việc → **Đặt xe** → chip "Giờ vận chuyển" → 1 ngày | "Sẽ nhắc lúc" = giờ vận chuyển − 1 ngày | |
| 3 | Chuông ở dòng **Xe 1** → Xác nhận NVT → "Giờ lấy hàng xe 1" → giao cho nhân viên | Hiện "Xe 1/3 · container"; nhân viên nhận 1 thông báo | |
| 4 | Chuông ở **Xe 2** → Hạn đóng hàng; chuông ở **Xe 3** → Hạn giao hàng | Mỗi nhắc việc ghi đúng xe của mình | |
| 5 | Cut-off (cấp booking), Hạ cont, Trả rỗng (Tự chọn giờ nhắc), Miễn phí neo, Khác (chỉ gắn khách) | Đúng loại, đúng liên kết, đúng mục | |
| 6 | Sửa giờ vận chuyển của booking | "Đặt xe" báo giờ đã đổi, Deadline chưa đổi; bấm "Cập nhật theo giờ mới" thì đổi | |
| 7 | Sửa giờ lấy hàng **Xe 2** | Chỉ nhắc việc của Xe 2 báo; Xe 1 và Xe 3 không bị ảnh hưởng | |
| 8 | Hoãn một nhắc việc 3 lần (1 giờ → 3 giờ → 8:00 sáng mai) | Deadline giữ nguyên; lịch sử có 3 lần hoãn | |
| 9 | Sửa riêng Deadline, rồi sửa riêng Thời điểm nhắc (Tự chọn) | Sửa cái nào chỉ cái đó đổi | |
| 10 | Tạo việc có Deadline đã qua 5 phút; đóng app 2 phút rồi mở lại trên cả 2 máy | Đúng 1 thông báo "Quá hạn"; chấm đỏ ở "Thêm" | |
| 11 | Hoàn thành việc quá hạn trên iPhone; quay lại laptop | Việc rời mục Quá hạn trên cả 2 máy; không có thông báo mới | |
| 12 | Huỷ một việc (ghi lý do), rồi Mở lại | Nằm ở "Đã huỷ" kèm lý do; mở lại thì về chỗ cũ | |
| 13 | Mở cùng một nhắc việc trên 2 máy; lưu ở máy A rồi lưu ở máy B | Máy B bị từ chối, dữ liệu của A giữ nguyên | |
| 14 | Sửa booking, bớt Xe 3 | Nhắc việc của Xe 3 còn, ghi "Xe 3 · … (đã xoá khỏi booking)" | |
| 15 | Đổi múi giờ laptop sang Tokyo, tải lại | Mọi giờ vẫn là giờ Việt Nam, DD/MM/YYYY 24h | |
| 16 | Tổng quan → "Sắp tới (7 ngày)"; tab Đã hoàn thành / Đã huỷ | Đúng danh sách; "Xem thêm" mỗi lần 50 việc | |
| 17 | Nếu DEV có nhắc việc cũ không có hạn: mở mục "Chưa thiết lập Deadline" | Không nằm trong Quá hạn; bấm Sửa đặt Deadline được | |

Dòng nào FAIL, gửi mình ảnh chụp kèm giờ xảy ra.

### 3.7 Sau khi nghiệm thu

- Đạt: chạy `2a_9_drop_snapshot.sql` để xoá bản chụp. Giữ file dump đến khi lên Production.
- Cần quay lại: chạy `20261218000003_reminders_down.sql`, rồi chạy lại `2a_2_verify_after.sql`. Dòng "Sau rollback" phải PASS.
  - Dữ liệu Phase 1 giữ nguyên.
  - Phần chỉ có ở 2A sẽ mất khi rollback: loại, ưu tiên, giờ nhắc, liên kết xe/khách hàng, thông báo.
