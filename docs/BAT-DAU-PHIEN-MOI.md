# BẮT ĐẦU PHIÊN MỚI (Claude Duet hoặc phiên khác) – đọc file này TRƯỚC, đọc file khác chỉ khi cần

## Bàn giao 29/12 (1): kích thước + CBM, dấu sao shipment + kiểu số mới (migration 0025, 0026, 0027)

- **0025** `20261229000025_vehicle_dimensions.sql`: Dài / Rộng / Cao lòng thùng (mét) ở `vehicle_types` (số chuẩn, nhập ở Data → Loại xe; cont 20 / 40 / 40HC điền sẵn nếu trống) và `supplier_rates` (chỉ ghi khi xe của nhà vận tải khác chuẩn, trống = theo loại xe). Tính và hiện ở `src/lib/cbm.ts`, ô nhập `DimsInput.tsx`. Bảng giá: dòng phụ dưới Loại xe; Excel giá NVT thêm 4 cột. Phiếu báo giá gửi khách không có CBM.
- **0026** `20261229000026_star_shipment.sql`: `bookings.starred`, sao nằm trên mã shipment ở laptop, cạnh mã ở điện thoại (`Star.tsx`), chung cả tổ chức, chỉ người được sửa mới bấm được. Trigger `bookings_touch` bỏ qua khi chỉ bấm sao, nên không báo xung đột cho người đang sửa.
- **0027** `20261229000027_money_decimals.sql`: giá bán, giá mua, phiếu báo giá, phí cảng, phí kiểm dịch giữ 2 số lẻ. Kiểu số toàn app (Dang 29/12): phẩy ngăn hàng nghìn, chấm cho số lẻ: 6,000,000 · 735,012.12 · 6.2 x 2.1 x 2.2 m. Hàm ở `rates.ts` (`fmtMoney`, `fmtNum`, `moneyDigits`, `decimalText`, `moneyFmt`); gõ kiểu cũ 4.500.000 vẫn hiểu đúng. Trong file Excel dấu hiện theo cài đặt Windows của máy mở file.
- `e2e/phase3c.mjs` đã cũ từ trước (dò phần gợi ý giá không còn trong form shipment), chưa sửa.
- Database chưa chạy 0025 / 0026 thì app vẫn chạy, chỉ ẩn ô kích thước và sao. Dang chạy DEV trước, Production sau khi duyệt. PR #36 đã gộp.

## Bàn giao 28/12 (8): xem giá và tải Excel khi mất mạng (không migration)

- Dang 28/12 ĐỔI LUẬT: lưu cả giá mua, báo giá, lãi trên máy (thay quy định 21/12). Lịch sử thay đổi và danh sách quyền vẫn không lưu. Đăng xuất là xoá hết.
- Quyền xem giá mua nhớ ở `la-offline-buy`; bị thu quyền thì lần có mạng sau xoá giá mua trên máy (`rememberBuy` trong rates.ts). Khoá tải sẵn mới `la-offline-at-4`.
- Các nút Excel chạy khi mất mạng (Shipment: trong 200 shipment mới nhất, có ghi ở dòng báo). Riêng file sao lưu toàn bộ thì chặn, vì bản trên máy không đủ mọi bảng.
- `e2e/offline.mjs` bấm từng nút Excel và so từng ô với lúc có mạng. PR #35 đã gộp.

## Bàn giao 28/12 (7): các trang khác cũng xem được khi mất mạng (không migration)

- `src/lib/offlineData.ts`: bản sao trên máy khớp đúng từng câu hỏi, nên lúc có mạng tải sẵn MỘT câu rộng cho mỗi trang (`warmOffline`), mất mạng thì đọc câu đó rồi lọc trên máy. Phí cảng, kiểm dịch: 13 tháng; Calendar, nhắc việc: 2 tháng trước → 2 tháng sau; Reports: 6 tháng trước → 2 tháng sau; ngoài khoảng thì báo rõ. Shipment: tìm / lọc trong 200 dòng mới nhất.
- Sửa câu hỏi của trang nào (cột, thứ tự, limit) thì hàm tải sẵn dùng chung nên tự khớp; thêm trang mới thì thêm vào `warmOffline` và danh sách trong `e2e/offline.mjs`. Khoá mới `la-offline-at-3`.
- `quickFetch` (supabase.ts): mất mạng mà máy không có bản sao thì báo lỗi ngay, không quay ~7 giây. PR #34 đã gộp.

## Bàn giao 28/12 (6): xem khi mất mạng chạy thật (không migration)

- Lỗi từ 21/12: `urlPattern` trong vite.config.ts chỉ khớp ở giữa địa chỉ nên workbox bỏ qua Supabase (khác tên miền), không giữ gì. Bài thử cũ dùng `/sb` cùng địa chỉ nên không thấy. Mẫu phải khớp từ `^https://`.
- Tải sẵn thêm: quyền tổ chức (`loadOrg`), loại xe, phí cảng từng shipment; chờ service worker nắm trang; khoá mới `la-offline-at-2`. Phiên quá giờ lúc mất mạng: xem `storage` trong supabase.ts.
- `e2e/offline.mjs`: thử trên bản build, máy chủ dữ liệu khác địa chỉ. Sửa gì ở phần này thì chạy lại. PR #33 đã gộp.

## Bàn giao 28/12 (5): tách Data và Backup (không migration)

- `/data` chỉ còn danh mục; `/backup` là trang riêng (chủ / quản trị viên), nằm dưới Data, trên Admin, màu sáng hơn (`.nav-backup`). Mở menu trái thì hiện lần sao lưu gần nhất (`useLastBackup` trong Layout.tsx), quá 7 ngày hoặc chưa có thì chữ vàng. Điện thoại: ô riêng ở Home và dòng riêng ở More. `/data#sao-luu` tự chuyển sang `/backup`. PR #32 đã gộp.

## Bàn giao 28/12 (4): ghi chú + nhà vận tải trên dòng thu gọn (không migration)

- Dòng shipment thu gọn (`BookingBoard.tsx`) và thẻ điện thoại (`BookingList.tsx`): nhà vận tải, rồi khung Ghi chú `.gc` (index.css) luôn nằm dưới ngày giao (Dang chọn làm chuẩn). Mở chi tiết giữ như cũ. PR #31 đã gộp.

## Bàn giao 28/12 (3): Ai trả / Loại phí chỉ một ô (không migration)

- `PickOrType` (PortFeeList.tsx): một ô vừa chọn vừa gõ tay, dòng cuối "Gõ tên khác…", lưu ngay khi chọn hoặc rời ô. Chữ → cột bằng `payerPatch` / `kindPatch` (portFees.ts), ghi hai cột một lần. PR #30 đã gộp, app chính đã có.

