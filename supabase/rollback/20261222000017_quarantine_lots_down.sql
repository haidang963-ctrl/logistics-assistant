-- Rollback of 20261222000017_quarantine_lots.sql
-- CẢNH BÁO: xoá toàn bộ dữ liệu trang Kiểm dịch. Sao lưu trước (pg_dump hoặc file Excel sao lưu, sheet "Kiểm dịch").
-- Lịch sử thay đổi (audit_logs, table_name = 'quarantine_lots') được giữ lại.
begin;
drop table if exists public.quarantine_lots;
drop function if exists public.quarantine_lots_before_write();
commit;
