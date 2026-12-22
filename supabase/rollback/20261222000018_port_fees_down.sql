-- Rollback of 20261222000018_port_fees.sql
-- CẢNH BÁO: xoá toàn bộ dữ liệu Phí cảng & cược. Sao lưu trước (pg_dump hoặc file Excel sao lưu, sheet "Phí cảng & cược").
-- Lịch sử thay đổi (audit_logs, table_name = 'port_fees') được giữ lại.
begin;
drop table if exists public.port_fees;
drop function if exists public.port_fees_before_write();
commit;
