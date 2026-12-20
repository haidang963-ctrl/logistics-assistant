# Giao diện phương án C – Hybrid: đề xuất (chờ Dang duyệt, CHƯA code)

Viết 20/12/2026 10:00 giờ VN, theo yêu cầu của Dang lúc 09:49.
Một app duy nhất (responsive), dùng chung nghiệp vụ, dữ liệu, API. **Không đổi database, migration, API, RLS, nghiệp vụ; không thêm chức năng mới.**
Các sửa hôm nay (chuông, bảng báo cáo thẳng cột, khung tài khoản) giữ nguyên.

## 1. Hiện trạng (kiểm tra trên nhánh brotex-wip)

| Phần | Hiện có |
|---|---|
| Khung app | 1 file `Layout.tsx`. Laptop (>760px): sidebar trái 232px, thu còn 68px khi ≤1100px. Điện thoại (≤760px): thanh trên + thanh dưới 5 ô (Tổng quan, Booking, Điều xe, Báo giá, Thêm). |
| Màu, chữ, khoảng cách | Đã có biến thiết kế (navy, blue, xám, 12–20px) ở đầu `index.css`; nhưng file CSS 823 dòng, phần mỗi phase thêm nối đuôi, vài kiểu trùng nhau (2 kiểu tab `.tabs` / `.r-tabs`, segmented, chips). |
| Màn dữ liệu | **Có bảng (laptop) + thẻ (điện thoại):** Booking, Điều xe, Nhắc việc. **Chỉ có bảng** (điện thoại phải kéo ngang): Báo giá khách hàng, Giá NVT / Tra giá, Báo cáo, Nhật ký. **Chỉ có danh sách** (laptop cũng là danh sách): Khách hàng / NVT / Địa điểm / Loại xe / Tài xế, Thành viên. |
| Tìm / lọc / sắp xếp | Tìm + 4–6 ô chọn xếp hàng ngang; trên điện thoại các ô xếp chồng, chiếm gần hết màn hình. **Chưa có sắp xếp theo cột.** Booking tải 200 dòng / trang từ máy chủ. |
| Form | Section gấp mở, thanh Lưu dính đáy, ô nhập 16px (iPhone không tự phóng to), che bàn phím đã xử lý. |
| Hộp thoại | Một kiểu `Dialog` (điện thoại hiện như tấm trượt từ dưới lên). |

Kết luận: nền đã đúng hướng Hybrid; việc cần làm là **thống nhất** (một kiểu bảng, một kiểu bộ lọc, một kiểu thẻ) và **đánh bóng**, không phải viết lại.

## 2. Layout đề xuất

