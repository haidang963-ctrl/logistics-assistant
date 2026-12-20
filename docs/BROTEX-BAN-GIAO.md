# Bàn giao Logistics Assistant (cập nhật 19/12/2026 12:45 giờ VN)

## ▶ PHIÊN SAU: đọc docs/BAT-DAU-PHIEN-MOI.md trước (bản ngắn). Phần dưới là chi tiết.
- Code: repo haidang963-ctrl/logistics-assistant. **brotex-wip là bản mới nhất**; main có code tới lúc gộp 09:15 (PR #1); sau đó brotex-wip có thêm Phase 3A + Excel Brotex (chưa gộp main). Làm tiếp trên nhánh brotex-wip, xong phần nào đẩy lên và cập nhật file này.
- Supabase DEV: project logistics-assistant-dev, **Project Ref fzpkpozzdpblzjasgrlk** (Dang xác nhận 19/12). Không đụng Production, không dùng project HUESA SMART FARM. Claude không vào được Supabase: Dang tự dán SQL (copy bằng nút "Copy raw file" trên GitHub → SQL Editor → New query → Run), sao lưu pg_dump trước mỗi migration, lưu file vào C:\Users\LENOVO (không lưu ở system32).
- Migration trên DEV: 0001–0009 ĐÃ chạy. **0010** (tài xế CCCD/GPLX, khách hàng người liên hệ), **0011** (Phase 3A giá NVT) **0012** (Phase 3B báo giá khách) và **0013** (Phase 3C giá theo xe) CHƯA chạy. Hướng dẫn chạy cả bốn: docs/PHASE3-NGHIEM-THU-DEV.md (kiểm tra goi3_2_verify_0010.sql, p3a_2_verify_0011.sql, p3b_2_verify_0012.sql, p3c_2_verify_0013.sql).
- Phase 3 Báo giá: Dang DUYỆT mockup 19/12 12:18 (docs/PHASE3-BAO-GIA-DE-XUAT.md, docs/phase3-mau/). Mỗi phụ thu là 1 cột riêng (PT xăng dầu %, hạ trái tuyến, kiểm hoá, neo xe/ngày, nâng hạ/lần). Giá mua chỉ chủ tổ chức + người chủ cho phép (bảng buy_price_viewers, chặn ở database). Mặc định: giá chưa VAT (có ô tích), theo đúng tuyến.
  - **3A XONG** (local): migration 0011 + rollback + supabase/tests/phase3a_test.sql; src/lib/rates.ts, src/pages/Quotations.tsx (Tra giá, Giá nhà vận tải, Quyền xem giá mua); e2e/phase3a.mjs 5 bước. Chờ Dang chạy 0011 trên DEV và thử.
  - **3B XONG** (local): migration 0012 (customer_quotes BG-YYMM-NNNN, customer_quote_lines 5 cột phụ thu, quote_counters, organizations.print_*) + rollback + supabase/tests/phase3b_test.sql; src/lib/quotes.ts, src/pages/CustomerQuotes.tsx (danh sách, soạn phiếu, giá mua + lãi nội bộ chỉ người được phép, gợi ý giá bán +%, trạng thái, sao chép, huỷ), src/pages/QuotePrint.tsx (route /print/quote/:id, A4 ngang), Excel ngang; e2e/phase3b.mjs 5 bước.
  - **3C XONG** (local): migration 0013 (booking_units.sell_price; bảng unit_buy_prices theo xe hoặc theo lần điều xe Brotex, chỉ chủ + người được phép, ghi qua set_unit_buy_price; audit_read ẩn lịch sử giá mua với người khác) + rollback + supabase/tests/phase3c_test.sql; src/lib/pricing.ts, src/components/PriceHint.tsx (gợi ý ở form booking), phần Giá trong UnitQuickEdit (chỉ ở màn booking), thẻ xe hiện Giá bán / Giá mua / Lãi; e2e/phase3c.mjs 5 bước.
  - Phase 3 code XONG. Tiếp: Dang chạy 0010–0013 trên DEV + thử; các đề xuất chờ duyệt: Phase 2B (docs/PHASE2B-DE-XUAT.md); Phase 4, Phase 5, kế hoạch Production (docs/DE-XUAT-PHASE4-5-PRODUCTION.md). Chưa code khi chưa duyệt.
- Excel Brotex (Dang 19/12, không cần migration): 2 nút ở danh sách Booking "Excel Brotex lấy hàng" (lần Đóng hàng, giấy vào cổng) và "Excel Brotex giao hàng" (lần Giao hàng, giấy ra cổng); mỗi NVT một bảng "BROTEX / NVT": STT, ngày DD/MM/YY, tài xế, SĐT, số xe, số cont (src/lib/bookingExcel.ts buildBrotexGateTables).
- Dang muốn: làm xong hết các phase (báo giá, Excel, báo cáo, phân quyền…) trên DEV rồi mới đưa lên Production **một lần**.
- Máy Dang: code ở D:\AGENT AI\Logistics Assistant\brotex-wip-1912\logistics-assistant-brotex-wip (cập nhật = tải ZIP nhánh brotex-wip, giải nén đè; file .env.development.local giữ nguyên). Chạy: PowerShell mới → cd vào thư mục đó → npm.cmd run dev → http://localhost:5173 (Ctrl+F5). Cẩn thận còn app cũ chạy ở cửa sổ khác.
- Dang hay dán mật khẩu database vào chat: nhắc đổi mật khẩu (Project Settings → Database → Reset database password); hướng dẫn luôn để `<mật-khẩu>`.
- Kiểm tra trước khi đẩy: `supabase/tests/run_db_tests.sh` (cần PostgreSQL local), `npm test`, `npm run build`, `npm run lint`, `npm run test:e2e` (cần PostgREST + vite e2e, xem e2e/vite.e2e.config.ts). Trả lời Dang bằng tiếng Việt, ngắn, từng bước cụ thể.

---

## Lịch sử Brotex / Gói 1 / Gói 2 (chi tiết)

## Đã xong
- Thiết kế đã duyệt: docs/BROTEX-THIET-KE-DA-DUYET.md (mục 2.8), Dang duyệt 18/12 00:01.
- Migration supabase/migrations/20261218000005_brotex.sql (+ _down.sql) đã chạy trên Supabase DEV
  logistics-assistant-dev, Project Ref fzpkpozzdpblzjasgrlk, lúc 12:31 18/12. Kiểm tra 42/42 PASS.
  Backup trước khi chạy: la_dev_truoc_brotex.dump trên Desktop của Dang. Snapshot tạm đã xoá.
- Dang test app local (nhánh brotex-wip, nối DEV) mục 1–7 OK lúc 20:51 18/12 (BK-2612-0003).
- Hướng dẫn nghiệm thu DEV: docs/BROTEX-NGHIEM-THU-DEV.md; script supabase/acceptance/brotex_1/2/9.
- Dữ liệu [TEST] còn trên DEV (khách "[TEST] BROTEX KCN PHƯỚC ĐÔNG", booking BK-2612-0003).

## Góp ý của Dang 18/12 20:58–21:09 (đã sửa, commit c0fbd88)
1. Ô lọc Brotex: dòng đầu đổi thành "All booking"; nút "Xoá lọc" luôn hiện (mờ khi không lọc).
2. Nút "Xuất Excel" cho mọi booking (src/lib/bookingExcel.ts): xuất đúng danh sách đang lọc,
   2 sheet Booking + Xe - Container, nội bộ, không giá, không ghi chú nội bộ, tối đa 5000 booking.
   (Excel chung vốn là Phase 4 trong ROADMAP; làm sớm theo yêu cầu của Dang.)

## Việc tiếp theo (cập nhật 19/12 00:52; Duet dừng, chuyển cho phiên gói Pro)
- Dang 19/12 00:48 DUYỆT CẢ Gói 1 và Gói 2, "không cần hỏi lại". Chi tiết từng gói: docs/GOI-1-VA-GOI-2.md.
- Migration chỉ chạy trên DEV (Project Ref fzpkpozzdpblzjasgrlk) khi Dang tự dán SQL; không đụng Production, không dùng Supabase HUESA.

### Gói 1 – XONG (phiên Pro, 19/12 ~01:30 giờ VN)
- Migration 0006 supabase/migrations/20261219000006_unit_packing_area_inspection.sql (+ rollback): booking_units.packing_area (≤100 ký tự), booking_units.inspection (mặc định false). Đã chạy trên DEV 19/12.
- Hướng dẫn DEV: docs/GOI-1-NGHIEM-THU-DEV.md (đối chiếu Ref, backup, chạy 0006, kiểm tra supabase/acceptance/goi1_2_verify_0006.sql, thử app, rollback).
- Màn hình cont (UnitQuickEdit): ô tích "Kiểm hoá" (mọi booking), ô "Khu vực đóng hàng" (chỉ cont Brotex). Thẻ cont hiện 2 giá trị; lịch sử ghi tiếng Việt. Chỉ gửi cột đã đổi (trước 0006 app vẫn chạy, chỉ việc tích/nhập 2 ô mới báo lỗi).
- Danh sách booking: bỏ "Xuất Excel Brotex" + ô lọc Brotex; thêm lọc Khách hàng, Loại xe/cont (cả loại của từng xe), Nhà vận tải (cả NVT lần đóng/giao đang thực hiện của Brotex), Neo (Có neo ≥1 ngày / Không neo; chỉ hiện khi tổ chức có khách Brotex). Xoá lọc ở cuối thanh. Giữ cột "Neo nhiều nhất".
- Excel (src/lib/bookingExcel.ts): 1 sheet "Tổng hợp", 19 cột. Booking thường mỗi xe 1 dòng; Brotex mỗi cont 2 dòng Đóng/Giao, lần điều xe đang thực hiện mới nhất; neo chỉ ở dòng Giao ("N (tạm tính)" khi chưa giao). Trạng thái: Huỷ chuyến (xe hoặc booking huỷ) / Đã giao (xe Delivered/Completed; Brotex dòng Đóng = đã có giờ đóng, dòng Giao = đã có giờ giao) / Chưa giao.
- Đã xoá BrotexExportDialog.tsx, brotexExcel.ts (+test), bookingIdsWithStage, loadBrotexExport.
- Kiểm tra: build, lint (0 lỗi), vitest, run_db_tests.sh, toàn bộ e2e (smoke, polish, phase1-final, responsive, reminders, acceptance-2a, brotex 19 bước) PASS. e2e/brotex.mjs đã thêm vào npm run test:e2e.

### Gói 2 – XONG (phiên Pro, 19/12)
- B XONG: Tổng quan 3 khối (src/pages/Dashboard.tsx): Việc gấp = nhắc quá hạn + hôm nay của tôi, chỉ 4 loại (MAIN_KINDS trong src/lib/reminders.ts), đỏ khi quá hạn, gộp "Cần chú ý"; Xe chạy hôm nay và ngày mai (loadDispatch 2 ngày, viền đỏ + "Chưa có tài xế"); Cont đang neo (loadAnchoredContainers, chỉ hiện khi có). Giữ 3 ô: Nhắc việc quá hạn, Nhắc việc hôm nay, Sắp tới (7 ngày). Bỏ "Cập nhật gần đây".
- C XONG: thẻ cont Brotex (src/components/BrotexContainer.tsx, TripBox): 2 ô Đóng hàng / Giao hàng, tài xế sau cùng; "Điều xe …" / "Đổi tài xế" sửa ngay trong ô (database vẫn dùng add_trip / replace_trip, lần cũ "Đã thay"); "Huỷ chuyến" có lý do; lịch sử sau nút "Xem lịch sử". Bỏ số lần, nhãn trạng thái lần điều xe. Không cần migration.
- e2e/brotex.mjs cập nhật theo giao diện mới (20 bước PASS).
- A XONG (commit c2bbd32): migration 0007 supabase/migrations/20261219000007_booking_deadlines_reminders.sql (+ rollback, test supabase/tests/goi2a_test.sql). Booking có 3 mốc: Hạn cut-off, Hạn trả rỗng, Hết hạn lệnh (form booking, khối "Mốc hạn"). Database tự tạo 1 nhắc việc cho mỗi mốc, dời theo khi đổi ngày, "Đã huỷ" khi xoá ngày. Nhắc việc còn 4 loại (Đặt xe, Giao hàng trước cut-off, Hạn trả rỗng, Hết hạn lệnh / hết miễn phí neo), nhắc trước cố định 1 ngày + thông báo trước 2 giờ, bỏ ô "Nhắc trước". Nhắc việc tự động không sửa Deadline ở màn nhắc việc (sửa trong booking). App dùng save_booking_v2, tự lùi về save_booking khi DEV chưa có 0007. Đã chạy trên DEV 19/12.
- D XONG (commit 90c5b35): migration 0008 supabase/migrations/20261219000008_drivers.sql (+ rollback, test goi2d_test.sql): bảng drivers (tên, SĐT, biển số, NVT), không xoá. Dữ liệu → tab "Tài xế". Ô Tài xế (sửa xe/cont, form booking, ô Brotex) chọn tên → tự điền SĐT, biển số (ô Brotex điền cả NVT). Form tạo booking trên điện thoại chỉ hiện ô bắt buộc, còn lại sau "Thêm chi tiết". Khách hàng / NVT / loại xe / địa điểm vốn đã chọn từ danh sách (MasterInput), không đổi. Đã chạy trên DEV 19/12.
- Kiểm tra cuối (19/12): run_db_tests.sh (mọi bộ + rollback/chạy lại 0006/0007/0008), vitest 33/33, build, lint 0 lỗi, e2e trên database mới (smoke, polish, phase1-final, responsive, reminders 11, acceptance-2a 11, brotex 20, goi2 7) PASS.
- Script kiểm tra DEV: supabase/acceptance/goi2_2_verify_0007_0008.sql (chỉ đọc).

### Góp ý Dang 19/12 07:53–07:55 (đã sửa)
- Ô "Khu vực đóng hàng" + ô tích "Kiểm hoá" có ở MỌI booking (không chỉ Brotex), cả trong từng dòng xe/cont của form Tạo/Sửa booking và trong nút Cập nhật. Form booking lưu 2 ô này ngay sau save_booking (không cần migration mới). Excel cột 12 có dữ liệu cho mọi booking.
- Sửa thêm: thanh lọc danh sách booking đổi lọc nhanh liên tiếp không bị mất lọc (giống Reminders.tsx).

- Dang chốt 19/12 08:41 (phương án A): "Khu vực đóng hàng" của BOOKING nằm cạnh "Điểm lấy hàng" (mục 2 form booking), migration 0009 supabase/migrations/20261219000009_booking_packing_area.sql (+ rollback, kiểm tra supabase/acceptance/goi1b_2_verify_0009.sql). App ghi cột này ngay sau save_booking. Xe/cont vẫn có ô riêng ở nút Cập nhật (khi khác booking). Excel cột 12 = khu vực của xe/cont, không có thì của booking. Form: dòng xe/cont chỉ còn ô tích Kiểm hoá. 0009 ĐÃ chạy trên DEV 19/12 08:49 (backup la_dev_truoc_0009.dump), kiểm tra 4 PASS.

- Dang 19/12 09:01: Tài xế thêm Số CCCD + Ngày cấp, Số GPLX + Ngày hết hạn (GPLX quá hạn báo đỏ trong danh sách); Khách hàng thêm Tên công ty, Người liên hệ, SĐT người liên hệ ("Tên" đổi nhãn thành "Tên gọi (dùng trong booking)"). Migration 0010 supabase/migrations/20261219000010_driver_papers_customer_contact.sql (+ rollback, kiểm tra supabase/acceptance/goi3_2_verify_0010.sql). App vẫn lưu được trước 0010 nếu không nhập các ô mới. 0010 CHƯA chạy trên DEV (Dang dán).

### Bước tiếp theo (Gói 1 + Gói 2 đã code xong trên brotex-wip)
1. XONG 19/12 07:25: Ref DEV xác nhận fzpkpozzdpblzjasgrlk. Backup la_dev_truoc_goi1_goi2.dump (179 KB, C:\Users\LENOVO).
2. XONG 19/12 07:36: 0006, 0007, 0008 đã chạy trên DEV; goi1_2 (6 PASS) và goi2_2 (13 PASS), 0 FAIL.
3. Dang thử app local mục 7 của hướng dẫn đó, góp ý. Phiên sau sửa theo góp ý, không thêm việc ngoài docs/GOI-1-VA-GOI-2.md.
4. Sau khi Dang nghiệm thu: gộp brotex-wip vào main (cần Dang đồng ý). Production chưa được duyệt.

## Còn lại
- Commit c0fbd88: build, typecheck, lint, 33 unit test đều qua (18/12 21:15). e2e chưa chạy lại.
- Dang test lại 2 mục trên ở localhost:5173.
- Chưa làm: tiền cược cont (chờ Dang duyệt riêng). Kiểm hoá đã làm trong Gói 1. Chưa đụng Production.
- Không dùng Supabase HUESA. Không gửi mật khẩu/key qua chat.

## Cách chạy local (Windows, thư mục của Dang)
D:\AGENT AI\Logistics Assistant\logistics-assistant-brotex-wip\logistics-assistant-brotex-wip
- File .env.development.local trỏ tới DEV. Chạy: npm.cmd install, rồi npm.cmd run dev (cổng 5173).
