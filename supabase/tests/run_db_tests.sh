#!/usr/bin/env bash
# Runs every database test on throwaway local databases (never on Supabase):
#  1. Phase 1 test on stub + all migrations (proves Phase 2 migration does not change Phase 1 behaviour)
#  2. Phase 2A reminders test
#  3. Migration round trip on existing Phase 1 data: 0001+0002 + data -> 0003 -> rollback -> 0003,
#     checking Phase 1 data is byte-identical at every step and old reminders survive.
# Usage: supabase/tests/run_db_tests.sh   (needs a local PostgreSQL superuser via `sudo -u postgres`)
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL="sudo -u postgres psql -q -v ON_ERROR_STOP=1 -X"
fresh() { sudo -u postgres dropdb --if-exists "$1" >/dev/null 2>&1; sudo -u postgres createdb "$1"; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/rls_and_booking_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "PASSED|ERROR" || true
echo "$OUT" | grep -q "ALL DATABASE TESTS PASSED" || { echo "Phase 1 database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/reminders_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL REMINDER DATABASE TESTS PASSED" || { echo "Reminder database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/brotex_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL BROTEX DATABASE TESTS PASSED" || { echo "Brotex database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/goi2a_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL GOI 2A DATABASE TESTS PASSED" || { echo "Gói 2A database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/goi2d_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL GOI 2D DATABASE TESTS PASSED" || { echo "Gói 2D database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/phase3a_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL PHASE 3A DATABASE TESTS PASSED" || { echo "Phase 3A database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/phase3b_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL PHASE 3B DATABASE TESTS PASSED" || { echo "Phase 3B database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/phase5_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL PHASE 5 DATABASE TESTS PASSED" || { echo "Phase 5 database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/phase4_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL PHASE 4 DATABASE TESTS PASSED" || { echo "Phase 4 database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/phase6_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL PHASE 6 DATABASE TESTS PASSED" || { echo "Phase 6 (0016) database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/phase7_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL PHASE 7 DATABASE TESTS PASSED" || { echo "Phase 7 (0017 Kiểm dịch) database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/phase8_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL PHASE 8 DATABASE TESTS PASSED" || { echo "Phase 8 (0018 Phí cảng & cược) database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/phase9_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL PHASE 9 DATABASE TESTS PASSED" || { echo "Phase 9 (0019 đồng bộ ngày) database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/phase10_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL PHASE 10 DATABASE TESTS PASSED" || { echo "Phase 10 (0020 trạng thái booking) database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/phase11_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL PHASE 11 DATABASE TESTS PASSED" || { echo "Phase 11 (0021 màn hình booking laptop) database test FAILED"; exit 1; }

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/phase12_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL PHASE 12 DATABASE TESTS PASSED" || { echo "Phase 12 (0022 mã shipment) database test FAILED"; exit 1; }
# 0022 -> lùi -> 0022: mã cũ giữ nguyên, số đếm nối tiếp
mk() { echo "set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1'; select public.save_booking((select id from organizations limit 1), '{\"transport_type\":\"Domestic\",\"customer_name\":\"[TEST] MA\"}', '[{}]', '[]');" | $PSQL -d la_dbtest >/dev/null; }
echo "insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test'); select public.bootstrap_organization('[TEST] Org A', 'owner@a.test');" | $PSQL -d la_dbtest >/dev/null
mk; $PSQL -d la_dbtest -f rollback/20261223000022_shipment_code_down.sql >/dev/null; mk
$PSQL -d la_dbtest -f migrations/20261223000022_shipment_code.sql >/dev/null; mk
CODES=$($PSQL -At -d la_dbtest -c "select string_agg(regexp_replace(booking_code, '\d{4}-', '#'), ',' order by created_at) from bookings")
[ "$CODES" = "HD#001,BK-#0002,HD#003" ] || { echo "0022 round trip codes: $CODES"; exit 1; }
$PSQL -At -d la_dbtest -f acceptance/0022_check.sql | grep -q FAIL && { echo "0022_check FAIL"; exit 1; }
echo "✓ 0022 round trip: HD…-001, lùi BK-…-0002, chạy lại HD…-003; 0022_check PASS"

# 0023: đổi mã BK cũ thành HD; chưa có 0022 thì từ chối; chạy 2 lần được; lùi rồi chạy lại ra như cũ
fresh la_dbtest
cat tests/supabase_stub.sql $(ls migrations/*.sql | grep -vE '0000(22|23)_') | $PSQL -d la_dbtest >/dev/null
$PSQL -d la_dbtest >/dev/null <<'SQL'
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000023a1', 'owner@a.test');
select public.bootstrap_organization('[TEST] Org A', 'owner@a.test');
insert into bookings (org_id, booking_code, booking_date, transport_type, customer_name)
  select o.id, c, '2026-12-20', 'Domestic', '[TEST] KH' from organizations o, unnest(array['BK-2612-0001', 'BK-2612-0008', 'BK-2611-1000', 'KH-RIENG-1']) c;
insert into reminders (org_id, title, notes, due_at, assigned_to, created_by) select id, 'Hạn trả rỗng · BK-2612-0008 · Xe 2', 'xem BK-2612-0001 và BK-2611-1000, số ngoài BK-26-1', '2026-12-20 10:00+07',
  '00000000-0000-0000-0000-0000000023a1', '00000000-0000-0000-0000-0000000023a1' from organizations;
delete from notifications;
insert into notifications (org_id, user_id, reminder_id, kind, trigger_at, title, body) select org_id, assigned_to, id, 'overdue', now(), 'Quá hạn: BK-2612-0008', 'BK-2612-0008 · KH' from reminders;
alter table reminders disable trigger user;
update reminders set status = 'done', completed_at = '2026-12-20 10:00+07';
alter table reminders enable trigger user;
SQL
M23=migrations/20261223000023_old_codes_to_hd.sql
$PSQL -d la_dbtest -f $M23 >/dev/null 2>&1 && { echo "0023 must refuse before 0022"; exit 1; }
$PSQL -d la_dbtest -f migrations/20261223000022_shipment_code.sql >/dev/null
$PSQL -d la_dbtest -f $M23 >/dev/null; $PSQL -d la_dbtest -f $M23 >/dev/null
OUT=$($PSQL -d la_dbtest -f tests/phase13_test.sql 2>&1 || true); echo "$OUT" | grep -E "PASSED|ERROR"
echo "$OUT" | grep -q "ALL PHASE 13 DATABASE TESTS PASSED" || { echo "Phase 13 (0023 đổi mã cũ) FAILED"; exit 1; }
$PSQL -At -d la_dbtest -f acceptance/0023_check.sql | grep -q FAIL && { echo "0023_check FAIL"; exit 1; }
OUT=$($PSQL -d la_dbtest -f tests/phase14_test.sql 2>&1 || true); echo "$OUT" | grep -E "PASSED|ERROR"
echo "$OUT" | grep -q "ALL DELETE SHIPMENT DATABASE TESTS PASSED" || { echo "Phase 14 (xoá shipment đã huỷ) FAILED"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261223000023_old_codes_to_hd_down.sql >/dev/null
CODES=$($PSQL -At -d la_dbtest -c "select string_agg(booking_code, ',' order by booking_code) from bookings")
[ "$CODES" = "BK-2611-1000,BK-2612-0001,BK-2612-0008,KH-RIENG-1" ] || { echo "0023 rollback: $CODES"; exit 1; }
$PSQL -At -d la_dbtest -f acceptance/0023_check.sql | grep -c FAIL | grep -qx 3 || { echo "0023_check must catch old codes"; exit 1; }
$PSQL -d la_dbtest -f $M23 >/dev/null
[ "$($PSQL -At -d la_dbtest -c "select tgenabled from pg_trigger where tgname = 'reminders_before_write'")" = "O" ] || { echo "trigger left off"; exit 1; }
echo "✓ 0023: từ chối khi chưa có 0022, chạy 2 lần, lùi và chạy lại đúng; 0023_check PASS"

# 0024: người khác trả + tên phí gõ tay; chạy 2 lần được; lùi thì tên chuyển vào Ghi chú
fresh la_dbtest
cat tests/supabase_stub.sql migrations/*.sql | $PSQL -d la_dbtest >/dev/null
OUT=$($PSQL -d la_dbtest -f tests/phase15_test.sql 2>&1 || true); echo "$OUT" | grep -E "PASSED|ERROR"
echo "$OUT" | grep -q "ALL PHASE 15 DATABASE TESTS PASSED" || { echo "Phase 15 (0024 người trả) FAILED"; exit 1; }
OUT=$($PSQL -d la_dbtest -f tests/phase16_test.sql 2>&1 || true); echo "$OUT" | grep -E "PASSED|ERROR"
echo "$OUT" | grep -q "ALL DELETE UNIT DATABASE TESTS PASSED" || { echo "Phase 16 (xoá xe đã huỷ) FAILED"; exit 1; }
M24=migrations/20261225000024_fee_payer_name.sql
$PSQL -d la_dbtest -f $M24 >/dev/null 2>&1 || { echo "0024 must run twice"; exit 1; }
[ "$($PSQL -At -d la_dbtest -c "select payer_name || '|' || fee_name from port_fees")" = "Tài xế Hùng|Phí cân" ] || { echo "0024 rerun changed data"; exit 1; }
$PSQL -At -d la_dbtest -f acceptance/0024_check.sql | grep -q FAIL && { echo "0024_check FAIL"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261225000024_fee_payer_name_down.sql >/dev/null
[ "$($PSQL -At -d la_dbtest -c "select payer || '|' || notes from port_fees")" = "customer|Người trả: Tài xế Hùng · Phí: Phí cân · cũ" ] || { echo "0024 rollback lost names"; exit 1; }
$PSQL -At -d la_dbtest -f acceptance/0024_check.sql | grep -c FAIL | grep -qx 3 || { echo "0024_check must catch a missing migration"; exit 1; }
$PSQL -d la_dbtest -f $M24 >/dev/null
$PSQL -At -d la_dbtest -f acceptance/0024_check.sql | grep -q FAIL && { echo "0024_check FAIL after re-apply"; exit 1; }
echo "✓ 0024: chạy 2 lần, lùi giữ tên trong Ghi chú, chạy lại đúng; 0024_check PASS"
# 0025: kích thước lòng thùng; chạy 2 lần được, chỉ điền cont đang trống; lùi giữ nguyên giá
M25=migrations/20261229000025_vehicle_dimensions.sql
$PSQL -d la_dbtest -f rollback/20261229000025_vehicle_dimensions_down.sql >/dev/null
$PSQL -At -d la_dbtest -f acceptance/0025_check.sql 2>/dev/null | grep -q FAIL || { echo "0025_check must catch a missing migration"; exit 1; }
$PSQL -d la_dbtest -c "with o as (select id from organizations limit 1) insert into vehicle_types (org_id, name) select o.id, n from o, unnest(array['Cont 20','CONT 40','Cont 40HC','40''GP','Cont 20RF','Tải 2T','Tải 20T']) n on conflict do nothing" >/dev/null
RATES() { $PSQL -At -d la_dbtest -c "select md5(coalesce(string_agg(concat_ws('|', id, version_no, supplier_name, base_price, is_current, expiry_date), ',' order by id), '')) from supplier_rates"; }
R0=$(RATES)
$PSQL -d la_dbtest -f $M25 >/dev/null
$PSQL -d la_dbtest -c "update vehicle_types set len_m = 12.00 where name = 'CONT 40'" >/dev/null
$PSQL -d la_dbtest -f $M25 >/dev/null 2>&1 || { echo "0025 must run twice"; exit 1; }
GOT=$($PSQL -At -d la_dbtest -c "select string_agg(name || '=' || coalesce(len_m || 'x' || width_m || 'x' || height_m, '-'), ',' order by name collate \"C\") from vehicle_types where name in ('Cont 20','CONT 40','Cont 40HC','40''GP','Cont 20RF','Tải 2T','Tải 20T')")
[ "$GOT" = "40'GP=12.03x2.35x2.39,CONT 40=12.00x2.35x2.39,Cont 20=5.90x2.35x2.39,Cont 20RF=-,Cont 40HC=12.03x2.35x2.69,Tải 20T=-,Tải 2T=-" ] || { echo "0025 container sizes wrong: $GOT"; exit 1; }
OUT=$($PSQL -d la_dbtest -f tests/phase17_test.sql 2>&1 || true); echo "$OUT" | grep -E "PASSED|ERROR"
echo "$OUT" | grep -q "ALL PHASE 17 DATABASE TESTS PASSED" || { echo "Phase 17 (0025 kích thước) FAILED"; exit 1; }
$PSQL -At -d la_dbtest -f acceptance/0025_check.sql | grep -q FAIL && { echo "0025_check FAIL"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261229000025_vehicle_dimensions_down.sql >/dev/null
[ "$(RATES)" = "$R0" ] || { echo "0025 rollback changed prices"; exit 1; }
$PSQL -d la_dbtest -f $M25 >/dev/null
$PSQL -At -d la_dbtest -f acceptance/0025_check.sql | grep -q FAIL && { echo "0025_check FAIL after re-apply"; exit 1; }
echo "✓ 0025: chạy 2 lần, chỉ điền cont đang trống, lùi / chạy lại không đổi giá; 0025_check PASS"
# 0026: dấu sao
OUT=$($PSQL -d la_dbtest -f tests/phase18_test.sql 2>&1 || true); echo "$OUT" | grep -E "PASSED|ERROR"
echo "$OUT" | grep -q "ALL PHASE 18 DATABASE TESTS PASSED" || { echo "Phase 18 (0026 dấu sao) FAILED"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261229000026_star_shipment_down.sql >/dev/null
$PSQL -At -d la_dbtest -f acceptance/0026_check.sql | grep -c FAIL | grep -qx 2 || { echo "0026_check must catch a missing migration"; exit 1; }
for i in 1 2; do $PSQL -d la_dbtest -f migrations/20261229000026_star_shipment.sql >/dev/null 2>&1 || { echo "0026 must run twice"; exit 1; }; done
$PSQL -At -d la_dbtest -f acceptance/0026_check.sql | grep -q FAIL && { echo "0026_check FAIL"; exit 1; }
echo "✓ 0026: lùi, chạy lại 2 lần đúng; 0026_check PASS"
# 0027: tiền 2 số lẻ; tiền cũ giữ nguyên, tổng kiểm dịch tự tính lại
FEES() { $PSQL -At -d la_dbtest -c "select coalesce(sum(amount), 0)::numeric(16,2) || '|' || count(*) from port_fees"; }
F0=$(FEES)
$PSQL -d la_dbtest -c "insert into quarantine_lots (org_id, customer_name, filed_on, fee_kd, fee_ops) select id, '[TEST] KH', '2026-12-29', 735012.12, 100.5 from organizations limit 1" >/dev/null
[ "$($PSQL -At -d la_dbtest -c "select total from quarantine_lots where fee_kd = 735012.12")" = "735112.62" ] || { echo "0027 decimals lost"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261229000027_money_decimals_down.sql >/dev/null
$PSQL -At -d la_dbtest -f acceptance/0027_check.sql | grep -c FAIL | grep -qx 1 || { echo "0027_check must catch a missing migration"; exit 1; }
for i in 1 2; do $PSQL -d la_dbtest -f migrations/20261229000027_money_decimals.sql >/dev/null 2>&1 || { echo "0027 must run twice"; exit 1; }; done
$PSQL -At -d la_dbtest -f acceptance/0027_check.sql | grep -q FAIL && { echo "0027_check FAIL"; exit 1; }
[ "$(FEES)" = "$F0" ] || { echo "0027 changed port fees"; exit 1; }
echo "✓ 0027: giữ 2 số lẻ, lùi, chạy lại 2 lần, tiền cũ không đổi; 0027_check PASS"

fresh la_dbtest
OUT=$(cat tests/supabase_stub.sql migrations/*.sql tests/phase3c_test.sql | $PSQL -d la_dbtest 2>&1 || true)
echo "$OUT" | grep -E "✓|PASSED|ERROR|ASSERT" || true
echo "$OUT" | grep -q "ALL PHASE 3C DATABASE TESTS PASSED" || { echo "Phase 3C database test FAILED"; exit 1; }

fresh la_dbtest
cat tests/supabase_stub.sql migrations/20261217000001_foundation.sql migrations/20261217000002_booking_save.sql \
  tests/roundtrip_seed.sql | $PSQL -d la_dbtest
snap() { $PSQL -At -d la_dbtest -c "select md5(string_agg(t, '|' order by t)) from (
  select b::text t from bookings b union all select u::text from booking_units u union all
  select a::text from audit_logs a where table_name <> 'reminders' union all select c::text from customers c) x"; }
before=$(snap)
$PSQL -d la_dbtest -f migrations/20261218000003_reminders.sql
[ "$(snap)" = "$before" ] || { echo "Phase 1 data changed by migration"; exit 1; }
$PSQL -At -d la_dbtest -c "select string_agg(title || ':' || status, ',' order by title) from reminders" | grep -qx "Cũ chưa xong:open,Cũ đã xong:done" \
  || { echo "old reminders not converted"; exit 1; }
$PSQL -At -d la_dbtest -c "select due_at is null and remind_at is null from reminders where title = 'Cũ chưa xong'" | grep -qx t \
  || { echo "old reminder without deadline got a made-up deadline"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261218000003_reminders_down.sql
[ "$(snap)" = "$before" ] || { echo "Phase 1 data changed by rollback"; exit 1; }
$PSQL -At -d la_dbtest -c "select string_agg(title || ':' || done, ',' order by title) from reminders" | grep -qx "Cũ chưa xong:false,Cũ đã xong:true" \
  || { echo "rollback lost reminder data"; exit 1; }
$PSQL -At -d la_dbtest -c "select count(*) from information_schema.tables where table_name = 'notifications'" | grep -qx 0
$PSQL -d la_dbtest -f migrations/20261218000003_reminders.sql
[ "$(snap)" = "$before" ] || { echo "Phase 1 data changed by re-apply"; exit 1; }
echo "✓ migration -> rollback -> migration on existing Phase 1 data: Phase 1 data identical, old reminders kept"

# Concurrent due checks (e.g. iPhone + laptop opening at the same moment): still one notification per event
ORG=$($PSQL -At -d la_dbtest -c "select id from organizations limit 1")
$PSQL -d la_dbtest -c "insert into reminders (org_id, kind, title, due_at, remind_at, created_by, assigned_to)
  values ('$ORG', 'cutoff', '[TEST] song song', now() + interval '1 day', now() - interval '1 minute',
          '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1')"
for i in $(seq 1 12); do
  $PSQL -At -d la_dbtest -c "set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
    select public.check_my_reminders('$ORG')" >/dev/null &
done
wait
N=$($PSQL -At -d la_dbtest -c "select count(*) from notifications n join reminders r on r.id = n.reminder_id where r.title = '[TEST] song song' and n.kind = 'remind'")
[ "$N" = "1" ] || { echo "concurrent checks created $N notifications"; exit 1; }
echo "✓ 12 concurrent checks for the same user -> exactly 1 notification"

# DEV acceptance scripts (snapshot -> migrate -> verify -> rollback -> verify -> migrate -> verify x2):
# no FAIL anywhere (CẢNH BÁO allowed), the RLS part (D) ran, and its test data left nothing behind.
fresh la_dbtest
cat tests/supabase_stub.sql migrations/20261217000001_foundation.sql migrations/20261217000002_booking_save.sql \
  tests/roundtrip_seed.sql | $PSQL -d la_dbtest >/dev/null
$PSQL -d la_dbtest -f acceptance/2a_1_snapshot_before.sql >/dev/null
leftovers() { $PSQL -At -d la_dbtest -c "select (select count(*) from organizations where name like '[TEST] RLS %')
  + (select count(*) from auth.users where email like 'la-rls-%@example.invalid') + (select count(*) from bookings where customer_name like '[TEST] RLS%')"; }
verify() {  # $1 = label, $2 = min number of PASS lines from part D
  OUT=$($PSQL -At -F '|' -d la_dbtest -f acceptance/2a_2_verify_after.sql)
  echo "$OUT" | grep -q '|FAIL|' && { echo "acceptance verify FAILED ($1):"; echo "$OUT" | grep '|FAIL|'; exit 1; }
  [ "$(echo "$OUT" | grep -c '|D[0-9]\. .*|PASS|')" -ge "$2" ] || { echo "RLS part did not run ($1)"; echo "$OUT"; exit 1; }
  [ "$(leftovers)" = "0" ] || { echo "RLS test data left behind ($1)"; exit 1; }
}
$PSQL -d la_dbtest -f migrations/20261218000003_reminders.sql >/dev/null;   verify "after migration" 7
$PSQL -d la_dbtest -f rollback/20261218000003_reminders_down.sql >/dev/null; verify "after rollback" 7
$PSQL -d la_dbtest -f migrations/20261218000003_reminders.sql >/dev/null;   verify "after re-apply" 7; verify "run again" 7
echo "✓ DEV acceptance scripts: PASS after migration, after rollback, after re-apply and on a second run; RLS test data fully undone"

# Migration 0004 (revoke TRUNCATE + anon sequence access): warnings C3/C10 gone, everything else still PASS,
# rollback restores exactly the previous grants (compared privilege by privilege), re-apply works.
# Every grant in schema public: tables/views/sequences, functions, the schema itself and default privileges
# (any grantor). NULL ACL = built-in default (acldefault). Grantee 0 = PUBLIC.
acl() { $PSQL -At -d la_dbtest -c "select string_agg(x, ';' order by x) from (
  select 'rel:' || c.relname || ':' || case a.grantee when 0 then 'PUBLIC' else a.grantee::regrole::text end || ':' || a.privilege_type as x
    from pg_class c join pg_namespace n on n.oid = c.relnamespace,
         aclexplode(coalesce(c.relacl, acldefault((case when c.relkind = 'S' then 's' else 'r' end)::\"char\", c.relowner))) a
   where n.nspname = 'public' and c.relkind in ('r','p','v','m','S','f')
  union all select 'fn:' || p.oid::regprocedure::text || ':' || case a.grantee when 0 then 'PUBLIC' else a.grantee::regrole::text end || ':' || a.privilege_type
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace, aclexplode(coalesce(p.proacl, acldefault('f'::\"char\", p.proowner))) a
   where n.nspname = 'public'
  union all select 'schema:' || n.nspname || ':' || case a.grantee when 0 then 'PUBLIC' else a.grantee::regrole::text end || ':' || a.privilege_type
    from pg_namespace n, aclexplode(coalesce(n.nspacl, acldefault('n'::\"char\", n.nspowner))) a where n.nspname = 'public'
  union all select 'default:' || d.defaclrole::regrole::text || ':' || coalesce(d.defaclnamespace::regnamespace::text, '*') || ':' || d.defaclobjtype::text
         || ':' || case a.grantee when 0 then 'PUBLIC' else a.grantee::regrole::text end || ':' || a.privilege_type
    from pg_default_acl d, aclexplode(d.defaclacl) a) t"; }
# Effective SELECT/INSERT/UPDATE/DELETE (incl. inherited from PUBLIC) for PUBLIC, anon, authenticated, service_role
sidu() { $PSQL -At -d la_dbtest -c "select string_agg(c.relname || ':' || r || ':' || p, ';' order by c.relname, r, p)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace,
       unnest(array['public','anon','authenticated','service_role']) r, unnest(array['SELECT','INSERT','UPDATE','DELETE']) p
  where n.nspname = 'public' and c.relkind in ('r','p','v') and has_table_privilege(r, c.oid, p)"; }
BEFORE=$(acl); SIDU=$(sidu)
$PSQL -d la_dbtest -f migrations/20261218000004_revoke_truncate_anon_sequences.sql >/dev/null; verify "after 0004" 7
OUT=$($PSQL -At -F '|' -d la_dbtest -f acceptance/2a_2_verify_after.sql)
echo "$OUT" | grep -q '|CẢNH BÁO|' && { echo "0004 left warnings:"; echo "$OUT" | grep 'CẢNH BÁO'; exit 1; }
AFTER=$(acl)
CHANGED=$(diff <(echo "$BEFORE" | tr ';' '\n') <(echo "$AFTER" | tr ';' '\n') | grep '^[<>]' | grep -v ':TRUNCATE$' | grep -v '^< rel:audit_logs_id_seq:anon:' | grep -v '^< default:[^:]*:public:S:anon:' || true)
[ -z "$CHANGED" ] || { echo "0004 changed more than TRUNCATE / anon sequence rights:"; echo "$CHANGED"; exit 1; }
if echo "$AFTER" | tr ';' '\n' | grep -E ':(PUBLIC|anon|authenticated):TRUNCATE$'; then echo "0004 left TRUNCATE for PUBLIC/anon/authenticated"; exit 1; fi
[ "$(sidu)" = "$SIDU" ] || { echo "0004 changed SELECT/INSERT/UPDATE/DELETE"; exit 1; }
echo "  0004 diff: $(diff <(echo "$BEFORE" | tr ';' '\n') <(echo "$AFTER" | tr ';' '\n') | grep -c '^<') grants removed, 0 added; S/I/U/D unchanged ($(echo "$SIDU" | tr ';' '\n' | wc -l) effective grants)"
$PSQL -d la_dbtest -f rollback/20261218000004_revoke_truncate_anon_sequences_down.sql >/dev/null
[ "$(acl)" = "$BEFORE" ] || { echo "0004 rollback did not restore the grants"; diff <(echo "$BEFORE" | tr ';' '\n') <(acl | tr ';' '\n'); exit 1; }
[ "$(sidu)" = "$SIDU" ] || { echo "0004 rollback changed SELECT/INSERT/UPDATE/DELETE"; exit 1; }
echo "  0004 rollback: $(echo "$BEFORE" | tr ';' '\n' | wc -l) grants (tables, sequences, functions, schema, default privileges) identical to before"
verify "after 0004 rollback" 7
$PSQL -d la_dbtest -f migrations/20261218000004_revoke_truncate_anon_sequences.sql >/dev/null; verify "after 0004 re-apply" 7
[ "$(acl)" = "$AFTER" ] || { echo "0004 re-apply gives different grants than first apply"; exit 1; }
[ "$(sidu)" = "$SIDU" ] || { echo "0004 re-apply changed SELECT/INSERT/UPDATE/DELETE"; exit 1; }
echo "✓ 0004: no warning left, only TRUNCATE + anon sequence rights removed, rollback restores grants exactly, re-apply OK"

# The checks must also CATCH problems: break things one at a time (each in a rolled-back transaction)
catch() {  # $1 = sabotage SQL, $2 = item expected to FAIL
  OUT=$( { echo "begin;"; echo "$1"; cat acceptance/2a_2_verify_after.sql; echo "rollback;"; } | $PSQL -At -F '|' -d la_dbtest 2>&1 )
  echo "$OUT" | grep -q "|$2[^|]*|FAIL|" || { echo "verify did NOT catch: $1 (expected $2 FAIL)"; echo "$OUT" | head -40; exit 1; }
}
catch "create or replace function public.vn_time(p timestamptz) returns text language sql stable as \$\$ select p::text \$\$;" "A2"
catch "grant select on public.bookings to public;" "C2"
catch "grant execute on function public.save_booking(uuid, jsonb, jsonb, jsonb) to public;" "C4"
catch "grant delete on public.reminders to public;" "C7"
catch "grant insert on public.notifications to authenticated;" "C8"
catch "alter table public.customers disable row level security;" "C1"
catch "create policy leak on public.bookings for select to authenticated using (true);" "D1"
catch "create policy leak_r on public.customers for select to authenticated using (true); create policy leak on public.customers for update to authenticated using (true) with check (true);" "D2"
catch "create policy leak on public.customers for insert to authenticated with check (true);" "D3"
catch "alter table public.notifications drop constraint notifications_once;" "E2"
echo "✓ verify catches: wrong 0003 version, grants via PUBLIC (table / function / delete), extra notification rights, RLS off, leaking read / update / insert policies, missing unique key"

# ===== Brotex (migration 0005) =====
# On the database above (Phase 1 + 2A data, 0003 + 0004 applied): existing data and grants untouched,
# 2A acceptance checks still pass, rollback restores grants exactly, re-apply works.
snap5() { $PSQL -At -d la_dbtest -c "select md5(string_agg(t, '|' order by t)) from (
  select to_jsonb(b)::text t from bookings b
  union all select (to_jsonb(u) - array['cont_stage','packed_at','delivered_at'])::text from booking_units u
  union all select (to_jsonb(c) - 'flow')::text from customers c
  union all select to_jsonb(r)::text from reminders r union all select to_jsonb(n)::text from notifications n
  union all select to_jsonb(a)::text from audit_logs a) x"; }
D5=$(snap5); ACL5=$(acl); SIDU5=$(sidu)
$PSQL -d la_dbtest -f migrations/20261218000005_brotex.sql >/dev/null
[ "$(snap5)" = "$D5" ] || { echo "0005 changed existing data"; exit 1; }
[ "$(sidu | tr ';' '\n' | grep -v '^brotex_containers_v:\|^unit_trips:' | paste -sd';')" = "$SIDU5" ] || { echo "0005 changed S/I/U/D of existing tables"; exit 1; }
sidu | tr ';' '\n' | grep -E '^(unit_trips|brotex_containers_v):(public|anon)' && { echo "0005 gives anon/PUBLIC access"; exit 1; }
sidu | tr ';' '\n' | grep -qx 'unit_trips:authenticated:DELETE' && { echo "unit_trips DELETE granted"; exit 1; }
OUT=$($PSQL -At -F '|' -d la_dbtest -f acceptance/2a_2_verify_after.sql)
echo "$OUT" | grep '|C[0-9]*\.' | grep -v '|PASS|' && { echo "2A security checks not PASS after 0005"; exit 1; }
echo "$OUT" | grep -E '\|(A2|D[0-9]|E[0-9])\. ' | grep -v '|PASS|' && { echo "2A checks not PASS after 0005"; exit 1; }
$PSQL -d la_dbtest -f tests/brotex_test.sql | grep -q "ALL BROTEX DATABASE TESTS PASSED" || { echo "Brotex test failed on existing data"; exit 1; }
[ "$(snap5)" = "$D5" ] || { echo "Brotex test left data behind"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261218000005_brotex_down.sql >/dev/null
[ "$(acl)" = "$ACL5" ] || { echo "0005 rollback did not restore the grants"; diff <(echo "$ACL5" | tr ';' '\n') <(acl | tr ';' '\n'); exit 1; }
[ "$(snap5)" = "$D5" ] || { echo "0005 rollback changed data"; exit 1; }
$PSQL -At -d la_dbtest -c "select count(*) from information_schema.columns where table_schema = 'public' and column_name in ('flow','cont_stage','packed_at','delivered_at')" | grep -qx 0 \
  || { echo "0005 rollback left columns"; exit 1; }
verify "after 0005 rollback" 7
OUT=$($PSQL -At -F '|' -d la_dbtest -f acceptance/2a_2_verify_after.sql)
echo "$OUT" | grep -q '|CẢNH BÁO|' && { echo "warnings after 0005 rollback:"; echo "$OUT" | grep 'CẢNH BÁO'; exit 1; }
$PSQL -d la_dbtest -f migrations/20261218000005_brotex.sql >/dev/null
[ "$(snap5)" = "$D5" ] || { echo "0005 re-apply changed data"; exit 1; }
echo "✓ 0005 on existing Phase 1 + 2A data: data untouched, old grants untouched, no anon/PUBLIC/DELETE on new objects, 2A checks PASS; Brotex test passes; rollback restores grants + data exactly; re-apply OK"

# ===== Gói 1 (migration 0006: packing_area + inspection) =====
snap6() { $PSQL -At -d la_dbtest -c "select md5(string_agg(t, '|' order by t)) from (
  select to_jsonb(b)::text t from bookings b
  union all select (to_jsonb(u) - array['packing_area','inspection'])::text from booking_units u
  union all select to_jsonb(a)::text from audit_logs a) x"; }
D6=$(snap6); ACL6=$(acl)
$PSQL -d la_dbtest -f migrations/20261219000006_unit_packing_area_inspection.sql >/dev/null
[ "$(snap6)" = "$D6" ] || { echo "0006 changed existing data"; exit 1; }
$PSQL -At -d la_dbtest -c "select count(*) from booking_units where inspection or packing_area is not null" | grep -qx 0 || { echo "0006 defaults wrong"; exit 1; }
$PSQL -d la_dbtest -c "update booking_units set packing_area = repeat('x', 101) where false" >/dev/null
$PSQL -d la_dbtest -c "do \$\$ begin update booking_units set packing_area = repeat('x', 101); raise exception 'no-check'; exception when check_violation then null; end \$\$" >/dev/null \
  || { echo "0006 length check missing"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261219000006_unit_packing_area_inspection_down.sql >/dev/null
[ "$(snap6)" = "$D6" ] && [ "$(acl)" = "$ACL6" ] || { echo "0006 rollback changed data or grants"; exit 1; }
$PSQL -d la_dbtest -f migrations/20261219000006_unit_packing_area_inspection.sql >/dev/null
[ "$(snap6)" = "$D6" ] || { echo "0006 re-apply changed data"; exit 1; }
echo "✓ 0006 on existing data: data + grants untouched, defaults empty/false, length check, rollback + re-apply OK"

# ===== Gói 2A (migration 0007: booking dates -> automatic reminders) =====
snap7() { $PSQL -At -d la_dbtest -c "select md5(string_agg(t, '|' order by t)) from (
  select (to_jsonb(b) - array['cutoff_at','empty_return_at','order_expiry_at'])::text t from bookings b
  union all select to_jsonb(u)::text from booking_units u union all select to_jsonb(r)::text from reminders r
  union all select to_jsonb(a)::text from audit_logs a) x"; }
fdefs() { $PSQL -At -d la_dbtest -c "select md5(string_agg(pg_get_functiondef(p.oid), '|' order by proname))
  from pg_proc p where pronamespace = 'public'::regnamespace and proname in ('check_my_reminders','reminder_kind_label','save_booking')"; }
D7=$(snap7); ACL7=$(acl); F7=$(fdefs)
$PSQL -d la_dbtest -f migrations/20261219000007_booking_deadlines_reminders.sql >/dev/null
[ "$(snap7)" = "$D7" ] || { echo "0007 changed existing data"; exit 1; }
$PSQL -At -d la_dbtest -c "select count(*) from bookings where cutoff_at is not null or empty_return_at is not null or order_expiry_at is not null" | grep -qx 0 || { echo "0007 filled dates"; exit 1; }
$PSQL -d la_dbtest -f tests/goi2a_test.sql | grep -q "ALL GOI 2A DATABASE TESTS PASSED" || { echo "Gói 2A test failed on existing data"; exit 1; }
[ "$(snap7)" = "$D7" ] || { echo "Gói 2A test left data behind"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261219000007_booking_deadlines_reminders_down.sql >/dev/null
[ "$(snap7)" = "$D7" ] && [ "$(acl)" = "$ACL7" ] || { echo "0007 rollback changed data or grants"; exit 1; }
[ "$(fdefs)" = "$F7" ] || { echo "0007 rollback did not restore the 0003 functions exactly"; exit 1; }
$PSQL -d la_dbtest -f migrations/20261219000007_booking_deadlines_reminders.sql >/dev/null
[ "$(snap7)" = "$D7" ] || { echo "0007 re-apply changed data"; exit 1; }
echo "✓ 0007 on existing data: data + grants untouched, Gói 2A test passes, rollback restores data, grants and 0003 functions exactly; re-apply OK"

# ===== Gói 2D (migration 0008: driver list) =====
D8=$(snap7); ACL8=$(acl)
$PSQL -d la_dbtest -f migrations/20261219000008_drivers.sql >/dev/null
[ "$(snap7)" = "$D8" ] || { echo "0008 changed existing data"; exit 1; }
[ "$(acl | tr ';' '\n' | grep -v 'drivers' | paste -sd';')" = "$ACL8" ] || { echo "0008 changed grants of existing tables"; exit 1; }
$PSQL -d la_dbtest -f tests/goi2d_test.sql | grep -q "ALL GOI 2D DATABASE TESTS PASSED" || { echo "Gói 2D test failed on existing data"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261219000008_drivers_down.sql >/dev/null
[ "$(snap7)" = "$D8" ] && [ "$(acl)" = "$ACL8" ] || { echo "0008 rollback changed data or grants"; exit 1; }
$PSQL -d la_dbtest -f migrations/20261219000008_drivers.sql >/dev/null
echo "✓ 0008 on existing data: data + grants of existing tables untouched, Gói 2D test passes, rollback + re-apply OK"

# ===== Gói 1 follow-up (migration 0009: bookings.packing_area) =====
snap9() { $PSQL -At -d la_dbtest -c "select md5(string_agg(t, '|' order by t)) from (
  select (to_jsonb(b) - array['cutoff_at','empty_return_at','order_expiry_at','packing_area'])::text t from bookings b
  union all select to_jsonb(u)::text from booking_units u union all select to_jsonb(r)::text from reminders r
  union all select to_jsonb(a)::text from audit_logs a) x"; }
D9=$(snap9); ACL9=$(acl)
$PSQL -d la_dbtest -f migrations/20261219000009_booking_packing_area.sql >/dev/null
[ "$(snap9)" = "$D9" ] && [ "$(acl)" = "$ACL9" ] || { echo "0009 changed existing data or grants"; exit 1; }
[ "$($PSQL -At -d la_dbtest -c "select count(*) from bookings where packing_area is not null")" = "0" ] || { echo "0009 filled values"; exit 1; }
$PSQL -d la_dbtest -c "update bookings set packing_area = repeat('x', 101) where true" >/dev/null 2>&1 && { echo "0009 accepted 101 chars"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261219000009_booking_packing_area_down.sql >/dev/null
[ "$(snap9)" = "$D9" ] && [ "$(acl)" = "$ACL9" ] || { echo "0009 rollback changed data or grants"; exit 1; }
$PSQL -d la_dbtest -f migrations/20261219000009_booking_packing_area.sql >/dev/null
echo "✓ 0009 on existing data: data + grants untouched, ≤ 100 chars enforced, rollback + re-apply OK"

# ===== migration 0010: driver papers + customer contact =====
snap10() { $PSQL -At -d la_dbtest -c "select md5(string_agg(t, '|' order by t)) from (
  select (to_jsonb(d) - array['id_number','id_issued_on','license_no','license_expires_on'])::text t from drivers d
  union all select (to_jsonb(c) - array['company_name','contact_name','contact_phone'])::text from customers c
  union all select to_jsonb(b)::text from bookings b union all select to_jsonb(a)::text from audit_logs a) x"; }
$PSQL -d la_dbtest -c "insert into drivers (org_id, name, phone) select id, '[TEST] TX 0010', '0901' from organizations limit 1" >/dev/null 2>&1 || true
D10=$(snap10); ACL10=$(acl)
$PSQL -d la_dbtest -f migrations/20261219000010_driver_papers_customer_contact.sql >/dev/null
[ "$(snap10)" = "$D10" ] && [ "$(acl)" = "$ACL10" ] || { echo "0010 changed existing data or grants"; exit 1; }
$PSQL -d la_dbtest -c "update customers set contact_phone = repeat('9', 31) where true" >/dev/null 2>&1 && [ "$($PSQL -At -d la_dbtest -c 'select count(*) from customers')" != "0" ] && { echo "0010 accepted 31-char phone"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261219000010_driver_papers_customer_contact_down.sql >/dev/null
[ "$(snap10)" = "$D10" ] && [ "$(acl)" = "$ACL10" ] || { echo "0010 rollback changed data or grants"; exit 1; }
$PSQL -d la_dbtest -f migrations/20261219000010_driver_papers_customer_contact.sql >/dev/null
echo "✓ 0010 on existing data: data + grants untouched, length limits enforced, rollback + re-apply OK"

# ===== migration 0011: supplier rates (Phase 3A) =====
snap11() { $PSQL -At -d la_dbtest -c "select md5(string_agg(t, '|' order by t)) from (
  select (to_jsonb(r) - array['fuel_pct','off_route_charge','vat_included','cancelled','cancel_reason','updated_by'])::text t from supplier_rates r
  union all select to_jsonb(b)::text from bookings b union all select to_jsonb(a)::text from audit_logs a) x"; }
$PSQL -d la_dbtest -c "insert into supplier_rates (org_id, supplier_name, base_price) select id, '[TEST] NVT cũ', 1000000 from organizations limit 1" >/dev/null
D11=$(snap11); ACL11=$(acl); POL11=$($PSQL -At -d la_dbtest -c "select string_agg(policyname||':'||qual, ';' order by policyname) from pg_policies where tablename='supplier_rates'")
$PSQL -d la_dbtest -f migrations/20261219000011_supplier_rates.sql >/dev/null
[ "$(snap11)" = "$D11" ] || { echo "0011 changed existing data"; exit 1; }
$PSQL -d la_dbtest -f tests/phase3a_test.sql | grep -q "ALL PHASE 3A DATABASE TESTS PASSED" || { echo "Phase 3A test failed on existing data"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261219000011_supplier_rates_down.sql >/dev/null
[ "$(snap11)" = "$D11" ] && [ "$(acl)" = "$ACL11" ] || { echo "0011 rollback changed data or grants"; exit 1; }
[ "$($PSQL -At -d la_dbtest -c "select string_agg(policyname||':'||qual, ';' order by policyname) from pg_policies where tablename='supplier_rates'")" = "$POL11" ] || { echo "0011 rollback did not restore policies"; exit 1; }
$PSQL -d la_dbtest -f migrations/20261219000011_supplier_rates.sql >/dev/null
echo "✓ 0011 on existing data: old prices untouched, Phase 3A test passes, rollback restores data, grants and 0001 policies; re-apply OK"

# ===== migration 0012: customer quotes (Phase 3B) =====
snap12() { $PSQL -At -d la_dbtest -c "select md5(string_agg(t, '|' order by t)) from (
  select (to_jsonb(o) - array['print_name','print_address','print_tax_code','print_phone','print_email'])::text t from organizations o
  union all select to_jsonb(r)::text from supplier_rates r union all select to_jsonb(b)::text from bookings b
  union all select to_jsonb(a)::text from audit_logs a) x"; }
D12=$(snap12); ACL12=$(acl)
$PSQL -d la_dbtest -f migrations/20261219000012_customer_quotes.sql >/dev/null
[ "$(snap12)" = "$D12" ] || { echo "0012 changed existing data"; exit 1; }
$PSQL -d la_dbtest -f tests/phase3b_test.sql | grep -q "ALL PHASE 3B DATABASE TESTS PASSED" || { echo "Phase 3B test failed on existing data"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261219000012_customer_quotes_down.sql >/dev/null
[ "$(snap12)" = "$D12" ] && [ "$(acl)" = "$ACL12" ] || { echo "0012 rollback changed data or grants"; exit 1; }
$PSQL -d la_dbtest -f migrations/20261219000012_customer_quotes.sql >/dev/null
echo "✓ 0012 on existing data: data untouched, Phase 3B test passes, rollback restores data + grants; re-apply OK"

# ===== migration 0013: unit prices (Phase 3C) =====
snap13() { $PSQL -At -d la_dbtest -c "select md5(string_agg(t, '|' order by t)) from (
  select (to_jsonb(u) - 'sell_price')::text t from booking_units u union all select to_jsonb(b)::text from bookings b
  union all select to_jsonb(a)::text from audit_logs a) x"; }
D13=$(snap13); ACL13=$(acl); POL13=$($PSQL -At -d la_dbtest -c "select string_agg(policyname||':'||qual, ';' order by policyname) from pg_policies where tablename='audit_logs'")
$PSQL -d la_dbtest -f migrations/20261219000013_unit_prices.sql >/dev/null
[ "$(snap13)" = "$D13" ] || { echo "0013 changed existing data"; exit 1; }
$PSQL -d la_dbtest -f tests/phase3c_test.sql | grep -q "ALL PHASE 3C DATABASE TESTS PASSED" || { echo "Phase 3C test failed on existing data"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261219000013_unit_prices_down.sql >/dev/null
[ "$(snap13)" = "$D13" ] && [ "$(acl)" = "$ACL13" ] || { echo "0013 rollback changed data or grants"; exit 1; }
[ "$($PSQL -At -d la_dbtest -c "select string_agg(policyname||':'||qual, ';' order by policyname) from pg_policies where tablename='audit_logs'")" = "$POL13" ] || { echo "0013 rollback did not restore audit policy"; exit 1; }
$PSQL -d la_dbtest -f migrations/20261219000013_unit_prices.sql >/dev/null
echo "✓ 0013 on existing data: data untouched, Phase 3C test passes, rollback restores data, grants + audit policy; re-apply OK"

# ===== migration 0014: backup restore (Phase 4) =====
snap14() { $PSQL -At -d la_dbtest -c "select md5(string_agg(t, '|' order by t)) from (
  select to_jsonb(b)::text t from bookings b union all select to_jsonb(u)::text from booking_units u
  union all select to_jsonb(r)::text from reminders r union all select to_jsonb(c)::text from customers c
  union all select to_jsonb(a)::text from audit_logs a union all select tgname||tgenabled::text from pg_trigger where not tgisinternal) x"; }
D14=$(snap14); ACL14=$(acl)
$PSQL -d la_dbtest -f migrations/20261220000014_backup_restore.sql >/dev/null
[ "$(snap14)" = "$D14" ] || { echo "0014 changed existing data"; exit 1; }
$PSQL -d la_dbtest -f tests/phase4_test.sql | grep -q "ALL PHASE 4 DATABASE TESTS PASSED" || { echo "Phase 4 test failed on existing data"; exit 1; }
[ "$(snap14)" = "$D14" ] || { echo "Phase 4 test left data or triggers changed"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261220000014_backup_restore_down.sql >/dev/null
[ "$(snap14)" = "$D14" ] && [ "$(acl)" = "$ACL14" ] || { echo "0014 rollback changed data or grants"; exit 1; }
$PSQL -d la_dbtest -f migrations/20261220000014_backup_restore.sql >/dev/null
echo "✓ 0014 on existing data: data + triggers untouched, Phase 4 test passes, rollback restores data + grants; re-apply OK"

# ===== migration 0015: members + logo (Phase 5) =====
snap15() { $PSQL -At -d la_dbtest -c "select md5(string_agg(t, '|' order by t)) from (
  select (to_jsonb(m) - 'disabled')::text t from organization_members m union all select (to_jsonb(o) - 'print_logo')::text from organizations o
  union all select to_jsonb(b)::text from bookings b union all select to_jsonb(a)::text from audit_logs a
  union all select policyname||qual from pg_policies where tablename = 'organization_members') x"; }
D15=$(snap15); ACL15=$(acl)
$PSQL -d la_dbtest -f migrations/20261220000015_members_logo.sql >/dev/null
$PSQL -d la_dbtest -f tests/phase5_test.sql | grep -q "ALL PHASE 5 DATABASE TESTS PASSED" || { echo "Phase 5 test failed on existing data"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261220000015_members_logo_down.sql >/dev/null
[ "$(snap15)" = "$D15" ] && [ "$(acl)" = "$ACL15" ] || { echo "0015 rollback changed data, member policy or grants"; exit 1; }
$PSQL -d la_dbtest -f migrations/20261220000015_members_logo.sql >/dev/null
echo "✓ 0015 on existing data: Phase 5 test passes, rollback restores members, policy + grants; re-apply OK"

# ===== migration 0016: supplier / location contacts, stages for every vehicle =====
snap16() { $PSQL -At -d la_dbtest -c "select md5(string_agg(t, '|' order by t)) from (
  select (to_jsonb(s) - 'company_name' - 'contact_name' - 'contact_phone')::text t from suppliers s
  union all select (to_jsonb(l) - 'contact_name' - 'contact_phone' - 'map_url')::text from locations l
  union all select (to_jsonb(c) - 'map_url')::text from customers c
  union all select to_jsonb(b)::text from bookings b union all select to_jsonb(u)::text from booking_units u
  union all select to_jsonb(a)::text from audit_logs a
  union all select conname || pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.booking_units'::regclass
  union all select tgname || tgenabled::text from pg_trigger where not tgisinternal
  union all select p.oid::regprocedure::text || md5(p.prosrc) from pg_proc p where p.proname in ('set_unit_stage', 'booking_units_brotex_check')) x"; }
D16=$(snap16); ACL16=$(acl)
$PSQL -d la_dbtest -f migrations/20261221000016_contacts_stages.sql >/dev/null
$PSQL -d la_dbtest -f tests/phase6_test.sql | grep -q "ALL PHASE 6 DATABASE TESTS PASSED" || { echo "Phase 6 test failed on existing data"; exit 1; }
$PSQL -d la_dbtest -f tests/brotex_test.sql | grep -q "ALL BROTEX DATABASE TESTS PASSED" || { echo "Brotex test failed after 0016 on existing data"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261221000016_contacts_stages_down.sql >/dev/null
[ "$(snap16)" = "$D16" ] && [ "$(acl)" = "$ACL16" ] || { echo "0016 rollback changed data, stage rules or grants"; exit 1; }
$PSQL -d la_dbtest -f migrations/20261221000016_contacts_stages.sql >/dev/null
echo "✓ 0016 on existing data: data untouched, Phase 6 + Brotex tests pass, rollback restores 0005 stage rules + grants; re-apply OK"

# ===== Production one-file install: same as the migrations, applies on an empty database, final check has no FAIL =====
EXPECT=$({ echo "-- TẤT CẢ migration 0001 → 0027 trong MỘT file, chỉ dùng cho database MỚI (Production)."; echo "-- Tạo tự động từ supabase/migrations (kiểm tra trong supabase/tests/run_db_tests.sh). Không sửa tay."; echo "-- Không chạy trên DEV (DEV đã có) và không chạy trên HUESA SMART FARM."; for f in migrations/*.sql; do echo; echo "-- ===== $(basename $f) ====="; cat "$f"; done; } | md5sum)
[ "$(md5sum < production/all_migrations_0001_0027.sql)" = "$EXPECT" ] || { echo "production/all_migrations_0001_0027.sql is out of date"; exit 1; }
sudo -u postgres dropdb --if-exists la_prodtest >/dev/null 2>&1; sudo -u postgres createdb la_prodtest
$PSQL -d la_prodtest -f tests/supabase_stub.sql >/dev/null 2>&1
$PSQL -d la_prodtest -f production/all_migrations_0001_0027.sql >/dev/null
$PSQL -At -d la_prodtest -f acceptance/prod_check_all.sql | grep -q '|FAIL|' && { echo "prod_check_all has FAIL"; exit 1; }
sudo -u postgres dropdb la_prodtest
echo "✓ Production one-file install up to date, applies on an empty database, final check passes"

# Brotex DEV acceptance scripts (brotex_1 snapshot -> 0005 -> brotex_2 verify -> rollback -> verify -> re-apply -> verify x2):
# no FAIL anywhere, the business/RLS part (D) ran, its test data left nothing behind, and sabotage is caught.
# a database without Phase 2A (wrong project) is refused
fresh la_dbtest
cat tests/supabase_stub.sql migrations/20261217000001_foundation.sql migrations/20261217000002_booking_save.sql | $PSQL -d la_dbtest >/dev/null
$PSQL -d la_dbtest -f acceptance/brotex_1_snapshot_before.sql >/dev/null 2>&1 && { echo "brotex_1 ran without 2A"; exit 1; }
fresh la_dbtest
cat tests/supabase_stub.sql migrations/20261217000001_foundation.sql migrations/20261217000002_booking_save.sql tests/roundtrip_seed.sql \
  migrations/20261218000003_reminders.sql migrations/20261218000004_revoke_truncate_anon_sequences.sql | $PSQL -d la_dbtest >/dev/null
$PSQL -d la_dbtest -f acceptance/brotex_1_snapshot_before.sql >/dev/null
$PSQL -d la_dbtest -f acceptance/brotex_1_snapshot_before.sql >/dev/null 2>&1 && { echo "brotex_1 ran twice"; exit 1; }
brx_left() { $PSQL -At -d la_dbtest -c "select (select count(*) from organizations where name like '[TEST] BRX %')
  + (select count(*) from auth.users where email like 'la-brx-%@example.invalid') + (select count(*) from bookings where customer_name like '[TEST] BRX%')
  + (select count(*) from customers where name like '[TEST] BRX%')"; }
bverify() {  # $1 = label, $2 = min number of PASS lines from part D, $3 = 1 when the A0 "after rollback" line must be there
  OUT=$($PSQL -At -F '|' -d la_dbtest -f acceptance/brotex_2_verify_after.sql)
  echo "$OUT" | grep -q '|FAIL|' && { echo "brotex verify FAILED ($1):"; echo "$OUT" | grep '|FAIL|'; exit 1; }
  echo "$OUT" | grep -q '|CẢNH BÁO|' && { echo "brotex verify warnings ($1):"; echo "$OUT" | grep '|CẢNH BÁO|'; exit 1; }
  [ "$(echo "$OUT" | grep -c '|D[0-9]\. .*|PASS|')" -ge "$2" ] || { echo "Brotex part D did not run ($1)"; echo "$OUT"; exit 1; }
  [ "$3" = 1 ] && { echo "$OUT" | grep -q '|A0\. .*|PASS|' || { echo "A0 missing after rollback"; exit 1; }; }
  [ "$(brx_left)" = "0" ] || { echo "Brotex test data left behind ($1)"; exit 1; }
}
bverify "before 0005" 0 1
$PSQL -d la_dbtest -f migrations/20261218000005_brotex.sql >/dev/null; bverify "after 0005" 10 0
$PSQL -d la_dbtest -f acceptance/brotex_1_snapshot_before.sql >/dev/null 2>&1 && { echo "brotex_1 ran after 0005"; exit 1; }
$PSQL -d la_dbtest -f rollback/20261218000005_brotex_down.sql >/dev/null; bverify "after 0005 rollback" 0 1
$PSQL -d la_dbtest -f migrations/20261218000005_brotex.sql >/dev/null; bverify "after 0005 re-apply" 10 0; bverify "run again" 10 0
# new [TEST] data after migration is allowed; an old row edited later is a warning; an old row changed in place / deleted is a FAIL
OUT=$( { echo "begin; set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
  select public.save_booking((select id from organizations limit 1), '{\"transport_type\":\"Domestic\",\"customer_name\":\"[TEST] mới\"}', '[{\"container_no\":\"TESTNEW0001\"}]');
  reset role;"; cat acceptance/brotex_2_verify_after.sql; echo "rollback;"; } | $PSQL -At -F '|' -d la_dbtest 2>&1 )
echo "$OUT" | grep -q '|B\. Bảng bookings|PASS|.*thêm 1 dòng mới' || { echo "new booking not reported as new row"; echo "$OUT" | grep 'B\. Bảng'; exit 1; }
echo "$OUT" | grep -q '|FAIL|' && { echo "new booking made verify FAIL"; exit 1; }
OUT=$( { echo "begin; update bookings set internal_notes = 'sửa' where id = (select id from bookings order by created_at limit 1);"; cat acceptance/brotex_2_verify_after.sql; echo "rollback;"; } | $PSQL -At -F '|' -d la_dbtest 2>&1 )
echo "$OUT" | grep -q '|B\. Bảng bookings|CẢNH BÁO|' || { echo "edited old booking not a warning"; echo "$OUT" | grep 'B\. Bảng bookings'; exit 1; }
bcatch() {  # $1 = sabotage SQL, $2 = item expected to FAIL
  OUT=$( { echo "begin;"; echo "$1"; cat acceptance/brotex_2_verify_after.sql; echo "rollback;"; } | $PSQL -At -F '|' -d la_dbtest 2>&1 )
  echo "$OUT" | grep -q "|$2[^|]*|FAIL|" || { echo "brotex verify did NOT catch: $1 (expected $2 FAIL)"; echo "$OUT" | head -50; exit 1; }
}
bcatch "alter table bookings disable trigger user; update bookings set internal_notes = 'x', updated_at = '2000-01-01' where id = (select id from bookings limit 1); alter table bookings enable trigger user;" "B. Bảng bookings"
bcatch "alter table audit_logs disable trigger user; delete from audit_logs where id = (select min(id) from audit_logs); alter table audit_logs enable trigger user;" "B. Bảng audit_logs"
bcatch "create or replace function public.anchor_days(p_packed timestamptz, p_delivered timestamptz) returns integer language sql stable as \$\$ select (p_delivered::date - p_packed::date - 1) \$\$;" "A1"
bcatch "alter table public.unit_trips disable trigger unit_trips_no_delete;" "A4"
bcatch "alter view public.brotex_containers_v set (security_invoker = false);" "A7"
bcatch "grant select on public.unit_trips to anon;" "C1"
bcatch "grant select on public.brotex_containers_v to public;" "C1"
bcatch "grant delete on public.unit_trips to authenticated;" "C2"
bcatch "grant execute on function public.add_trip(uuid, text, timestamptz, text, text, text, text, text) to anon;" "C3"
bcatch "create policy leak on public.unit_trips for select to authenticated using (true);" "D8"
bcatch "drop policy unit_trips_update on public.unit_trips; create policy unit_trips_update on public.unit_trips for update to authenticated using (public.is_member(org_id));" "D7"
bcatch "alter table public.booking_units drop constraint booking_units_stage_delivered;" "A5"
bcatch "alter table public.unit_trips drop constraint unit_trips_replaced_needs_link;" "A5"
echo "✓ Brotex DEV acceptance scripts: snapshot refuses twice / after 0005; PASS before, after 0005, after rollback, after re-apply, twice; test data fully undone; new rows allowed, later edits warned; catches changed/deleted old rows, wrong function, disabled trigger, view without security_invoker, anon/PUBLIC/DELETE grants, leaking read/update policies, missing constraints"

# Two people change the same driver at the same moment: one wins, the other is told to reload; no duplicate, no orphan.
fresh la_brx
cat tests/supabase_stub.sql migrations/*.sql | $PSQL -d la_brx >/dev/null
$PSQL -d la_brx >/dev/null <<'SQL'
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
select public.bootstrap_organization('[TEST] Org A', 'owner@a.test');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.save_booking((select id from organizations), '{"transport_type":"Domestic","customer_name":"[TEST] BROTEX"}',
  '[{"container_no":"TESTBRX0009"}]', '[{"kind":"customer","name":"[TEST] BROTEX"}]');
update customers set flow = 'brotex_cotton';
select public.add_trip((select id from booking_units), 'deliver', now(), 'NVT', 'Tài xế 1', '0901', '51C-1');
SQL
TRIP=$($PSQL -At -d la_brx -c "select id from unit_trips")
for i in $(seq 1 8); do
  $PSQL -At -d la_brx -c "set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
    select public.replace_trip('$TRIP', 1, 'NVT', 'Tài xế mới $i', '090$i', '51C-$i')" > /tmp/brx_$i.out 2>&1 &
done
wait
OKS=$(grep -l '"state": "active"' /tmp/brx_*.out | wc -l); CONF=$(grep -l 'CONFLICT' /tmp/brx_*.out | wc -l)
STATE=$($PSQL -At -d la_brx -c "select string_agg(state, ',' order by trip_no) from unit_trips")
LINK=$($PSQL -At -d la_brx -c "select count(*) from unit_trips o join unit_trips n on n.id = o.replaced_by where n.trip_no = 2")
DRV=$($PSQL -At -d la_brx -c "select u.driver_name = t.driver_name from booking_units u join unit_trips t on t.unit_id = u.id and t.state = 'active'")
rm -f /tmp/brx_*.out
[ "$OKS" = "1" ] && [ "$CONF" = "7" ] && [ "$STATE" = "replaced,active" ] && [ "$LINK" = "1" ] && [ "$DRV" = "t" ] \
  || { echo "concurrent replace_trip: ok=$OKS conflict=$CONF states=$STATE link=$LINK driver=$DRV"; exit 1; }
sudo -u postgres dropdb la_brx
echo "✓ 8 simultaneous driver changes on one trip: exactly 1 succeeds, 7 told to reload; 2 rows (Đã thay → Đang thực hiện), linked, driver copied"
sudo -u postgres dropdb la_dbtest
echo "ALL DB SUITES DONE"
