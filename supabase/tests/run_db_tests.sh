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
sudo -u postgres dropdb la_dbtest
echo "ALL DB SUITES DONE"
