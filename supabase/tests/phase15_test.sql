-- Người khác trả + tên phí gõ tay (migration 0024). Throwaway database only.
\set ON_ERROR_STOP 1
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000024a1', 'owner@a.test');
select public.bootstrap_organization('[TEST] Org A', 'owner@a.test');
insert into bookings (org_id, booking_date, transport_type, customer_name) select id, '2026-12-25', 'Import', '[TEST] KH' from organizations;
do $$
declare f port_fees; b bookings; ok boolean := false;
begin
  select * into b from bookings;
  insert into port_fees (org_id, booking_id, paid_on, fee_kind, fee_name, payer, payer_name, amount, collected)
    values (b.org_id, b.id, '2026-12-25', 'other', '  Phí bốc xếp ', 'other', ' MKN ', 572000, true) returning * into f;
  assert f.payer_name = 'MKN' and f.fee_name = 'Phí bốc xếp' and not f.collected, 'lưu tên, cắt khoảng trắng, không có đã thu';
  update port_fees set payer = 'us', fee_kind = 'lift' where id = f.id returning * into f;
  assert f.payer_name is null and f.fee_name is null, 'đổi lựa chọn thì bỏ tên';
  update port_fees set payer = 'us', payer_name = 'X', collected = true where id = f.id returning * into f;
  assert f.payer_name is null and f.collected, 'Mình chi không có tên, vẫn tick được đã thu';
  update port_fees set payer = 'other', payer_name = 'Tài xế Hùng', fee_kind = 'cont_deposit' where id = f.id returning * into f;
  assert f.payer_name = 'Tài xế Hùng' and f.deposit_state = 'holding', 'cược vẫn có trạng thái';
  begin update port_fees set payer = 'ai do' where id = f.id; exception when check_violation then ok := true; end;
  assert ok, 'giá trị lạ bị chặn';
  update port_fees set fee_kind = 'other', fee_name = 'Phí cân', notes = 'cũ' where id = f.id;
end $$;
\echo 'ALL PHASE 15 DATABASE TESTS PASSED'
