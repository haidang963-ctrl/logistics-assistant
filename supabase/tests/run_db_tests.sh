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

# DEV acceptance scripts (snapshot -> migrate -> verify -> rollback -> verify -> migrate -> verify): every line PASS
fresh la_dbtest
cat tests/supabase_stub.sql migrations/20261217000001_foundation.sql migrations/20261217000002_booking_save.sql \
  tests/roundtrip_seed.sql | $PSQL -d la_dbtest >/dev/null
$PSQL -d la_dbtest -f acceptance/2a_1_snapshot_before.sql >/dev/null
for f in migrations/20261218000003_reminders.sql rollback/20261218000003_reminders_down.sql migrations/20261218000003_reminders.sql; do
  $PSQL -d la_dbtest -f $f >/dev/null
  OUT=$($PSQL -At -F '|' -d la_dbtest -f acceptance/2a_2_verify_after.sql)
  echo "$OUT" | grep -q '|FAIL|\||CHECK|' && { echo "acceptance verify failed after $f:"; echo "$OUT"; exit 1; }
done
echo "✓ DEV acceptance scripts: snapshot + verify after migration, rollback and re-apply all PASS"
sudo -u postgres dropdb la_dbtest
echo "ALL DB SUITES DONE"
