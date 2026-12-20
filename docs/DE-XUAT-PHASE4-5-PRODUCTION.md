# Đề xuất Phase 4, Phase 5 và kế hoạch đưa lên Production (chờ Dang duyệt)

Viết 19/12/2026 17:30 giờ VN, theo yêu cầu "chuẩn bị trước, tối về duyệt". Chưa code, chưa migration.
Mỗi phần có câu hỏi ở cuối; phương án **in đậm** là đề xuất của Claude, anh chỉ cần trả lời "đồng ý hết" nếu ổn.
Thứ tự đề xuất: Phase 2B → Phase 4 → Phase 5 → Production (một lần).

---

## Phase 2B – Lịch + thông báo trình duyệt (đề xuất cũ, vẫn chờ duyệt)
Chi tiết: [PHASE2B-DE-XUAT.md](PHASE2B-DE-XUAT.md). Còn 3 câu cần anh chọn:
1. Lịch xếp nhắc việc theo **Deadline** (đề xuất) hay theo giờ nhắc?
2. Lịch có hiện thêm giờ lấy/giao của từng xe không? (**có**, màu khác)
3. Thông báo trình duyệt: bật trên **mọi thiết bị anh đăng nhập** (mỗi máy bấm "Cho phép" một lần)?

Ước tính: 1 buổi. Không cần migration mới.

---

## Phase 4 – Excel: sao lưu, khôi phục, mẫu Excel theo khách

**Đã duyệt 19/12 22:39, đã code 20/12** (4A + 4B; 4C chưa làm vì chưa có khách ngoài Brotex; nhập hàng loạt để sau). Thử: docs/PHASE4-NGHIEM-THU-DEV.md.

### 4A. Sao lưu đầy đủ ra Excel (1 file, nhiều sheet)
- Nút **"Tải file sao lưu"** ở Dữ liệu & Sao lưu (chỉ chủ / quản trị).
- Các sheet: Khách hàng, Nhà vận tải, Địa điểm, Loại xe, Tài xế, Booking, Xe-Container, Lần điều xe (Brotex), Nhắc việc, Giá NVT, Phiếu báo giá + dòng báo giá, Lịch sử thay đổi (tuỳ chọn), sheet "Thông tin" (ngày giờ sao lưu, người tải, số dòng mỗi sheet).
- Ngày giờ DD/MM/YYYY HH:mm giờ VN; mỗi dòng có cột ID ẩn để khôi phục đúng bản ghi.
- File sao lưu là file **nội bộ**: có giá mua chỉ khi người tải được xem giá mua.
- Ghi lại mỗi lần tải vào "Lịch sử xuất file" (bảng export_history đã có sẵn).

### 4B. Khôi phục từ file sao lưu
- Hai cách: **Gộp** (chỉ thêm bản ghi chưa có + cập nhật bản ghi cũ hơn trong file) và **Toàn bộ** (đưa dữ liệu về đúng như file).
- Quy trình bắt buộc: chọn file → app **kiểm tra** (đúng mẫu, đúng tổ chức, ngày giờ hợp lệ, trùng mã…) → **xem trước** (sẽ thêm X, sửa Y, giữ Z, lỗi ở dòng nào) → app **tự tải 1 file sao lưu hiện tại** trước → mới cho bấm Khôi phục.
- Khôi phục chạy trong **một giao dịch** ở database: lỗi một dòng là huỷ hết, dữ liệu không đổi.
- "Toàn bộ" **không xoá cứng**: booking/khách không có trong file chuyển sang "Đã huỷ" / "Ngưng dùng" để còn lấy lại được.
- Chỉ **chủ tổ chức** được khôi phục.

### 4C. Mẫu Excel theo khách hàng
- Mỗi khách có thể có 1 mẫu xuất riêng (như "Excel Brotex lấy hàng / giao hàng" đã làm): chọn cột, thứ tự, tên cột, tiêu đề, khổ giấy.
- Ở danh sách Booking: chọn khách → nút "Xuất theo mẫu của khách". Mẫu không bao giờ cho chọn giá mua, lãi, ghi chú nội bộ.
- Bảng export_templates (đã có từ 0001) dùng để lưu mẫu.

### Câu hỏi Phase 4
1. Khôi phục: chỉ **chủ tổ chức** (đề xuất) hay cả quản trị?
2. Sheet "Lịch sử thay đổi" trong file sao lưu: **có, tuỳ chọn khi tải** (file nặng hơn)?
3. Mẫu Excel theo khách: anh có khách nào ngoài Brotex cần mẫu riêng ngay không? Nếu có, gửi em file mẫu khách đang dùng.
4. Nhập booking hàng loạt từ file Excel của khách (vd. khách gửi danh sách 20 cont): làm trong Phase 4, hay **để sau** (đề xuất)?

Ước tính: 4A nửa buổi · 4B 1 buổi · 4C nửa buổi. Migration: 1 file (hàm khôi phục + mẫu), có rollback + test.

---

## Phase 5 – Báo cáo, phân quyền nhân viên, quản trị

**Đã duyệt 19/12 22:39, đã code 20/12** theo các đề xuất in đậm. Thử: docs/PHASE5-NGHIEM-THU-DEV.md.