### 2.1 Desktop (Professional Logistics + Modern Minimal)
```
┌──────────────┬──────────────────────────────────────────────────────┐
│ ▣ Logistics   │ Booking                         [🔔 2] [+ Booking mới]│  ← thanh tiêu đề trang (dính trên)
│   Assistant   ├──────────────────────────────────────────────────────┤
│ VẬN HÀNH      │ [🔍 Tìm mã, khách, cont…] [Trạng thái▾][Khách▾][Ngày▾] │  ← thanh lọc: 3 lọc chính
│  Tổng quan    │  [Lọc thêm (2)]   Khách: ABC ✕  Đã giao ✕   Xoá lọc   │     + chip lọc đang bật
│  Booking      ├──────────────────────────────────────────────────────┤
│  Điều xe      │ Mã ▲ │ Ngày │ Khách │ Tuyến │ Xe │ NVT │ Trạng thái │  ← bảng: tiêu đề dính, bấm để sắp xếp
│  Lịch         │ ─────┼──────┼───────┼───────┼────┼─────┼─────────── │     số canh phải, badge trạng thái
│  Nhắc việc ③  │ …                                                     │
│ THƯƠNG MẠI    │ 200 / 1.240 booking                     [Xem thêm]    │
│  Báo giá      │                                                       │
│  Báo cáo      │                                                       │
│ HỆ THỐNG      │                                                       │
│  Dữ liệu      │                                                       │
│  Quản trị     │                                                       │
│ ───────────── │                                                       │
│ Công ty Test  │                                                       │
│ email · vai trò                                                       │
└──────────────┴──────────────────────────────────────────────────────┘
```
- **Sidebar** chia 3 nhóm (Vận hành / Thương mại / Hệ thống), số việc quá hạn cạnh Nhắc việc như hiện nay.
- **Thanh tiêu đề trang** (mới về hình thức, không phải chức năng): tên trang, chuông, nút chính của trang. Chuông chuyển từ sidebar lên đây, giống vị trí trên điện thoại.
- **Mẫu trang dữ liệu** dùng chung: Tiêu đề → Thanh lọc → Bảng → Xem thêm. Áp cho Booking, Điều xe, Nhắc việc, Báo giá KH, Giá NVT, Danh mục, Tài xế, Thành viên, Nhật ký.
- **Bảng** một kiểu: tiêu đề dính khi cuộn, bấm tiêu đề để sắp xếp (▲▼), dòng gọn, số canh phải, badge trạng thái cùng màu toàn app, bấm dòng mở chi tiết như hiện nay.
- **Tổng quan**: hàng số liệu (KPI) trên cùng, dưới là 2 cột thẻ (Việc gấp, Hôm nay / 7 ngày, Brotex), nội dung giữ như hiện tại, chỉ sắp lại cho thoáng.
- Màu: nền xám rất nhạt, thẻ trắng, viền mảnh, navy cho khung, xanh dương cho nút chính; đỏ chỉ dùng cho quá hạn / lỗi; cam cho cảnh báo.

### 2.2 Mobile (iPhone, kể cả màn lớn ~430px)
```
┌──────────────────────────┐
│ Booking            🔔 2   │  ← thanh trên: tên trang + chuông
├──────────────────────────┤
│ [🔍 Tìm…        ] [Lọc ②] │  ← dính trên khi cuộn
│ Khách: ABC ✕  Đã giao ✕   │
├──────────────────────────┤
│ ┌──────────────────────┐ │
│ │BK-2612-0043  Đã giao │ │  ← thẻ: tối đa 3 dòng, badge
│ │ABC · Cát Lái → VSIP  │ │
│ │2×40HC · 21/12 08:00  │ │
│ └──────────────────────┘ │
│            …             │
│                    (＋)   │  ← nút nổi tạo mới
├──────────────────────────┤
│ 🏠   📋   🚚   ⏰   ⋯    │  ← thanh dưới 5 ô
└──────────────────────────┘
```
- **Thanh dưới 5 ô**, vùng chạm ≥ 48px, tránh "tai thỏ" / thanh home (safe-area) như hiện nay.
- **Thẻ** một kiểu cho mọi danh sách: dòng 1 mã + trạng thái, dòng 2 khách/tuyến, dòng 3 thời gian/số xe; 1 thao tác nhanh nếu có (vd. ✓ hoàn thành nhắc việc).
- **Bộ lọc**: nút "Lọc (số đang bật)" mở tấm trượt từ dưới lên chứa tất cả ô lọc + nút "Áp dụng" to ở đáy; chip lọc đang bật hiện ngay dưới ô tìm.
- **Màn chỉ có bảng** (Báo giá KH, Giá NVT, Nhật ký, Danh mục) có thêm dạng thẻ trên điện thoại; Báo cáo giữ bảng thẳng cột, kéo ngang.
- **Form**: giữ thanh Lưu dính đáy, ô nhập 16px; tăng khoảng cách giữa ô, nhãn rõ hơn, các section gấp mở; ngày giờ giữ cách nhập DD/MM/YYYY HH:mm hiện tại (đã chạy ổn, không đổi).

## 3. Component cần chỉnh / gom lại

