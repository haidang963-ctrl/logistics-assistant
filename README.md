# Logistics Assistant

Ứng dụng web quản lý booking vận tải: đơn giản, rõ ràng, nhanh và an toàn dữ liệu.
Chạy trên laptop Windows, máy tính bảng và điện thoại; cài được lên màn hình chính (PWA).

**Công nghệ:** React + TypeScript + Vite · Supabase (PostgreSQL, Auth) · Cloudflare Pages · ExcelJS (Phase 4)

## Roadmap (thống nhất ngày 17/12/2026, chi tiết: [docs/ROADMAP.md](docs/ROADMAP.md))

| Phase | Nội dung | Trạng thái |
|---|---|---|
| 0 | Nền tảng: schema, RLS theo tổ chức, đăng nhập, khung app | Xong (gộp vào Phase 1) |
| 1 | Booking và Điều xe: nhiều xe/container, trạng thái từng xe, điều xe, tìm kiếm, lịch sử, đồng bộ, responsive | **Đã nghiệm thu** |
| 2 | Lịch và Nhắc việc | 2A (nhắc việc + thông báo trong app) xong trên local, chờ nghiệm thu trên DEV ([hướng dẫn](docs/PHASE2A-NGHIEM-THU-DEV.md)); 2B: [đề xuất chờ duyệt](docs/PHASE2B-DE-XUAT.md). [docs/PHASE2-NHAC-VIEC.md](docs/PHASE2-NHAC-VIEC.md) |
| 3 | Báo giá nhà vận tải và khách hàng | Chưa làm (đã có bảng trong DB) |
| 4 | Xuất Excel, nhập Excel/khôi phục, mẫu Excel khách hàng | Chưa làm |
| 5 | Báo cáo, phân quyền nhân viên, hoàn thiện quản trị | Chưa làm |

## Cấu trúc

```
supabase/migrations/   SQL migration (chạy theo thứ tự tên file)
supabase/rollback/     SQL rollback tương ứng từng migration
supabase/tests/        Test DB (chỉ chạy trên PostgreSQL thử, KHÔNG chạy trên Supabase thật)
src/lib/               Kết nối Supabase, kiểu dữ liệu DB, logic booking, giờ Việt Nam
src/pages/             Tổng quan, Booking, Điều xe, Báo giá, Dữ liệu & Sao lưu
e2e/                   Test end-to-end chạy app thật trên Chrome với DB local
```

## Thiết lập lần đầu

### 1. Supabase (làm 2 lần: 1 dự án **dev**, 1 dự án **prod**)

1. Tạo dự án tại <https://supabase.com> (Region: Singapore).
2. **SQL Editor**: chạy lần lượt `supabase/migrations/20261217000001_foundation.sql` rồi `..._000002_booking_save.sql`.
3. **Authentication → Sign In / Providers**: tắt **Allow new users to sign up** (không cho tự đăng ký).
4. **Authentication → Users → Add user**: tạo tài khoản của bạn (email + mật khẩu, tick *Auto confirm*).
5. **SQL Editor**: tạo tổ chức và gán bạn làm chủ sở hữu:
   ```sql
   select public.bootstrap_organization('Tên công ty', 'email-cua-ban@example.com');
   ```
6. **Project Settings → API**: lấy **Project URL** và khoá **anon public**.

### 2. Chạy trên máy (tuỳ chọn)

```bash
npm install
cp .env.example .env.development.local   # điền URL + anon key của dự án DEV
npm run dev
```

### 3. Cloudflare Pages

1. Cloudflare → Workers & Pages → Create → Pages → Connect to Git → chọn repo này.
2. Build command `npm run build`, output `dist`.
3. Environment variables:
   - **Production:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (dự án PROD), `VITE_APP_ENV=production`
   - **Preview:** URL + key của dự án DEV, `VITE_APP_ENV=staging`
4. Deploy. App chạy qua HTTPS tại `https://<tên>.pages.dev`.

## Kiểm tra

```bash
npm run typecheck   # kiểm tra kiểu TypeScript
npm test            # unit test
npm run build       # build production
```
Test cơ sở dữ liệu và end-to-end: xem `supabase/tests/` và `e2e/README.md` (`npm run test:e2e` chạy smoke, polish, phase1-final, responsive).

## Bảo mật

- Trình duyệt chỉ dùng khoá **anon**. Không bao giờ đưa khoá `service_role` vào frontend hoặc repo.
- Mọi bảng đều bật Row Level Security: chỉ thành viên của tổ chức mới thấy dữ liệu của tổ chức đó.
- Vai trò: `owner`/`admin` (toàn quyền, sau này gồm sao lưu/khôi phục), `staff` (sửa dữ liệu), `viewer` (chỉ xem).
- Lịch sử thay đổi (`audit_logs`) do trigger trong DB ghi, người dùng không sửa/xoá được.

## Độ tin cậy dữ liệu

- Booking và các xe/container được lưu trong **một giao dịch** (`save_booking`): lưu hết hoặc không lưu gì.
- Chỉ báo "Đã lưu" sau khi máy chủ xác nhận. Nút lưu bị khoá khi đang lưu và khi mất mạng.
- Khoá lạc quan: nếu người khác đã sửa booking trong lúc bạn đang sửa, lần lưu của bạn bị từ chối, không ghi đè.
- Cảnh báo khi rời trang mà còn thay đổi chưa lưu.

## Trạng thái booking và trạng thái từng xe

- **Trạng thái xe/container**: tình trạng thực tế của từng xe. Mỗi xe cập nhật riêng (Điều xe → Cập nhật, nút Cập nhật trên từng xe ở trang chi tiết, hoặc form booking). Cập nhật một xe **không bao giờ** đổi xe khác.
- **Trạng thái booking**: trạng thái chung của đơn hàng, do nhân viên đặt (nút Đổi trạng thái hoặc form). **Không tự đổi** khi xe thay đổi, và đổi trạng thái booking cũng không đổi trạng thái xe.
- **Tiến độ xe** (chỉ hiển thị, không lưu): bỏ qua xe đã huỷ; booking chỉ được coi là "đã giao" khi mọi xe còn hoạt động đã giao. Hiện dạng "2/3 xe đã giao" ở trang chi tiết và danh sách.
- Khi hai trạng thái lệch nhau (ví dụ booking Hoàn tất nhưng còn xe đang chạy, hoặc mọi xe đã giao mà booking chưa cập nhật), trang chi tiết hiện giải thích và nút "Đặt booking: …". Chỉ đổi khi người dùng bấm nút.
- Trang Điều xe hiện và lọc theo **trạng thái xe**; booking chưa có xe hiện trạng thái booking.

## Rollback migration

Mỗi migration có file rollback trong `supabase/rollback/`. Rollback của migration 0001 **xoá toàn bộ dữ liệu**,
chỉ dùng cho dự án mới/dev, và phải xuất sao lưu trước.