## Bàn giao 28/12 (2): gom chung một đợt (nhánh claude/laughing-pascal-nv8fsg, có migration 0024, thay PR #29)

- **Xoá xe**: Huỷ xe trước, rồi "Xoá xe" ở thẻ xe đã huỷ, chỉ chủ / quản trị, shipment phải còn ít nhất 1 xe. `deleteCancelledUnit` (src/lib/boardSave.ts) dùng luồng lưu có sẵn, không migration: đánh lại số xe, nhắc việc tay giữ lại; không xoá xe còn phí cảng / cược hay có lịch sử điều xe. Đã gộp bản cùng tên của PR #29. Test: phase16_test.sql.
- **Sắp xếp**: Quotations xếp ngay trong các ô lọc (`OptSelect`, thêm ô Đơn giá), tiêu đề cột chỉ là chữ. Bảng Shipments laptop: `SortHead.tsx`: nút Khách · Tuyến (xếp theo khách + chọn tuyến để lọc, `?tuyen=từ|đến`, lọc ở database nên Excel cũng theo) và Ngày đóng hàng (`listSort.ts`, giữ ở `?xep=`); không xếp theo mã.
- **Quotations**: lọc nhà vận tải / tuyến / loại xe, xuất Excel cả hai phần (`quoteExcel.ts`), bỏ Tra giá và thẻ trùng.
- **Ô gợi ý**: `usedNames.ts` lấy cả tên đã dùng, `combo.ts` + `ComboLayer.tsx` thay `list=` / datalist của trình duyệt.

## Bàn giao 28/12: nút Nhân bản shipment (nhánh nhan-ban-shipment, không migration)

- Nút "Nhân bản" cạnh "Sửa shipment" (laptop) / "Sửa" (điện thoại), chỉ người có quyền sửa. Bấm thì mở /bookings/new điền sẵn (truyền qua state của router, tải lại trang thì form trống); chưa lưu gì tới khi bấm Lưu shipment, mã mới tự cấp.
- `copyDraft` (src/lib/copyBooking.ts + test): chép khách, khu vực đóng hàng, tuyến, loại hình, nhà vận tải, ghi chú, loại xe từng xe chưa huỷ. Để trống (Dang chọn 28/12): giá mua / bán, ngày đóng / giao dự kiến; cũng không chép cont, seal, tài xế, giờ thực tế, hạn lệnh / cắt máng / trả rỗng, phí cảng & cược, nhắc việc, lịch sử, ghi chú nội bộ, ghi chú từng xe. Ngày booking = hôm nay.

## Bàn giao 25/12 (2): nút Xoá shipment (nhánh xoa-shipment-huy, không migration, Dang duyệt "chặn ở app")

- Chỉ hiện ở thẻ Khác khi shipment đã Hủy chuyến, chỉ chủ / quản trị (`org.isAdmin`; database vẫn cho người có quyền sửa xoá theo RLS cũ). Hộp xác nhận phải gõ đúng mã shipment.
- `deleteCancelledBooking` (src/lib/bookings.ts): đọc lại trạng thái → có lịch sử điều xe thì báo không xoá (lịch sử điều xe không bao giờ xoá) → nhắc việc mở chuyển Đã huỷ ("Shipment … đã xoá") rồi bỏ liên kết booking/xe (database không cho xoá nhắc việc; để liên kết lại thì trigger reminders_before_write báo lỗi khi xe/booking mất) → xoá booking (xe, phí cảng, giá mua tự xoá kèm). Test: supabase/tests/phase14_test.sql (trong run_db_tests.sh).

## Bàn giao 25/12: shipment mới hiện ngay (nhánh booking-hien-ngay, không có migration)

- Nguyên nhân: laptop tạo shipment xong chỉ chuyển sang /bookings/:id mà không tải lại bảng (BookingBoard giữ nguyên khi đổi route), nên đóng hồ sơ là dòng mới mất tới khi tải lại trang. Không phải do service worker (dữ liệu dùng NetworkFirst).
- Sửa: tạo xong tải lại bảng. Thêm `useAutoRefresh` (src/lib/hooks.ts): tự lấy dữ liệu mới khi quay lại tab / app, khi có mạng lại, và mỗi 60 giây lúc đang mở (ẩn tab hoặc mất mạng thì bỏ qua). Dùng ở BookingBoard, BookingList, Dashboard (điện thoại), Calendar. Nút "Tải lại" trên bảng laptop và nút biểu tượng ở danh sách điện thoại.

## Bàn giao 23/12 (đợt 2): Booking → Shipment, menu mới, Calendar, Reports, mã HD2612-001

- Mẫu đã duyệt: `docs/mock/shipment/`. Tên bảng, đường dẫn, tên biến trong code vẫn là `booking`; chỉ chữ hiển thị đổi thành Shipment. Menu và tên trang tiếng Anh, ô nhập / tiến độ / nhắc việc tiếng Việt. File sao lưu Excel giữ tên trang và cột cũ ("Booking", "Mã booking") để đọc được file cũ.
- Laptop: thanh trên và menu trái cùng `#152c4a` (`--bar`), cùng 56px, mẫu vẽ 78px nhưng Dang thấy dày (`--top-h`, `--sidebar-w`). Menu chỉ biểu tượng, rê chuột / phím Tab thì mở 232px đè lên trang (state `open` trong `Layout.tsx`). Bỏ Điều xe và Nhắc việc khỏi menu: `/dispatch` và `/reminders` vẫn mở được.
- Chuông trên laptop nằm trong Calendar (nút Thông báo cạnh Lọc, Dang 23/12); số trên biểu tượng Calendar = số lớn hơn giữa việc quá hạn và thông báo chưa đọc. Điện thoại vẫn có chuông ở thanh trên.
- PR #20, #21 đã gộp 23/12.
- Thanh dưới điện thoại theo thứ tự menu laptop (Dang 23/12): Home · Shipments · Calendar · Quarantine · Port fees · More; More = Quotations, Reports, Data, Admin; ô ở Home cùng thứ tự.
- App cài trên máy: `display_override: window-controls-overlay` trong `vite.config.ts`, phần né nút Windows ở `@media (display-mode: window-controls-overlay)`.
- `Calendar.tsx`: thẻ "Việc cần làm" (tick xong ngay, Hoàn tác); danh sách đầy đủ kể cả việc đã xong ở `/reminders`. Thông báo mở `/calendar?r=…`; link cũ `/reminders?r=…` vẫn chạy.
- `Reports.tsx` + `components/Charts.tsx` (SVG, không thêm thư viện). Khoảng tới 62 ngày vẽ theo tuần, dài hơn theo tháng. Xuất Excel gồm mọi bảng. Doanh thu / lãi chỉ hiện với người được xem giá mua.
- **Migration 0024** (`20261225000024_fee_payer_name.sql`, Dang 25/12): "Ai trả" thêm Người khác (gõ tên ở `payer_name`), "Phí khác" gõ được tên (`fee_name`); gợi ý lại tên đã gõ. Người khác trả = chỉ ghi để biết, không tính Mình đã chi / Khách còn nợ. **Chạy SQL trên Production TRƯỚC khi gộp code**; kiểm bằng `acceptance/0024_check.sql`. **Đã chạy trên Production 28/12** (Dang sao lưu trước, 0024_check PASS hết).
- **Migration 0023** (`20261223000023_old_codes_to_hd.sql`, Dang 23/12 "đổi toàn bộ mã BK thành HD hết"): BK-2612-0008 → HD2612-008 ở mã shipment, nhắc việc, thông báo. Chạy sau 0022; kiểm cả hai bằng `acceptance/0023_check.sql`. Tìm bằng mã BK cũ vẫn ra. Khôi phục từ file sao lưu cũ sẽ đưa mã BK trở lại: chạy lại 0023.
- **Migration 0022** (`20261223000022_shipment_code.sql`): mã mới HD2612-001, đếm tiếp số trong tháng; mã BK cũ giữ nguyên. Chỉ thay hàm `assign_booking_code`. Kiểm sau khi chạy: `supabase/acceptance/0022_check.sql`. **Production DB đã ở 0024 từ 28/12; ở 0023** (23/12: Dang sao lưu la_prod_truoc_0022.dump, chạy 0022 + 0023, 0023_check PASS hết).