| # | Component | Việc | Ảnh hưởng nghiệp vụ |
|---|---|---|---|
| 1 | Biến thiết kế + tách `index.css` thành tokens / layout / components / pages | Gom kiểu trùng, giữ tên class đang dùng | Không |
| 2 | `Layout` (AppShell) | Sidebar 3 nhóm, thanh tiêu đề trang (chuông + nút chính), thanh dưới | Không |
| 3 | `PageHeader` | Dùng làm thanh tiêu đề dính, chỗ cho nút chính | Không |
| 4 | **`FilterBar` (mới, gom code cũ)** | Laptop: tìm + 3 lọc chính + "Lọc thêm" + chip; Điện thoại: nút Lọc mở tấm trượt | Không (cùng tham số lọc, cùng URL) |
| 5 | **`DataTable` (mới, gom code cũ)** | Bảng chung: tiêu đề dính, sắp xếp cột, canh số, trạng thái trống / đang tải | Không |
| 6 | **`CardList` / thẻ thực thể** | Một kiểu thẻ cho booking, xe, nhắc việc, báo giá, giá NVT, danh mục | Không |
| 7 | `StatusBadge`, `kind-tag`, `rb-*` | Một bảng màu trạng thái cho toàn app | Không |
| 8 | `Tabs` / `Segmented` / chips | Gom 3 kiểu tab về 1 | Không |
| 9 | `Dialog` / tấm trượt | Giữ 1 component, chỉnh khoảng cách, nút đáy dễ chạm | Không |
| 10 | `Field`, ô ngày giờ, thanh Lưu | Khoảng cách, nhãn, chữ lỗi | Không |
| 11 | KPI / thẻ số liệu | Dùng chung cho Tổng quan, Báo cáo, Tra giá | Không |

Trang áp dụng: Tổng quan, Booking (danh sách / chi tiết / form), Điều xe, Lịch, Nhắc việc, Báo giá KH, Giá NVT / Tra giá, Báo cáo, Dữ liệu & Sao lưu, Quản trị, Đăng nhập.
Không đụng: `src/lib/*` (dữ liệu, nghiệp vụ), `supabase/*`, bản in báo giá, file Excel.

## 4. Kế hoạch từng bước (mỗi bước: code → test tự động + build → anh xem trên DEV → bước sau)

| Bước | Nội dung | Credit (đoán) |
|---|---|---|
| U1 | Biến thiết kế + tách CSS + AppShell (sidebar 3 nhóm, thanh tiêu đề, thanh dưới) | 6–10 USD |
| U2 | `DataTable` + `FilterBar`/tấm lọc; áp cho **Booking** và **Điều xe** | 8–12 USD |
| U3 | Áp cho Nhắc việc, Báo giá KH, Giá NVT, Danh mục + Tài xế (bảng trên laptop), Quản trị | 8–12 USD |
| U4 | Thẻ điện thoại cho các màn chỉ có bảng + đánh bóng form Booking / Nhắc việc cho iPhone | 6–10 USD |
| U5 | Tổng quan, Báo cáo, Lịch; rà lần cuối 390 / 430 / 768 / 1366 / 1920px | 5–8 USD |

Tổng khoảng 33–52 USD (đoán), chia được qua nhiều ngày. Sau mỗi bước em gửi danh sách 3–5 chỗ cần anh nhìn.
**Giới hạn:** máy ảo của em không có trình duyệt nên không chụp màn hình được; mỗi bước anh xem bằng mắt trên DEV (hoặc chạy bộ test giao diện `npm run test:e2e` trên máy có Chrome).

## 5. Cần anh quyết định
1. **Thanh dưới điện thoại** (5 ô): đề xuất **Tổng quan · Booking · Điều xe · Nhắc việc · Thêm** (Báo giá, Lịch, Báo cáo, Dữ liệu, Quản trị vào "Thêm"), vì nhắc việc dùng hằng ngày; hiện tại ô thứ 4 là Báo giá.
2. **Sắp xếp cột**: đề xuất Booking sắp xếp ở máy chủ theo cột có sẵn (đúng cả khi nhiều trang), các bảng khác sắp xếp trên dữ liệu đang hiện. Không đổi database / API.
3. **Bộ lọc trên laptop**: đề xuất **3 lọc chính + "Lọc thêm"** (gọn), thay vì hiện hết 6 ô như bây giờ.
4. **Thứ tự**: đề xuất làm **U1 trước rồi dừng cho anh xem**, đồng ý mới làm U2…U5.
