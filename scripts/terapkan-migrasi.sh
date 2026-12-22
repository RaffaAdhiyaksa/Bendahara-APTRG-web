#!/usr/bin/env bash
# Bangun ulang skema di database LOKAL (kontainer Supabase CLI) dalam hitungan detik. Menghapus data lokal.
set -euo pipefail
C=supabase_db_aptrg-finance
psql() { docker exec -i "$C" psql -U postgres -v ON_ERROR_STOP=1 -q "$@"; }
psql <<'SQL'
set client_min_messages = warning;
drop schema if exists app cascade;
drop schema public cascade;
create schema public;
grant usage on schema public to anon, authenticated, service_role;
delete from auth.users;
SQL
for f in supabase/migrations/*.sql; do echo "- $f"; psql -1 < "$f"; done
psql -c "notify pgrst, 'reload schema'"
