#!/usr/bin/env bash
# Latihan pemulihan: pulihkan cadangan ke database sementara di kontainer LOKAL, bandingkan, lalu hapus database sementaranya.
# bash scripts/uji-pulih.sh backup/aptrg-....dump
set -euo pipefail
F="${1:?Sebutkan berkas cadangan}"; C=supabase_db_aptrg-finance; DB=aptrg_pulih
psql() { docker exec -i "$C" psql -U supabase_admin -v ON_ERROR_STOP=1 -qAt "$@"; }
psql -d postgres -c "drop database if exists $DB" -c "create database $DB template template0"
trap 'psql -d postgres -c "drop database if exists $DB"' EXIT
psql -d $DB -c 'drop schema public; create schema extensions; create extension pgcrypto schema extensions'
docker exec -i "$C" pg_restore -U supabase_admin -d $DB --no-owner --exit-on-error < "$F"
psql -d $DB <<'SQL'
select 'transaksi: ' || count(*) from public.transactions
union all select 'berkas: ' || count(*) from public.files
union all select 'akun: ' || count(*) from auth.users
union all select 'kas: ' || coalesce(sum(amount), 0) from public.ledger_entries
union all select 'tabel tanpa RLS: ' || count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
union all select 'total tidak sama dengan alokasi: ' || count(*) from public.transactions t where t.total <> (select sum(a.amount) from public.transaction_allocations a where a.transaction_id = t.id and a.version = t.version);
SQL