### 5A. Thành viên và vai trò
- Trang **Thành viên** (chủ / quản trị): danh sách người dùng, vai trò, ngày tham gia; đổi vai trò; tạm khoá (không xoá).
- Vai trò hiện có: **Chủ tổ chức**, **Quản trị** (như chủ trừ khôi phục dữ liệu, quyền xem giá mua, đổi chủ), **Nhân viên** (tạo/sửa booking, điều xe, báo giá), **Chỉ xem**.
- Quyền xem giá mua vẫn do chủ bật riêng từng người (đã làm ở 3A).
- Thêm người: Supabase không cho app tự tạo tài khoản khi đã tắt đăng ký → anh mời bằng email trong Supabase (**Authentication → Invite user**), người đó đăng nhập lần đầu, rồi anh gán vào tổ chức + vai trò trong trang Thành viên. Em sẽ viết hướng dẫn từng bước.

### 5B. Báo cáo (màn hình + xuất Excel)
- **Sản lượng**: số booking / số xe-cont theo ngày, tuần, tháng; theo khách; theo NVT; theo tuyến.
- **Doanh thu và lãi** (chỉ người được xem giá mua): tổng giá bán, giá mua, lãi theo tháng / khách / NVT, từ giá đã nhập ở từng xe (3C). Xe chưa nhập giá được đếm riêng để biết còn thiếu.
- **Brotex**: số cont, số ngày neo trung bình / lớn nhất, cont neo lâu nhất theo tháng.
- **Đúng hạn**: số nhắc việc quá hạn, cut-off bị trễ theo tháng.
- Lọc theo khoảng ngày (mặc định tháng này), xuất Excel đúng bảng đang xem.

### 5C. Hoàn thiện quản trị
- Trang **Tổ chức**: tên, thông tin in báo giá (đã có ở 3B), logo cho bản in báo giá.
- **Nhật ký hoạt động**: ai đã sửa gì, lúc nào (từ lịch sử có sẵn), lọc theo người / ngày.
- Kiểm tra nhiều người dùng cùng lúc (2 máy sửa cùng booking → báo "vừa được người khác cập nhật"), đã có từ Phase 1, sẽ test lại trên toàn app.

### Câu hỏi Phase 5
1. Báo cáo doanh thu / lãi chỉ cho **người được xem giá mua** (đề xuất, giống 3A)?
2. Báo cáo theo **ngày booking** hay **ngày giao hàng** của xe? (đề xuất: **ngày giao hàng**, xe chưa giao tính theo ngày booking)
3. Quản trị có được đổi vai trò người khác thành Quản trị không, hay **chỉ chủ** (đề xuất)?
4. Logo trên bản in báo giá: làm trong 5C (**có**)?

Ước tính: 5A nửa buổi · 5B 1 buổi · 5C nửa buổi. Migration: 1 file (hàm báo cáo, khoá thành viên, logo), có rollback + test.

---

## Kế hoạch đưa lên Production (một lần, sau khi anh nghiệm thu hết trên DEV)

### Chuẩn bị (anh quyết định)
- **Supabase**: gói Free chỉ cho 2 dự án đang chạy; anh đang có HUESA SMART FARM + logistics-assistant-dev. Hai cách:
  1. **Nâng tổ chức "Logistics Assistant" lên Pro** (từ 25 USD/tháng, đã gồm 10 USD tiền máy chủ cho 1 máy Micro): sao lưu tự động hằng ngày giữ 7 ngày, không bị tạm dừng. (**đề xuất** cho dữ liệu thật)
  2. Giữ Free: tạm dừng DEV khi tạo Production. Free không có sao lưu tự động và tự tạm dừng sau 1 tuần không dùng → rủi ro cho dữ liệu thật.
  (Giá theo trang https://supabase.com/pricing, xem ngày 19/12/2026.)
- **Nơi chạy app (web)**: **Cloudflare Pages** (miễn phí, nhanh ở VN), tên miền dạng `ten-app.pages.dev` hoặc tên miền riêng của anh.

### Các bước (em soạn sẵn hướng dẫn, anh làm theo, giống lúc làm DEV)
1. Tạo project Supabase **logistics-assistant-prod** (Singapore), mật khẩu database mới, **không dán vào chat**.
2. Chạy lần lượt toàn bộ migration 0001 → 0013 (+ Phase 4, 5), sau mỗi nhóm chạy file kiểm tra (đã có sẵn cho từng migration).
3. Tắt đăng ký tự do, tạo tài khoản anh (chủ) + nhân viên thật; tạo tổ chức thật (không có "[TEST]").
4. Tạo Cloudflare Pages nối GitHub nhánh **main**, điền 2 biến VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY của Production (khoá anon là khoá công khai, vẫn **không dán vào chat**).
5. Gộp brotex-wip vào main (anh OK) → Cloudflare tự đưa app lên.
6. Kiểm tra trên Production: đăng nhập, tạo 1 booking thử rồi huỷ, xuất Excel, in báo giá; điện thoại + laptop.
7. (Tuỳ chọn) Nhập dữ liệu thật ban đầu (khách, NVT, địa điểm, tài xế) từ file Excel của anh bằng chức năng khôi phục / nhập ở Phase 4.
8. Đặt lịch **sao lưu hằng tuần** (file Excel từ app + pg_dump), ghi vào hướng dẫn vận hành.

### Câu hỏi Production
1. Supabase Production: **nâng Pro** (đề xuất) hay giữ Free?
2. Tên miền: dùng **`*.pages.dev` miễn phí** trước (đề xuất) hay có tên miền riêng?
3. Dữ liệu ban đầu: anh có sẵn danh sách khách / NVT / tài xế dạng Excel để nhập luôn không?
4. Sau khi lên Production, DEV giữ lại để thử tính năng mới (**đề xuất**) hay xoá?

Ước tính: nửa buổi làm cùng anh (phần lớn là anh bấm theo hướng dẫn).
