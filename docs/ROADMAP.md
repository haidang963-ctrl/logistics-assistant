# Roadmap Logistics Assistant

Thống nhất với chủ dự án ngày 17/12/2026. Đây là cách đánh số phase **duy nhất** dùng trong code, tài liệu và báo cáo.
Spec v1.1 gốc đánh số khác (Phase 2 = xuất Excel, Phase 3 = khôi phục, Phase 4 = báo giá/nhắc việc); cách đánh số đó **không còn dùng**.

| Phase | Nội dung | Trạng thái |
|---|---|---|
| 1 | **Booking và Điều xe**: booking, khách hàng, nhiều xe/container trong một booking, trạng thái từng xe độc lập với booking, điều xe, tìm kiếm, lọc, lịch sử, đồng bộ điện thoại/laptop, responsive. (Gồm cả nền tảng Phase 0: schema, RLS, đăng nhập.) | Đã nghiệm thu 17/12/2026 |
| 2 | **Lịch và Nhắc việc**. 2A: database, quản lý nhắc việc (9 loại, Deadline và Reminder time, Chưa hoàn thành / Đã hoàn thành / Đã huỷ, quá hạn tự tính), hộp thông báo trong app. 2B: lịch ngày/tuần/tháng, thông báo trình duyệt. Push khi app đóng: giai đoạn sau. | Thiết kế đã duyệt (7ae6847). 2A đã làm xong trên local, chờ Dang chạy migration 0003 trên DEV và nghiệm thu ([PHASE2A-NGHIEM-THU-DEV.md](PHASE2A-NGHIEM-THU-DEV.md)). 2B: đề xuất chờ duyệt ([PHASE2B-DE-XUAT.md](PHASE2B-DE-XUAT.md)). ([PHASE2-NHAC-VIEC.md](PHASE2-NHAC-VIEC.md)) |
| 3 | **Báo giá** nhà vận tải (giá mua) và khách hàng (giá bán), lưu lịch sử giá. | Dang duyệt 19/12. 3A (giá NVT, Tra giá, quyền xem giá mua) + 3B (phiếu báo giá khách, In/PDF, Excel) + 3C (giá bán/giá mua theo xe, gợi ý giá trong booking) xong trên local, chờ chạy 0011–0013 trên DEV ([PHASE3-NGHIEM-THU-DEV.md](PHASE3-NGHIEM-THU-DEV.md)). ([PHASE3-BAO-GIA-DE-XUAT.md](PHASE3-BAO-GIA-DE-XUAT.md)) |
| 4 | **Excel**: xuất sao lưu đầy đủ (11 sheet), xuất chọn lọc, nhập/khôi phục (Toàn bộ / Gộp) có kiểm tra, xem trước, sao lưu trước khi khôi phục, rollback; quản lý mẫu Excel khách hàng. Ngày giờ trong file: DD/MM/YYYY HH:mm giờ Việt Nam. Không bao giờ xuất giá mua, lợi nhuận, ghi chú nội bộ trong file gửi khách. | Đề xuất chờ duyệt ([DE-XUAT-PHASE4-5-PRODUCTION.md](DE-XUAT-PHASE4-5-PRODUCTION.md)) |
| 5 | **Báo cáo, phân quyền nhân viên, hoàn thiện quản trị**: quản lý thành viên và vai trò, báo cáo, kiểm tra nhiều người dùng. | Đề xuất chờ duyệt ([DE-XUAT-PHASE4-5-PRODUCTION.md](DE-XUAT-PHASE4-5-PRODUCTION.md)) |

## Quy tắc chung cho mọi phase

- Làm từng phase: rà soát → đề xuất thiết kế → **chờ duyệt** → làm từng chức năng → test → báo cáo → nghiệm thu → phase sau.
- Không sửa phần đã nghiệm thu nếu không có lý do kỹ thuật rõ ràng.
- Thay đổi database: migration riêng, có file rollback, có test; không chạy trên production khi chưa được đồng ý; không sửa/xoá dữ liệu cũ.
- Lưu giờ UTC, hiển thị giờ Việt Nam (DD/MM/YYYY, HH:mm 24h), không phụ thuộc ngôn ngữ trình duyệt.
- Dữ liệu thử chỉ ở DB local và dự án Supabase **dev**, luôn được đánh dấu (tổ chức "Công ty Test", tiêu đề bắt đầu bằng `[TEST]`).
- Không AI/OCR hoặc tính năng phức tạp ngoài phạm vi khi chưa được duyệt. Ưu tiên ổn định, dễ dùng, chi phí thấp.