## BÀN GIAO 23/12/2026 – ĐIỆN THOẠI THEO LAPTOP + LỊCH CHỌN NGÀY (đọc mục này trước)

- Dang duyệt toàn bộ docs/mock/mobile-moi/README.md. Code ở nhánh claude/laughing-pascal-nv8fsg, một PR vào main, **không có migration**.
- Điện thoại: chi tiết / New / Sửa booking = src/pages/MobileBooking.tsx, dùng chung OpenBooking (prop `phone`), UnitCard, tabs với laptop; bày biện ở src/components/board/phone.css. Mỗi xe một trang qua `?xe=2` (nhận cả id xe).
- Thứ tự New Booking điện thoại (Dang chốt): Tên khách → Từ / Đến → Khu vực đóng hàng → Loại hình → Nhà vận tải → Ghi chú → Xe.
- Ô ngày giờ: src/components/board/DT.tsx. Laptop bấm vào ô là lịch hiện, vẫn gõ tay; điện thoại mở bảng ngày + giờ. Ô hạn tự điền 17:00.
- Đã xoá: BookingDetail, BookingForm, QuickBooking, BookingPortFees, BrotexContainer, UnitSheet, NoteLine, PriceHint; bỏ `?full=1`. BookingList, Dashboard giờ chỉ dùng cho điện thoại.
- Test: `node e2e/mobile-board.mjs`. PR #18 đã gộp nội dung vào đây, đóng được.

## BÀN GIAO 23/12/2026 00:45 – LAPTOP MỚI ĐÃ LÊN PRODUCTION 

**Production DB ở 0021** (0021_check PASS đủ, Dang báo 23/12). PR #19 đã gộp, web đã cập nhật. Bản sao lưu trước 0021: C:\Users\LENOVO\la_prod_truoc_0021.dump.
Bản xem trước của mỗi nhánh cũng dùng database Production thật: thử thì ghi "[TEST]".
**Còn mở:** PR #18 (chữ nhỏ ô Tổng quan iPhone), chờ Dang kiểm.


- Dang đã duyệt toàn bộ mẫu docs/mock/laptop-moi. Chỉ laptop (từ 761px); điện thoại giữ nguyên.
- Laptop: Tổng quan = bảng booking (src/pages/BookingBoard.tsx), bấm dòng thì hồ sơ sổ ra tại chỗ (src/components/board/, CSS board.css, luật ở src/lib/board.ts + boardSave.ts). New Booking / Sửa booking cùng khuôn. Bỏ src/pages/Bookings.tsx.
- **Migration 0021** (hạn lệnh / trả rỗng / cắt máng, Xin CO, Kiểm dịch theo từng xe; loại hình Khác; 3 loại phí mới). Mốc chung của booking = sớm nhất của các xe; xe trễ hơn có nhắc việc riêng. Production vẫn ở 0020.
- Đã làm theo thứ tự: pg_dump → chạy 20261222000021_laptop_booking_board.sql → acceptance/0021_check.sql PASS hết → mới gộp PR. App vẫn mở được khi chưa có 0021 (ô mới bị khoá, có dòng báo).
- Brotex trong database luôn là loại hình Nội địa; chọn loại khác thì app cảnh báo.
- Góp ý 23/12 đã làm: bấm tên khách / Thu lại để đóng mở; thanh tìm + tiêu đề cột đứng yên khi cuộn; logo công ty ở đầu thanh trái, chuông dưới Tổng quan.
- Test màn hình mới: `node e2e/laptop-board.mjs`. Các e2e cũ (trừ responsive) đã hỏng từ trước trên main vì giao diện đổi, chưa sửa.

## BÀN GIAO 22/12/2026 20:00

**Production DB lúc đó ở 0020.** Đã gộp PR #13–#17 (Kiểm Dịch YT, Phí cảng & cược, booking chia đôi, đồng bộ ngày/tài xế/trạng thái, giờ thực tế thay giờ kế hoạch khi có). ra_soat_dong_bo.sql PASS trên Production.

**Đang mở:** PR #18 nhánh `iphone-dong-bo` (chữ nhỏ ô Tổng quan), chưa gộp, chờ Dang kiểm trên iPhone.

**Còn treo:** reset mật khẩu DB Production + DEV; sao lưu pg_dump tự động hằng tuần; Phase 3 mục 9–12 chưa thử; thử Quên mật khẩu.

**Việc tiếp theo:** Dang góp ý chỉnh giao diện từng điểm. Claude gom lại, đánh số, KHÔNG sửa cho tới khi Dang nói "xong", rồi làm một lần trên nhánh mới, gửi PR + link xem trước. Khi Dang nói "rà soát toàn bộ" thì tự kiểm hết mọi chỗ liên quan (laptop, điện thoại, Excel, báo cáo). Trả lời tiếng Việt, ngắn. Không đọc lại cả repo.

## BÀN GIAO 22/12/2026 (chiều) – NHÁNH tong-quan-nut: TỔNG QUAN NÚT MỚI + PHÍ CẢNG & CƯỢC (đọc mục này trước)

