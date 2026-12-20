# Đưa Logistics Assistant lên Production (một lần)

Viết 20/12/2026 07:40 giờ VN. **Chỉ làm khi anh đã thử xong 2B, Phase 4, Phase 5 trên DEV và duyệt.**
Theo lựa chọn của anh (19/12): Supabase **Free**, web miễn phí **\*.pages.dev** (Cloudflare Pages), không nhập Excel ban đầu (nhập tay), giữ DEV nhưng **tạm dừng** trước khi tạo Production.
Mỗi bước làm xong mới sang bước sau. Không dán mật khẩu / khoá vào chat. Không đụng project **HUESA SMART FARM**.

## A. Chuẩn bị
**A1. Sao lưu DEV lần cuối.** PowerShell (thay `<mật-khẩu>` bằng mật khẩu database DEV):
```powershell
cd C:\Users\LENOVO
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" "postgresql://postgres.fzpkpozzdpblzjasgrlk:<mật-khẩu>@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres" `
  --schema=public --format=custom --no-owner --file="C:\Users\LENOVO\la_dev_truoc_production.dump"
```
File phải lớn hơn 0 KB. Thêm một file Excel: trong app DEV → Dữ liệu & Sao lưu → **Tải file sao lưu**.

**A2. Tạm dừng DEV.** Supabase → mở project **logistics-assistant-dev** (Ref `fzpkpozzdpblzjasgrlk`) → **Project Settings → General → Pause project**. Dữ liệu được giữ; muốn dùng lại thì bấm Restore. (Gói Free cho 2 project đang chạy: HUESA + Production.)

**A3. Gộp code vào nhánh main.** Nhắn em "tạo PR lên main": em tạo Pull Request brotex-wip → main trên GitHub, anh mở link và bấm **Merge**. Sau bước này các link file trong hướng dẫn này mở được.

## B. Tạo Supabase Production
**B1.** Supabase → **New project** → tổ chức **Logistics Assistant** → tên **logistics-assistant-prod** → vùng **Singapore** → đặt mật khẩu database mới (lưu vào chỗ an toàn của anh) → Create. Chờ vài phút cho xong.

**B2. Ghi lại Ref mới.** Thanh địa chỉ có dạng `supabase.com/dashboard/project/<ref-production>`. Từ đây mọi bước SQL phải làm ở project này; kiểm tra góc trên trái là **logistics-assistant-prod**.

**B3. Chạy toàn bộ database một lần.** SQL Editor → New query → dán file [all_migrations_0001_0015.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/main/supabase/production/all_migrations_0001_0015.sql) (nút **Copy raw file**) → **Run** → `Success. No rows returned`.
Nếu báo lỗi: chụp ảnh lỗi gửi em, không chạy lại nửa chừng (database mới có thể xoá project tạo lại).

**B4. Kiểm tra.** Dán [prod_check_all.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/main/supabase/acceptance/prod_check_all.sql) → Run → mục 1–6 đều **PASS** (mục 7 "chưa có" là đúng ở bước này).

## C. Tài khoản và tổ chức thật
**C1. Tắt đăng ký tự do.** Authentication → **Sign In / Providers** (tên mục có thể là "Providers" / "Auth settings") → tắt **Allow new users to sign up** → Save.

**C2. Địa chỉ app cho email mời / quên mật khẩu.** Làm sau bước D2 khi đã có địa chỉ `https://<tên>.pages.dev`: Authentication → **URL Configuration** → **Site URL** = địa chỉ đó; thêm cùng địa chỉ vào **Redirect URLs** → Save.

**C3. Tạo tài khoản chủ (anh).** Authentication → Users → **Add user → Create new user** → email của anh + mật khẩu → tick **Auto Confirm User** → Create.

**C4. Tạo tổ chức thật.** SQL Editor, thay tên công ty và email ở C3:
```sql
select public.bootstrap_organization('Tên công ty thật', 'email-cua-anh@...');
```
Chạy lại [prod_check_all.sql](https://github.com/haidang963-ctrl/logistics-assistant/blob/main/supabase/acceptance/prod_check_all.sql): mục 7 hiện email của anh.

## D. Đưa web lên Cloudflare Pages
**D1. Lấy địa chỉ + khoá công khai.** Supabase Production → **Project Settings → API** (hoặc "Data API" / "API Keys"): chép **Project URL** và khoá **anon public**. Không dùng khoá **service_role**. Không dán vào chat.

**D2. Tạo trang.** dash.cloudflare.com → **Workers & Pages → Create → Pages → Connect to Git** → chọn repo **logistics-assistant** → Production branch **main** → cấu hình:
- Framework preset: **Vite** (hoặc None)
- Build command: `npm run build`
- Build output directory: `dist`
- Environment variables (Production): `VITE_SUPABASE_URL` = Project URL · `VITE_SUPABASE_ANON_KEY` = khoá anon · `VITE_APP_ENV` = `production` · `NODE_VERSION` = `22`

→ **Save and Deploy**. Xong sẽ có địa chỉ `https://<tên>.pages.dev`. Quay lại làm bước **C2**.

**D3. Lần sau cập nhật app:** code mới gộp vào **main** → Cloudflare tự đưa lên (vài phút). Database chỉ đổi khi có migration mới, em sẽ gửi hướng dẫn riêng.

## E. Kiểm tra trên Production (laptop + điện thoại)
1. Mở `https://<tên>.pages.dev` → đăng nhập tài khoản C3. Góc trên **không** có nhãn "development".
2. Tạo 1 booking thử (ví dụ khách "Thử Production") → lưu → **huỷ** booking đó.
3. Xuất Excel danh sách booking; in 1 báo giá thử (Báo giá → Thông tin in → logo nếu có).
4. Điện thoại: mở cùng địa chỉ → đăng nhập → (iPhone) Chia sẻ → **Thêm vào Màn hình chính** → mở từ biểu tượng → chuông → **Bật thông báo trên máy này** (thử luôn mục 5–7 của 2B).
5. Dữ liệu & Sao lưu → **Tải file sao lưu** → mở được file.

## F. Thêm nhân viên
Authentication → Users → **Invite user** (email) → trong app: Quản trị → Thành viên → nhập email, chọn vai trò → Thêm. Người đó mở email mời → vào app → đặt mật khẩu (app tự hỏi) → lần sau đăng nhập bằng email + mật khẩu. Quên mật khẩu: bấm "Quên mật khẩu?" ở màn đăng nhập.

## G. Sao lưu định kỳ (gói Free không tự sao lưu)
Mỗi tuần (ví dụ sáng thứ Hai):
1. Trong app: Dữ liệu & Sao lưu → **Tải file sao lưu** (tick "Kèm lịch sử thay đổi" mỗi tháng một lần).
2. pg_dump Production (thay `<ref-production>`, `<mật-khẩu>`; host lấy ở Supabase → **Connect** → Session pooler):
```powershell
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" "postgresql://postgres.<ref-production>:<mật-khẩu>@<host-pooler>:5432/postgres" `
  --schema=public --format=custom --no-owner --file="C:\Users\LENOVO\la_prod_$(Get-Date -Format yyyyMMdd).dump"
```
3. Chép 2 file sang Google Drive / ổ ngoài.
Gói Free có thể tự tạm dừng project khi lâu không dùng; dùng app hằng ngày thì không sao, bị dừng thì vào Supabase bấm Restore (dữ liệu còn).

## Nếu cần quay lại
- App lỗi sau khi cập nhật: Cloudflare Pages → Deployments → chọn bản trước → **Rollback**.
- Database: mỗi migration có file trong `supabase/rollback/`; chỉ chạy khi em hướng dẫn.
