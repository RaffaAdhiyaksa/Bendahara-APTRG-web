-- Akses tertutup secara default. Tamu (anon) tidak punya hak apa pun di skema public.

do $$ declare r record; begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', r.tablename);
  end loop;
end $$;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema app from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

grant select, insert, update, delete on all tables in schema public to service_role;
-- Buku kas dan audit hanya bisa ditambah, juga bagi server.
revoke update, delete, truncate on public.ledger_entries, public.ledger_allocations, public.audit_log from service_role;
grant execute on all functions in schema public to service_role;

-- Bendahara aktif boleh membaca tabel kerja, tidak pernah menulis langsung.
grant usage on schema app to authenticated;
grant execute on function app.is_staff(), app.has_perm(text) to authenticated;
do $$ declare t text; begin
  foreach t in array array['periods', 'teams', 'settings', 'profiles', 'role_permissions', 'transactions', 'transaction_items',
    'transaction_allocations', 'transaction_files', 'transaction_versions', 'late_decisions', 'files', 'payments', 'incomes',
    'ledger_entries', 'ledger_allocations', 'budgets', 'bank_imports', 'bank_mutations', 'audit_log', 'outbox'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy staff_read on public.%I for select to authenticated using ((select app.is_staff()))', t);
  end loop;
end $$;
-- Tanpa grant maupun kebijakan: transaction_secrets, upload_sessions, google_connection, rate_limits, sync_lock, period_counters.

grant execute on function
  public.record_transaction(jsonb), public.review_transaction(uuid, integer, text, text), public.decide_late(uuid, text, bigint, text),
  public.claim_payment(uuid, text), public.release_payment(uuid, text), public.record_payment(jsonb), public.ingest_form_payment(jsonb),
  public.resolve_payment(uuid, text, text, bigint), public.reverse_payment(uuid, text, boolean), public.reveal_account(uuid),
  public.set_opening_balance(bigint, text), public.record_income(jsonb), public.decide_income(uuid, text, text),
  public.set_budget(text, bigint, text), public.import_mutations(text, jsonb), public.mutation_candidates(uuid),
  public.resolve_mutation(uuid, text, uuid, text), public.save_settings(text, text, boolean, boolean),
  public.save_team(text, text, integer, boolean), public.set_role_permission(text, text, boolean),
  public.dashboard_summary(), public.list_transactions(jsonb), public.get_transaction(uuid), public.retry_jobs()
to authenticated;
