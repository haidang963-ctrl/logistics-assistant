# BẮT ĐẦU PHIÊN MỚI (Claude Duet hoặc phiên khác) – đọc file này TRƯỚC, đọc file khác chỉ khi cần

Cập nhật 19/12/2026 22:30 giờ VN. Repo haidang963-ctrl/logistics-assistant, **nhánh brotex-wip là bản mới nhất** (main dừng ở PR #1, chưa có Phase 3).

## Luật bắt buộc (Dang)
- Trả lời **tiếng Việt**, ngắn, từng bước cụ thể. Ngày giờ DD/MM/YYYY HH:mm giờ VN.
- Mỗi phase: đề xuất → **chờ Dang duyệt** → code + test → hướng dẫn chạy DEV → Dang thử → phase sau.
- Database: mỗi thay đổi là 1 migration mới trong supabase/migrations + file rollback + test (supabase/tests). Không sửa migration đã chạy.
- **Claude không vào được Supabase.** Dang tự dán SQL (nút "Copy raw file" trên GitHub → SQL Editor → Run), sao lưu pg_dump trước (lưu vào C:\Users\LENOVO).
- DEV = project logistics-assistant-dev, Ref **fzpkpozzdpblzjasgrlk**. **Không đụng Production khi chưa được duyệt. Không bao giờ đụng project HUESA SMART FARM.**
- Không nhận / không nhắc lại mật khẩu, khoá trong chat; hướng dẫn luôn ghi `<mật-khẩu>`.
- Giá mua / lãi / ghi chú nội bộ không bao giờ có trong file gửi khách. Dữ liệu thử ghi "[TEST]".

## Trạng thái
- DEV đã chạy migration 0001–0009. **Chưa chạy 0010–0013**: hướng dẫn docs/PHASE3-NGHIEM-THU-DEV.md (0010 tài xế CCCD/GPLX + liên hệ khách; 0011 giá NVT; 0012 báo giá khách; 0013 giá theo xe).
- Code xong (local, test đạt): Phase 1, 2A, Brotex Gói 1+2, Excel Brotex lấy/giao hàng, Phase 3 (3A/3B/3C).
- **Chờ Dang duyệt** (chưa code): Phase 2B docs/PHASE2B-DE-XUAT.md; Phase 4, Phase 5, kế hoạch Production docs/DE-XUAT-PHASE4-5-PRODUCTION.md.
- Việc treo: Dang đổi mật khẩu database DEV (đã lộ trong chat); quyết định tiền cược cont; Excel Brotex lấy hàng có bỏ cont đã đóng xong không.
- Chi tiết lịch sử (chỉ đọc khi cần): docs/BROTEX-BAN-GIAO.md, docs/ROADMAP.md.

## Máy Dang
- Code: D:\AGENT AI\Logistics Assistant\brotex-wip-1912\logistics-assistant-brotex-wip (cập nhật = tải ZIP nhánh brotex-wip, giải nén đè, giữ file .env.development.local). Chạy: PowerShell → cd vào thư mục → `npm.cmd run dev` → http://localhost:5173.
- pg_dump: "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe", host aws-1-ap-southeast-1.pooler.supabase.com:5432, user postgres.fzpkpozzdpblzjasgrlk.

## Kiểm tra trước khi đẩy code (nếu phiên mới có máy chạy được)
`npm test`, `npm run build`, `npm run lint`; DB: `bash supabase/tests/run_db_tests.sh` (cần PostgreSQL local); e2e: `npm run test:e2e` (cần PostgREST + vite e2e, xem e2e/vite.e2e.config.ts). Không có máy thì chỉ sửa nhỏ, ghi rõ "chưa chạy test".

## Việc tiếp theo
1. Hỏi Dang kết quả duyệt Phase 2B / 4 / 5 / Production (trả lời các câu hỏi trong 2 file đề xuất).
2. Hướng dẫn Dang chạy 0010–0013 trên DEV và thử Phase 3; sửa theo góp ý.
3. Làm phase đã duyệt, theo thứ tự 2B → 4 → 5, cuối cùng đưa lên Production một lần (Dang duyệt từng bước).