Kiểm Dịch Y Tế đã lên Production (PR #13 gộp 22/12 09:13, DB Production ở 0017). Nhánh `tong-quan-nut` (Dang duyệt "Làm luôn" 22/12 09:56), đã push, có PR vào main, CHƯA gộp:
- **A. Tổng quan + nút bóng nước** (mock docs/mock/tong-quan-nut-moi.html, bản Dang duyệt ở /mnt/project-files/mock-mobile/): .btn-primary toàn app kiểu bóng nước; ô Tổng quan laptop 6 ô (2 hàng × 3) nền màu bóng; icon ứng dụng điện thoại bóng. Thêm ô **Kiểm Dịch YT** (số = lô chưa tick Xong trong tháng này, mọi khách) và **Phí cảng & cược** (số = khoản Mình chi chưa thu lại khách, dòng dưới "Khách còn nợ"). 3 nút xuất Excel ở Tổng quan giữ kiểu phẳng cũ. Không đổi nghiệp vụ. CSS cuối index.css (khối "Nút bóng nước").
- **B. Phí cảng & cược** (mock /mnt/project-files/mock-mobile/phi-cang-cuoc.html): migration **0018** supabase/migrations/20261222000018_port_fees.sql (bảng port_fees: booking, cont trống = CFS, ngày chi, loại phí import_delivery/repair_deposit/repair_fee/other, nơi thu, ai trả us/customer, số tiền, số HĐ, đã thu khách, cược holding/refunded + ngày hoàn, ghi chú; trigger kiểm booking cùng tổ chức + cont thuộc booking, khách tự trả thì không "đã thu", chỉ cược có trạng thái; RLS như quarantine_lots, audit, version), rollback, supabase/tests/phase8_test.sql (trong run_db_tests.sh), acceptance/0018_check.sql, prod_check_all mục 6d, production/all_migrations_0001_0018.sql (đổi tên từ 0017).
- **C. Đồng bộ dữ liệu (Dang 22/12 ~08:00, chọn cách 2, PR #16):** migration **0019** supabase/migrations/20261222000019_sync_booking_dates.sql: (1) ngày đóng chung booking (transport_at) = ngày đóng sớm nhất của xe chưa huỷ, tự cập nhật khi thêm/sửa/huỷ/xoá xe; (2) cont Brotex: ngày xe ↔ ngày lần điều xe đang thực hiện mới nhất (lần đã thay giữ nguyên); (3) nhắc việc chưa xong có nguồn booking_transport/unit_pickup/unit_delivery dời hạn + giờ nhắc theo; (4) đổi tên khách/NVT/địa điểm/loại xe trong Danh mục → tên chép trong booking/xe đổi theo (lần điều xe giữ tên cũ như lịch sử). Sửa một lần dữ liệu đang lệch (a–e trong file). Xem trước CHỈ ĐỌC: acceptance/0019_0020_xem_truoc.sql; kiểm tra: acceptance/0019_check.sql; rollback gỡ trigger (dữ liệu đã sửa giữ nguyên → khôi phục pg_dump nếu cần); test supabase/tests/phase9_test.sql; prod_check_all 6e; production/all_migrations_0001_0024.sql. App (chạy được cả trước và sau 0019): đầu trang + danh sách lấy ngày đóng/giao sớm nhất từ xe (bookingPackAt/bookingDeliverAt trong src/lib/bookings.ts); UnitQuickEdit khoá tài xế/SĐT/biển số khi cont có lần điều xe đang thực hiện. **Migration 0020** (Dang 08:21 "Làm luôn 0020") 20261222000020_booking_status_follow_units.sql: trạng thái booking tự cập nhật theo xe NGAY trong database (trigger booking_units_sync_status, hàm auto_booking_status giống autoBookingStatus ở src/lib/status.ts), sửa một lần booking đang lệch; test phase10_test.sql; acceptance/0020_check.sql; prod_check_all 6f. Xem trước chung 0019 + 0020: acceptance/0019_0020_xem_truoc.sql (mục f). Thứ tự Production: xem trước → pg_dump la_prod_truoc_0019.dump → 0019 → 0020 → 0019_check + 0020_check PASS → gộp PR #16. Còn lại (chỉ báo, không làm): tài xế trong Danh mục đổi SĐT không cập nhật các xe cũ (giữ như lịch sử); Kiểm Dịch YT lưu tên khách dạng chữ, không liên kết Danh mục.
  - Giao diện: tab "Phí cảng" trong chi tiết booking nhập khẩu (src/components/BookingPortFees.tsx); trang /phi-cang (src/pages/PortFees.tsx, lọc tháng / khách / nơi thu, 4 ô, Excel); danh sách dùng chung src/components/PortFeeList.tsx (laptop bảng gõ thẳng, điện thoại thẻ + bấm để sửa); src/lib/portFees.ts (+ test). Danh sách Booking: dòng hồng "Phí cảng …" dưới booking nhập khẩu có phí. Sao lưu: sheet "Phí cảng & cược". Mất mạng: port_fees.
  - Tự chọn (sửa được): "Khách còn nợ" = khoản Mình chi chưa tick Đã thu khách, KHÔNG tính cược (cược theo dõi ở "Cược đang giữ" = cược Mình chi chưa hoàn); chọn Đã hoàn thì ngày hoàn mặc định hôm nay; khoản mới lấy ngày hôm nay, booking 1 cont thì chọn sẵn cont đó; thêm khoản chỉ ở tab booking (trang tổng hợp sửa được, không thêm).
  - Đã chạy: tsc, npm test (89 đạt), lint, build, run_db_tests.sh (đạt). Chưa thử trình duyệt (không có Chromium).
- **Thứ tự lên Production:** pg_dump sao lưu → dán 0018 vào SQL Editor → chạy acceptance/0018_check.sql (mọi dòng PASS) → mới gộp PR → Ctrl+Shift+R.

## BÀN GIAO 22/12/2026 – TRANG KIỂM DỊCH (đã xong, lên Production)

**Đã merge vào main (đã chạy thật):** PR #10 (Tên khách - Khu), #11 (bảng xe mục 7, Ghi chú booking, trạng thái booking tự đồng bộ), #12 (Nhập khẩu: Ngày pickup, tiến độ Chờ lấy hàng → (Chờ kiểm hoá nếu tick) → Đang giao → Đã giao; nhắc sao lưu > 7 ngày; xem khi mất mạng – service worker cache 'la-data', danh sách bảng ở src/lib/offline.ts OFFLINE_TABLES phải khớp regex trong vite.config.ts, có test). **Production DB đã ở 0017** (22/12 09:10 VN: Dang sao lưu la_prod_truoc_0017.dump 268 KB, chạy 0017 bản có cột done, 0017_check mọi dòng PASS).

**Nhánh `kiem-dich` (đã push, CHƯA có PR):** trang theo dõi nộp hồ sơ kiểm dịch cho khách Beauty, Dang đã duyệt thiết kế: docs/mock/kiem-dich.html (laptop: dòng SUM đậm nền xanh trên đầu bảng; điện thoại: ô lớn Tổng số lô + Tổng tiền, 3 ô phí nhỏ, bảng vuốt ngang, cột ngày đứng yên).
- ĐÃ XONG: migration supabase/migrations/20261222000017_quarantine_lots.sql (bảng quarantine_lots: customer_name, filed_on date, lot_code, lot_count, fee_kd, fee_ops, fee_advance, total = tổng 3 phí do DB tự tính, notes; RLS đọc = thành viên, thêm/sửa/xoá = can_edit; audit; version), rollback, supabase/tests/phase7_test.sql (đã thêm vào run_db_tests.sh, toàn bộ suite PASS), acceptance/0017_check.sql, prod_check_all mục 6c, production/all_migrations_0001_0017.sql (tạo lại tự động, đã kiểm). Kiểu QuarantineLotRow + bảng trong src/lib/database.types.ts.
- **GIAO DIỆN XONG 22/12 (đêm 21→22/12, Dang "làm sẵn hết")**, đã push nhánh kiem-dich, CHƯA mở PR, CHƯA chạy trên trình duyệt thật:
  1. src/lib/quarantine.ts: load theo org + khách + tháng (filed_on), thêm / sửa có kiểm version / xoá, tính tổng phía app, bảng chưa có → hiện "Cần chạy migration 0017", xuất Excel tháng (dòng SUM đậm trên đầu, file "Kiểm dịch <khách> MM.YYYY.xlsx"). Test: src/lib/quarantine.test.ts.
  2. src/pages/Quarantine.tsx, route /kiem-dich, mục "Kiểm dịch" ở thanh bên (sau Nhắc việc) và trong "Thêm" trên điện thoại. CSS cuối index.css (khối "Kiểm dịch", class kd-*).
  3. Sao lưu: sheet "Kiểm dịch" (restore: false, optional: bảng chưa có thì sheet trống, không hỏng sao lưu), nhãn cột, filed_on là ngày.
  4. Mất mạng: quarantine_lots trong OFFLINE_TABLES + regex vite.config.ts (test offline khớp).
  5. Đã chạy: tsc, npm test (85 đạt), lint (chỉ cảnh báo kiểu cũ), build, run_db_tests.sh (đạt). KHÔNG chụp được hình (máy ảo không tải được Chromium).
  - Tự chọn (Dang chưa nói, sửa được): dòng mới lấy ngày hôm nay nếu đang xem tháng này, nếu xem tháng cũ thì lấy ngày 1 của tháng đó (để dòng mới không biến mất); sửa ngày nộp sang tháng khác thì dòng rời bảng; ô chọn khách chỉ hiện khi có > 1 khách; danh sách tháng = 13 tháng gần nhất; nhiều ô sửa liền nhau trong một dòng được lưu lần lượt.
- **22/12 sáng, Dang duyệt 4 ý ("Làm luôn"), đã làm + push kiem-dich:**
  1. Đổi tên trang / menu / tiêu đề / Excel / sheet sao lưu → "Kiểm Dịch Y Tế" (route vẫn /kiem-dich).
  2. Migration 0017 (CHƯA chạy ở đâu nên sửa thẳng file) thêm cột `done boolean not null default false`; phase7_test mục 1b, acceptance/0017_check.sql (10 cột), all_migrations_0001_0017.sql tạo lại; rollback không đổi (xoá bảng). Trang: cột tick "Xong" đầu mỗi dòng; lô đã tick xuống nhóm "Đã hoàn thành" (chữ mờ, dòng tổng xám nhạt riêng), không cộng vào tổng Đang làm; bỏ tick → lên lại. Điện thoại: các ô tổng chỉ tính lô Đang làm; nhóm Đã xong có dòng tổng riêng. Excel: 2 nhóm, mỗi nhóm có tổng. Mock: https://claude.ai/artifact/CYP15FfycULkyohjMGA4xU
  3. Tick của lô xong màu xám hơi đậm (accent-color #4b5563), không xanh lá.
  4. Trang Booking (bảng laptop + thẻ điện thoại): nhóm Đang chạy → khoảng trống → Đã giao (chữ + thanh tiến độ xám) → khoảng trống → Hủy chuyến (dưới cùng, mờ, gạch mã). Mỗi nhóm có dòng nhãn + số booking. Chia nhóm trong các booking đã tải (200 / trang; bấm "Tải thêm" thì booking mới tải vào đúng nhóm). groupBookings() trong src/lib/bookings.ts, test trong status.test.ts. Mock: https://claude.ai/artifact/MMowDz8tf7fKNkhiKViLVw
  - Đã chạy: tsc, npm test (87 đạt), lint, build, run_db_tests.sh (đạt). Chưa thử trình duyệt (không có Chromium).
  - Còn lại: Dang chọn chạy 0017 trên Production để thử (pg_dump sao lưu trước → dán 0017 → acceptance/0017_check.sql mọi dòng PASS), thử bằng `npm.cmd run dev` trỏ Production hoặc bản xem trước nhánh → mở PR khi Dang đồng ý.
- Thứ tự lên Production (hướng dẫn Dang từng bước, ghi `<mật-khẩu>`): pg_dump sao lưu về C:\Users\LENOVO → dán 0017 vào Supabase SQL Editor → chạy acceptance/0017_check.sql (mọi dòng PASS) → mới merge PR → Ctrl+Shift+R.

**Việc chờ sau đó:** (a) hướng dẫn Dang cài pg_dump tự động hằng tuần bằng Task Scheduler (pgpass.conf, thư mục C:\Users\LENOVO\SaoLuu, giữ 8 bản); (b) Dang còn ý "phát triển thêm" chưa nói; (c) nhắc Dang Reset mật khẩu DB Production (từng lộ trong ảnh); (d) Excel Brotex theo booking đã xong ở PR trước.

**Tiết kiệm credit:** đọc file này + docs/mock/kiem-dich.html + 2–3 file nêu trên là đủ; không đọc lại cả repo. Trả lời Dang tiếng Việt, ngắn.


## ĐANG CHẠY THẬT – PRODUCTION (cập nhật 21/12/2026) – đọc mục này trước

- App: https://logistics-assistant.pages.dev (Cloudflare Pages, tự deploy nhánh **main**). Supabase Production: project logistics-assistant-prod, Ref **clpbuplertylnlvkmgim**. DEV (fzpkpozzdpblzjasgrlk) đã sao lưu và tạm dừng.
- Production đã chạy 0001–0015 (all_migrations_0001_0015 + prod_check_all PASS), tắt đăng ký, tổ chức "HAI DANG 108 CO., LTD", khách GLORY (BROTEX), XLMT TÂY NINH (BROTEX) có flow='brotex_cotton'.
- PR đã merge: #2 (brotex-wip→main), #3 logo, #4 Nhà vận tải trong form gọn, #5 booking mới nhất lên trên, #6 Loại hình + tài xế kéo giao Brotex.
- **Migration 0016** (20261221000016_contacts_stages.sql): nhà vận tải thêm Tên công ty / Người liên hệ / SĐT; khách hàng thêm link bản đồ; địa điểm thêm Người liên hệ / SĐT / link bản đồ; giai đoạn cho MỌI xe (6 bước: Chờ đóng hàng · Đã đóng hàng · Chờ kiểm hoá · Đang neo chờ CO · Đang giao hàng · Đã giao hàng; kiểm hoá và neo CO bỏ qua được). Thứ tự: sao lưu pg_dump → chạy 0016 trên Production → supabase/acceptance/0016_check.sql PASS → mới merge PR giao diện. Rollback: supabase/rollback/20261221000016_contacts_stages_down.sql. Database mới: supabase/production/all_migrations_0001_0024.sql.
- Excel Brotex giờ **theo từng booking**: tên file "DS ĐÓNG 1x40 (BROTEX-KHU B) 22.12.2026.xlsx" / "DS GIAO …", tiêu đề "BROTEX - KHU B", cột NGÀY ĐÓNG HÀNG + LOẠI CONT. Nút ở Tổng quan, trang Booking laptop (Excel Brotex lấy/giao hàng) và điện thoại (nút "Brotex" trên đầu trang Booking: chọn Đóng hàng / Kéo giao → chọn booking). Trang chi tiết booking không có nút Excel (Dang 21/12).
- Xe cũ chưa có giai đoạn: giao diện tự suy từ trạng thái xe (chưa/đã điều xe → Chờ đóng hàng, Đang giao → Đang giao hàng, Đã giao → Đã giao hàng).
- Kiểm tra trên máy chạy file tải về tiếng Việt: Chromium headless cần LC_ALL=C.UTF-8.


Cập nhật 20/12/2026 07:45 giờ VN. Repo haidang963-ctrl/logistics-assistant, **nhánh brotex-wip là bản mới nhất** (main dừng ở PR #1, chưa có Phase 3).

## BÀN GIAO CHO PHIÊN PRO (20/12/2026 19:20 VN) – đọc mục này trước

**Trạng thái:** DEV (ref fzpkpozzdpblzjasgrlk) đã chạy migration 0001–0015. Đã nghiệm thu trên DEV: Phase 1, 2A, Brotex, Gói 1+2, Phase 2B, 3 (mục 9–12 chưa thử), 4, 5. Mọi việc dưới đây không đổi database.

**Giao diện Hybrid (mobile + laptop) làm 20/12, đã đẩy lên brotex-wip:**
- U1 Tổng quan gọn (4 ô có số, Hôm nay cần xử lý ≤ 5 dòng, Booking cần theo dõi, xuất Excel Brotex + Xuất toàn bộ owner); thanh dưới Tổng quan · Booking · Lịch · Báo giá · Thêm.
- U2 Current Booking: thẻ có sọc màu theo trạng thái (Chưa giao / Đã giao / Huỷ chuyến), mỗi cont một dòng, "Xem chi tiết tiến độ" (vòng ngang từng cont, ngày đóng / hôm nay / giao). Bấm vòng → bảng nhỏ; nút "Điều xe / Đổi tài xế / xe" mở form tại chỗ (tài xế từ danh sách tự điền SĐT, biển số; tài xế mới tự lưu; Brotex add_trip / replace_trip; có ô Số cont).
- U3 New Booking gọn (QuickBooking.tsx, /bookings/new; ?full=1 = form đầy đủ). Sửa booking cũng dùng form gọn (/bookings/:id/edit; ?full=1 = BookingForm).
- U4 bảng Booking laptop gọn + "Lọc thêm"; U5 Báo giá 2 phần (?phan=khach).
- Điện thoại: trang Booking chỉ có ô tìm + nút Lọc (bảng lọc từ dưới lên) + nút nhỏ "Xuất Excel" nội bộ cạnh chữ Booking; bỏ các nút lặp (New Booking, Excel Brotex chỉ ở Tổng quan).
- Chi tiết booking: thẻ đầu gọn, 4 tab Xe/cont · Nhắc việc · Lịch sử · Khác, mỗi xe 1 dòng xem nhanh + nút gọi; không mở từng xe nữa (sửa qua "Sửa booking"), trừ cont Brotex vẫn mở phần giai đoạn / điều xe (chỗ duy nhất đổi giai đoạn cont).
- Ô ngày trên iPhone: chạm biểu tượng lịch mở lịch của máy (input date thật phủ lên).
- File chính: src/pages/Dashboard.tsx, BookingList.tsx, BookingDetail.tsx, QuickBooking.tsx, src/components/BookingProgress.tsx, Status3.tsx, src/lib/progress.ts, Layout.tsx, DateTimeInputs.tsx, cuối src/index.css (các khối U1…U5, R4, "Dang 20/12"). Mô phỏng + trang tổng duyệt: https://claude.ai/artifact/N33XN9PwUgLgCPe8qgC44h (script dựng trang: /mnt/project-files/mock-mobile/ của phiên Duet).

**Chưa thử thật (Dang cần thử):** lưu form điều xe nhanh + đổi số cont (xe thường và cont Brotex), lịch ngày trên iPhone, lưu Sửa booking gọn (các ô không sửa phải giữ nguyên). e2e trình duyệt chưa chạy được; e2e cũ (smoke, brotex 5b, acceptance-2a, reminders) còn kiểm giao diện cũ, cần sửa khi có máy chạy Chromium.

**Còn mở:** cách tính "đã điều xe" của xe thường (hiện cần đủ tài xế + biển số hoặc trạng thái Đã điều xe; Dang chưa chọn có đổi thành chỉ cần tài xế không). Quy tắc Dang: không lặp lại một chức năng ở nhiều chỗ trên điện thoại.

**Bước tiếp: Production** theo docs/PRODUCTION-HUONG-DAN.md, từng bước, mỗi bước chờ Dang đồng ý: (1) PR brotex-wip → main; (2) tạm dừng DEV Supabase; (3) tạo Supabase Production, chạy supabase/production/all_migrations_0001_0015.sql rồi supabase/acceptance/prod_check_all.sql, tạo tài khoản chủ; (4) deploy Cloudflare *.pages.dev, thử Quên mật khẩu + thông báo trên iPhone.

**Cách làm với Dang:** tiếng Việt, ngắn; hướng dẫn cài đặt mỗi tin một bước; câu hỏi không phải lệnh làm; Dang góp ý từng điểm thì gom lại, làm một lần khi Dang nói xong; giữ ~2 USD credit để trò chuyện, hết credit thì đẩy code + ghi bàn giao.

## Luật bắt buộc (Dang)
- Trả lời **tiếng Việt**, ngắn, từng bước cụ thể. Ngày giờ DD/MM/YYYY HH:mm giờ VN.
- Mỗi phase: đề xuất → **chờ Dang duyệt** → code + test → hướng dẫn chạy DEV → Dang thử → phase sau.
- Database: mỗi thay đổi là 1 migration mới trong supabase/migrations + file rollback + test (supabase/tests). Không sửa migration đã chạy.
- **Claude không vào được Supabase.** Dang tự dán SQL (nút "Copy raw file" trên GitHub → SQL Editor → Run), sao lưu pg_dump trước (lưu vào C:\Users\LENOVO).
- DEV = project logistics-assistant-dev, Ref **fzpkpozzdpblzjasgrlk**. **Không đụng Production khi chưa được duyệt. Không bao giờ đụng project HUESA SMART FARM.**
- Không nhận / không nhắc lại mật khẩu, khoá trong chat; hướng dẫn luôn ghi `<mật-khẩu>`.
- Giá mua / lãi / ghi chú nội bộ không bao giờ có trong file gửi khách. Dữ liệu thử ghi "[TEST]".

- Điện thoại (Dang 20/12): không lặp lại chức năng ở nhiều trang; New Booking và nút xuất Excel chỉ ở Tổng quan.

## Trạng thái
- DEV đã chạy migration 0001–0013 (19/12 22:46–22:50, verify PASS). Phase 3 nghiệm thu trên DEV 20/12 00:11 (mục 9–12 chưa thử).
- Code xong (local, test đạt): Phase 1, 2A, Brotex Gói 1+2, Excel Brotex lấy/giao hàng, Phase 3 (3A/3B/3C).
- **Phase 2B code xong 20/12** (không migration): trang Lịch `/calendar` (src/pages/Calendar.tsx, src/lib/calendar.ts) theo Deadline + giờ xe có công tắc; thông báo hệ thống trên mọi máy đã bật, mỗi máy một lần (src/lib/browserNotify.ts, public/sw-notify.js). Đã chạy: npm test, build, lint, DB tests. **Chưa chạy e2e trình duyệt** (máy ảo phiên này không tải được Chromium). Chờ Dang thử: docs/PHASE2B-NGHIEM-THU-DEV.md.
- **Phase 4 code xong 20/12** (4A sao lưu Excel nhiều sheet, 4B khôi phục Gộp/Toàn bộ có xem trước + tự sao lưu trước, chỉ chủ; Lịch sử xuất file): src/lib/backup.ts, src/components/BackupPanel.tsx, migration **0014 chưa chạy trên DEV** (hàm restore_backup; tắt tạm 3 trigger nhắc việc trong giao dịch khôi phục). Test: npm test (gồm vòng sao lưu → Excel → khôi phục xem trước trên PostgREST: `API=http://localhost:3000 npx vitest run src/lib/backup.test.ts`), DB tests (phase4_test + 0014 trên dữ liệu có sẵn + rollback), build, lint. Chưa có e2e trình duyệt. Không khôi phục: unit_trips, audit_logs; Giá NVT chỉ thêm bản thiếu. 4C (mẫu Excel theo khách) chưa làm: Dang chưa có khách nào ngoài Brotex. Nhập booking hàng loạt: để sau (Dang chọn). Chờ Dang: docs/PHASE4-NGHIEM-THU-DEV.md.
- **Phase 5 code xong 20/12** (Dang "e cứ làm nha" 06:40): trang Báo cáo `/reports` (src/pages/Reports.tsx, src/lib/reports.ts: sản lượng, doanh thu & lãi chỉ người xem giá mua, Brotex neo, đúng hạn; theo ngày giao, xe chưa giao theo ngày booking; xuất Excel), trang Quản trị `/admin` (src/pages/Admin.tsx: thành viên đổi vai trò / tạm khoá / thêm theo email, nhật ký hoạt động từ audit_logs), logo bản in báo giá. Migration **0015 chưa chạy trên DEV** (organization_members.disabled, organizations.print_logo, add_member / set_member_role / set_member_disabled; bỏ policy members_admin; is_member / has_role bỏ qua người bị khoá). Test: npm test, DB tests (phase5_test + 0015 trên dữ liệu có sẵn + rollback), build, lint; truy vấn báo cáo thử trên PostgREST. Chưa e2e trình duyệt. Chờ Dang: docs/PHASE5-NGHIEM-THU-DEV.md (chạy sau 0014).
- **20/12 sửa gợi ý giá (Dang "Làm cả hai")**: so tên địa điểm / khách / loại xe không phân biệt dấu, hoa thường, khoảng trắng (rates.ts `norm`); ô "Chọn tuyến đã có giá" trong booking (pricing.ts `listKnownRoutes`, PriceHint.tsx). Thêm Đổi mật khẩu / Quên mật khẩu / tự hỏi đặt mật khẩu khi mở email mời (PasswordDialog.tsx). Không migration. Thử: PHASE5-NGHIEM-THU-DEV.md đợt 3.
- **Production đã soạn sẵn (chưa làm gì thật)**: docs/PRODUCTION-HUONG-DAN.md; supabase/production/all_migrations_0001_0015.sql (gộp 0001–0015 cho database mới, run_db_tests kiểm tra khớp + chạy được); supabase/acceptance/prod_check_all.sql; .node-version = 22 cho Cloudflare Pages. Bước A3 cần tạo PR brotex-wip → main khi Dang nhắn.
- Dang đã duyệt (19/12 22:30–22:39): 2B theo Deadline; Phase 4/5/Production theo các đề xuất trong docs/DE-XUAT-PHASE4-5-PRODUCTION.md (Q4 nhập Excel hàng loạt để sau; logo trên bản in báo giá: có; Production: Supabase Free, *.pages.dev, không Excel ban đầu, tạm dừng DEV trước khi tạo Production).
- Việc treo: Dang đổi mật khẩu database DEV (đã lộ trong chat); quyết định tiền cược cont; Excel Brotex lấy hàng có bỏ cont đã đóng xong không.
- **DEV đã chạy 0001–0015 và Dang đã thử đạt 2B, Phase 4, Phase 5 (20/12 07:03–08:31).**
- **Giao diện mới (Dang chốt 9 điểm 20/12 13:34, trang tổng duyệt bản 3: https://claude.ai/artifact/N33XN9PwUgLgCPe8qgC44h; mô phỏng + script dựng trang: /mnt/project-files/mock-mobile/, đề xuất: docs/UI-HYBRID-DE-XUAT.md, docs/TIEN-DO-BOOKING-DE-XUAT.md).** 9 điểm: thanh dưới Tổng quan · Booking · Lịch · Báo giá · Thêm; số ô New Booking = booking tạo hôm nay; số ô Báo giá = báo giá khách đã gửi chờ trả lời; New Booking có ô loại cont; Brotex "Đang giao" = trạng thái "Đang vận chuyển" sẵn có; booking thường 5 vòng; Xuất toàn bộ chỉ owner; chưa thêm giờ thực tế lấy hàng booking thường; làm U1 trước rồi dừng. Không đổi DB/API/RLS/nghiệp vụ.
- **U1 code xong 20/12** (không migration): Layout.tsx (thanh bên: 4 mục chính → Điều xe, Nhắc việc → Báo cáo, Dữ liệu & Sao lưu, Quản trị; thanh dưới điện thoại Tổng quan · Booking · Lịch · Báo giá · Thêm; "Thêm" = Điều xe, Nhắc việc, Quản trị, bật thông báo, đổi mật khẩu, đăng xuất; Báo cáo + Dữ liệu chỉ trên web), Dashboard.tsx (4 ô có số, Hôm nay cần xử lý tối đa 5 dòng chỉ 4 loại nhắc chính, Booking cần theo dõi chỉ laptop, nút Xuất Brotex đóng hàng / kéo giao (booking chưa hoàn thành) + Xuất toàn bộ (owner, dùng file sao lưu Phase 4)), CSS cuối index.css "U1". Đã chạy npm test, build, lint. Chưa e2e. **e2e cũ còn kiểm khối Tổng quan cũ** (brotex.mjs 5b, acceptance-2a.mjs ~386–401, reminders.mjs ~417–439) cần sửa khi có máy chạy e2e. Chờ Dang thử: docs/UI-U1-NGHIEM-THU-DEV.md.
- **U2 code xong 20/12** (không migration): src/components/BookingProgress.tsx (loadProgress/useProgress, ContLines, ProgressDetail, StepSheet, ProgressCell), src/lib/progress.ts unitTimeline (+ test), BookingList.tsx (thẻ điện thoại + cột Tiến độ + dòng mở rộng laptop), CSS "U2". Bấm vòng chỉ dẫn tới trang chi tiết / sửa booking đang có (chưa mở form điều xe ngay trong bảng nhỏ). Đã chạy test/build/lint; truy vấn thử trên PostgREST. Chờ Dang: docs/UI-U2-NGHIEM-THU-DEV.md.
- **U3–U5 code xong 20/12** (Dang "làm tới U5 luôn rồi sửa 1 lần"; không migration): U3 src/pages/QuickBooking.tsx (/bookings/new = form ngắn, ?full=1 = BookingForm cũ; Brotex: tài xế chọn lúc tạo → add_trip đóng hàng), App.tsx NewBooking; U4 BookingList laptop gọn (cột Mã+trạng thái, Khách · Tuyến, Số lượng, Tóm tắt từng cont, Tiến độ, Chi tiết; "Lọc thêm"); U5 Quotations 2 phần (?phan=khach). Test/build/lint đạt; chưa e2e (e2e smoke tạo booking qua form cũ cần đổi sang ?full=1). Form điều xe ngay trong bảng nhỏ của vòng tròn: đã làm 20/12 (BookingProgress.tsx DispatchForm). Dang thử một lần: docs/UI-U3-U5-NGHIEM-THU-DEV.md (+ docs/UI-U2-NGHIEM-THU-DEV.md).
- **20/12 sửa theo iPhone + mục 10–15 trang tổng duyệt** (Dang chỉ duyệt 10–15; 14–15 laptop đã làm ở U1/U4): danh sách Booking điện thoại (ô tìm + Lọc, thẻ có sọc màu, bỏ nút xuất / +), BookingDetail gọn (4 tab Xe/cont · Nhắc việc · Lịch sử · Khác, mỗi xe 2 dòng bấm mở, ẩn ô trống, Status3, thanh nút dính dưới), Sửa booking = QuickBooking chế độ sửa (/bookings/:id/edit; ?full=1 = BookingForm đầy đủ; giữ nguyên các ô khác khi lưu; không bớt xe đã lưu ở form gọn). e2e cũ dùng form sửa / chi tiết cũ cần sửa khi chạy e2e.
- Kế tiếp sau U1 (theo trang tổng duyệt): U2 Current Booking (thẻ tóm tắt từng cont, "Xem chi tiết tiến độ" có ngày đóng / hôm nay / ngày giao, bấm vòng mở form sẵn có), U3 New Booking gọn (bản 4: dòng cont Số cont | Tài xế+SĐT, "Ngày riêng", tài xế mới hỏi SĐT, khu vực đóng hàng), U4 web laptop gọn, U5 Báo giá 2 phần + rà lần cuối. Ước tính tổng 40–61 USD (đoán).
- Chi tiết lịch sử (chỉ đọc khi cần): docs/BROTEX-BAN-GIAO.md, docs/ROADMAP.md.

## Máy Dang
- Code: D:\AGENT AI\Logistics Assistant\brotex-wip-1912\logistics-assistant-brotex-wip (cập nhật = tải ZIP nhánh brotex-wip, giải nén đè, giữ file .env.development.local). Chạy: PowerShell → cd vào thư mục → `npm.cmd run dev` → http://localhost:5173.
- pg_dump: "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe", host aws-1-ap-southeast-1.pooler.supabase.com:5432, user postgres.fzpkpozzdpblzjasgrlk.

## Kiểm tra trước khi đẩy code (nếu phiên mới có máy chạy được)
`npm test`, `npm run build`, `npm run lint`; DB: `bash supabase/tests/run_db_tests.sh` (cần PostgreSQL local); e2e: `npm run test:e2e` (cần PostgREST + vite e2e, xem e2e/vite.e2e.config.ts). Không có máy thì chỉ sửa nhỏ, ghi rõ "chưa chạy test".

## Việc tiếp theo
0. U1 Dang đã OK. U2–U5 đã code; Dang thử một lần (docs/UI-U2-NGHIEM-THU-DEV.md + docs/UI-U3-U5-NGHIEM-THU-DEV.md), gửi lỗi một lần → sửa gộp, mỗi bước dừng cho Dang xem.
1. Dang thử 2B theo docs/PHASE2B-NGHIEM-THU-DEV.md; sửa theo góp ý. Nếu có máy có Chrome: viết + chạy e2e 2B (lịch 360/390/768/1366, 23:30/00:30, thông báo mỗi máy 1 lần).
2. Dang chạy 0014 + thử Phase 4 theo docs/PHASE4-NGHIEM-THU-DEV.md.
3. Dang chạy 0015 + thử Phase 5 theo docs/PHASE5-NGHIEM-THU-DEV.md.
4. Đưa lên Production một lần theo docs/PRODUCTION-HUONG-DAN.md (Dang duyệt từng bước; gửi từng bước ngắn).
