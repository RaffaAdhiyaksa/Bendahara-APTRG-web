-- APTRG Finance: skema inti. Rupiah selalu bigint, waktu audit selalu UTC (timestamptz),
-- tanggal kalender selalu date dalam arti Asia/Jakarta.

create schema if not exists app;
revoke all on schema app from public;

-- ---------- Referensi ----------
create table public.periods (
  id text primary key check (id ~ '^[0-9]{4}-[0-9]{4}$'),
  label text not null,
  code text not null unique check (code ~ '^[0-9]{4}$'),
  active boolean not null default false
);
create unique index periods_one_active on public.periods (active) where active;

create table public.period_counters (
  period_id text not null references public.periods,
  kind text not null check (kind in ('REIMBURSE', 'LANGSUNG')),
  last_no integer not null default 0,
  primary key (period_id, kind)
);

create table public.teams (
  id text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  name text not null unique check (length(btrim(name)) between 2 and 60),
  position integer not null,
  active boolean not null default true
);

create table public.settings (
  id boolean primary key default true check (id),
  treasurer_wa text check (treasurer_wa ~ '^62[0-9]{8,13}$'),
  late_policy text check (length(late_policy) <= 500),
  mfa_required boolean not null default false,
  form_b1_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

-- ---------- Akun bendahara ----------
create table public.profiles (
  user_id uuid primary key references auth.users on delete restrict,
  username text not null unique check (username ~ '^[a-z0-9._-]{3,32}$'),
  display_name text not null check (length(btrim(display_name)) between 2 and 80),
  role text not null check (role in ('B1', 'B2')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.role_permissions (
  role text not null check (role in ('B1', 'B2')),
  permission text not null check (permission in
    ('tinjau', 'bayar', 'lihat_rekening', 'catat', 'anggaran', 'rekonsiliasi', 'konfigurasi')),
  primary key (role, permission)
);

-- ---------- Transaksi ----------
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  kind text not null check (kind in ('REIMBURSE', 'LANGSUNG')),
  period_id text not null references public.periods,
  version integer not null default 1 check (version > 0),
  buyer_name text not null check (length(btrim(buyer_name)) between 2 and 80),
  contact_wa text check (contact_wa ~ '^62[0-9]{8,13}$'),
  purpose text not null check (length(btrim(purpose)) between 3 and 200),
  purchase_date date not null,
  first_submitted_at timestamptz not null,
  is_late boolean not null default false,
  late_reason text check (length(late_reason) <= 500),
  total bigint not null check (total > 0 and total <= 1000000000000),
  review_status text not null check (review_status in ('MENUNGGU', 'PERLU_REVISI', 'DISETUJUI', 'DITOLAK')),
  review_reason text check (length(review_reason) <= 500),
  payment_status text not null default 'BELUM_DIBAYAR'
    check (payment_status in ('BELUM_DIBAYAR', 'DIPROSES', 'PERLU_REKONSILIASI', 'DIBAYAR', 'DIBATALKAN')),
  payment_mode text check (payment_mode in ('MANDIRI', 'FORM_B1', 'LANGSUNG')),
  claimed_by uuid references public.profiles,
  claimed_at timestamptz,
  recipient_bank text check (length(recipient_bank) between 2 and 40),
  recipient_name text check (length(recipient_name) between 2 and 80),
  recipient_last4 text check (recipient_last4 ~ '^[0-9]{1,4}$'),
  fund_source text check (length(fund_source) between 2 and 80),
  duplicate_note text check (length(duplicate_note) <= 500),
  created_by uuid references public.profiles,
  updated_at timestamptz not null default now(),
  check (not is_late or length(btrim(coalesce(late_reason, ''))) >= 5),
  check (kind = 'LANGSUNG' or (recipient_bank is not null and recipient_name is not null and recipient_last4 is not null)),
  check (kind = 'REIMBURSE' or (fund_source is not null and created_by is not null)),
  check ((payment_status = 'DIPROSES') = (claimed_by is not null)),
  check (payment_status in ('BELUM_DIBAYAR', 'DIBATALKAN') or review_status = 'DISETUJUI')
);
create index transactions_queue on public.transactions (review_status, payment_status, first_submitted_at);
create index transactions_period_date on public.transactions (period_id, purchase_date desc);
create index transactions_similar on public.transactions (total, purchase_date);

-- Rahasia per transaksi. Tidak ada peran klien yang boleh membaca tabel ini.
create table public.transaction_secrets (
  transaction_id uuid primary key references public.transactions on delete cascade,
  idempotency_key uuid not null unique,
  payload_hash text not null,
  tracking_hash text unique,
  account_cipher text,
  revision_key uuid
);

create table public.upload_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  transaction_id uuid references public.transactions on delete cascade,
  created_by uuid references public.profiles,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table public.files (
  id uuid primary key default gen_random_uuid(),
  upload_session_id uuid references public.upload_sessions on delete set null,
  transaction_id uuid references public.transactions on delete restrict,
  kind text not null check (kind in ('NOTA', 'ACC_KAPTEN', 'INVOICE', 'BUKTI_BAYAR')),
  status text not null default 'MENUNGGU' check (status in ('MENUNGGU', 'TERVERIFIKASI', 'TERLAMPIR')),
  storage_path text not null unique,
  in_storage boolean not null default true,
  original_name text not null check (length(original_name) between 1 and 150),
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  md5 text,
  sha256 text,
  drive_file_id text unique,
  drive_verified_at timestamptz,
  created_at timestamptz not null default now(),
  check (status = 'MENUNGGU' or (md5 is not null and sha256 is not null)),
  check ((status = 'TERLAMPIR') = (transaction_id is not null)),
  check (in_storage or drive_verified_at is not null)
);
create index files_transaction on public.files (transaction_id);
create index files_orphan on public.files (created_at) where transaction_id is null;

create table public.transaction_items (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions on delete cascade,
  version integer not null,
  position integer not null check (position between 1 and 50),
  name text not null check (length(btrim(name)) between 1 and 120),
  qty numeric(12, 3) not null check (qty > 0),
  unit text not null check (length(btrim(unit)) between 1 and 20),
  unit_price bigint not null check (unit_price > 0),
  subtotal bigint not null check (subtotal > 0),
  receipt_file_id uuid not null references public.files,
  unique (transaction_id, version, position),
  check (subtotal = round(qty * unit_price))
);

create table public.transaction_allocations (
  transaction_id uuid not null references public.transactions on delete cascade,
  version integer not null,
  team_id text not null references public.teams,
  position integer not null check (position between 1 and 3),
  amount bigint not null check (amount >= 0),
  primary key (transaction_id, version, team_id),
  unique (transaction_id, version, position)
);
create index allocations_team on public.transaction_allocations (team_id);

create table public.transaction_files (
  transaction_id uuid not null references public.transactions on delete cascade,
  version integer not null,
  file_id uuid not null references public.files,
  primary key (transaction_id, version, file_id)
);

create table public.transaction_versions (
  transaction_id uuid not null references public.transactions on delete cascade,
  version integer not null,
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  primary key (transaction_id, version)
);

-- Sanksi keterlambatan adalah keputusan bendahara, bukan arus kas.
create table public.late_decisions (
  transaction_id uuid primary key references public.transactions on delete cascade,
  decision text not null check (decision in ('TANPA_SANKSI', 'SANKSI')),
  amount bigint check (amount > 0),
  note text not null check (length(btrim(note)) between 5 and 500),
  decided_by uuid not null references public.profiles,
  decided_at timestamptz not null default now(),
  check (decision = 'SANKSI' or amount is null)
);

-- ---------- Pembayaran dan buku kas ----------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions,
  method text not null check (method in ('MANDIRI', 'FORM_B1', 'LANGSUNG')),
  amount bigint not null check (amount > 0),
  paid_on date not null,
  reference text check (length(reference) <= 80),
  proof_file_id uuid references public.files,
  proof_url text check (proof_url ~ '^https://drive\.google\.com/'),
  note text check (length(note) <= 500),
  status text not null check (status in ('TERKONFIRMASI', 'PERLU_REKONSILIASI', 'DIBATALKAN', 'DIBALIK')),
  issues text[] not null default '{}',
  idempotency_key text not null unique,
  resolution_reason text check (length(resolution_reason) <= 500),
  resolved_by uuid references public.profiles,
  resolved_at timestamptz,
  created_by uuid not null references public.profiles,
  created_at timestamptz not null default now(),
  check (proof_file_id is not null or proof_url is not null)
);
-- Satu transaksi hanya punya satu pembayaran yang berlaku.
create unique index payments_one_live on public.payments (transaction_id)
  where status in ('TERKONFIRMASI', 'PERLU_REKONSILIASI');
create index payments_match on public.payments (amount, paid_on);

create table public.incomes (
  id uuid primary key default gen_random_uuid(),
  period_id text not null references public.periods,
  amount bigint not null check (amount > 0 and amount <= 1000000000000),
  received_on date not null,
  source text not null check (length(btrim(source)) between 2 and 120),
  reference text check (length(reference) <= 80),
  note text check (length(note) <= 500),
  status text not null default 'MENUNGGU' check (status in ('MENUNGGU', 'TERVERIFIKASI', 'DIBATALKAN')),
  created_by uuid not null references public.profiles,
  verified_by uuid references public.profiles,
  created_at timestamptz not null default now()
);

create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  period_id text not null references public.periods,
  category text not null check (category in ('SALDO_AWAL', 'PEMASUKAN', 'REIMBURSE', 'LANGSUNG')),
  amount bigint not null check (amount <> 0),
  occurred_on date not null,
  payment_id uuid references public.payments,
  income_id uuid references public.incomes,
  reverses_id uuid unique references public.ledger_entries,
  reason text,
  created_by uuid not null references public.profiles,
  created_at timestamptz not null default now(),
  check ((category in ('REIMBURSE', 'LANGSUNG')) = (payment_id is not null)),
  check ((category = 'PEMASUKAN') = (income_id is not null)),
  check (reverses_id is null or length(btrim(reason)) >= 5)
);
create unique index ledger_payment_once on public.ledger_entries (payment_id) where reverses_id is null;
create unique index ledger_income_once on public.ledger_entries (income_id) where reverses_id is null;
create index ledger_period on public.ledger_entries (period_id, category);

create table public.ledger_allocations (
  entry_id uuid not null references public.ledger_entries,
  team_id text not null references public.teams,
  amount bigint not null,
  primary key (entry_id, team_id)
);

create table public.budgets (
  period_id text not null references public.periods,
  team_id text not null references public.teams,
  amount bigint not null check (amount >= 0 and amount <= 1000000000000),
  updated_at timestamptz not null default now(),
  primary key (period_id, team_id)
);

-- ---------- Mutasi bank ----------
create table public.bank_imports (
  id uuid primary key default gen_random_uuid(),
  file_name text not null check (length(file_name) between 1 and 150),
  row_count integer not null,
  inserted_count integer not null default 0,
  created_by uuid not null references public.profiles,
  created_at timestamptz not null default now()
);

create table public.bank_mutations (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.bank_imports,
  occurred_on date not null,
  direction text not null check (direction in ('MASUK', 'KELUAR')),
  amount bigint not null check (amount > 0),
  description text not null default '' check (length(description) <= 500),
  reference text check (length(reference) <= 80),
  fingerprint text not null,
  ordinal integer not null,
  status text not null default 'BELUM_COCOK' check (status in ('BELUM_COCOK', 'AMBIGU', 'COCOK', 'DIABAIKAN')),
  payment_id uuid unique references public.payments,
  income_id uuid unique references public.incomes,
  note text check (length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (fingerprint, ordinal),
  check ((status = 'COCOK') = (payment_id is not null or income_id is not null)),
  check (payment_id is null or income_id is null)
);

-- ---------- Audit, outbox, integrasi, pembatas laju ----------
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  actor_label text not null,
  action text not null,
  entity text not null,
  entity_id text not null,
  detail jsonb not null default '{}'
);
create index audit_entity on public.audit_log (entity, entity_id, id);

create table public.outbox (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('TRANSAKSI', 'BERKAS', 'PEMASUKAN')),
  entity_id uuid not null,
  revision integer not null default 1,
  status text not null default 'MENUNGGU' check (status in ('MENUNGGU', 'DIKERJAKAN', 'SELESAI', 'GAGAL')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_until timestamptz,
  last_error text,
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  unique (kind, entity_id)
);
create index outbox_due on public.outbox (status, next_attempt_at);

create table public.sync_lock (
  id boolean primary key default true check (id),
  holder uuid,
  until timestamptz not null default '-infinity'
);

create table public.google_connection (
  id boolean primary key default true check (id),
  refresh_cipher text not null,
  scopes text not null,
  account_email text not null,
  spreadsheet_id text,
  root_folder_id text,
  connected_at timestamptz not null default now()
);

create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 1,
  primary key (key, window_start)
);

-- ---------- Penjaga integritas ----------
create function app.forbid_change() returns trigger language plpgsql as $$
begin
  raise exception 'TIDAK_BOLEH_DIUBAH|Catatan % hanya boleh ditambah.', tg_table_name;
end $$;
create trigger ledger_append_only before update or delete on public.ledger_entries
  for each row execute function app.forbid_change();
create trigger ledger_alloc_append_only before update or delete on public.ledger_allocations
  for each row execute function app.forbid_change();
create trigger audit_append_only before update or delete on public.audit_log
  for each row execute function app.forbid_change();

-- Item, alokasi, dan total versi berjalan harus sama persis saat commit.
create function app.check_totals() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_items bigint; v_alloc bigint; v_total bigint; v_version int;
begin
  select total, version into v_total, v_version from public.transactions where id = new.id;
  if not found then return null; end if;
  select sum(subtotal) into v_items from public.transaction_items where transaction_id = new.id and version = v_version;
  select sum(amount) into v_alloc from public.transaction_allocations where transaction_id = new.id and version = v_version;
  if v_items is distinct from v_total or v_alloc is distinct from v_total then
    raise exception 'TOTAL_TIDAK_SEIMBANG|Total, item, dan alokasi tidak sama.';
  end if;
  return null;
end $$;
create constraint trigger transactions_balanced after insert or update on public.transactions
  deferrable initially deferred for each row execute function app.check_totals();

create function app.enqueue(p_kind text, p_entity uuid) returns void language sql security definer set search_path = '' as $$
  insert into public.outbox as o (kind, entity_id) values (p_kind, p_entity)
  on conflict (kind, entity_id) do update
    set revision = o.revision + 1, attempts = 0, next_attempt_at = now(),
        status = case when o.status = 'DIKERJAKAN' then o.status else 'MENUNGGU' end;
$$;
create function app.outbox_trigger() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'transactions' then
    perform app.enqueue('TRANSAKSI', new.id);
  elsif tg_table_name = 'payments' then
    perform app.enqueue('TRANSAKSI', new.transaction_id);
  elsif tg_table_name = 'incomes' then
    perform app.enqueue('PEMASUKAN', new.id);
  elsif new.transaction_id is not null then
    if tg_op = 'INSERT' or old.transaction_id is null then
      perform app.enqueue('BERKAS', new.id);
    elsif new.drive_file_id is distinct from old.drive_file_id then
      perform app.enqueue('TRANSAKSI', new.transaction_id);
    end if;
  end if;
  return null;
end $$;
create trigger outbox_transactions after insert or update on public.transactions
  for each row execute function app.outbox_trigger();
create trigger outbox_payments after insert or update on public.payments
  for each row execute function app.outbox_trigger();
create trigger outbox_incomes after insert or update on public.incomes
  for each row execute function app.outbox_trigger();
create trigger outbox_files after insert or update on public.files
  for each row execute function app.outbox_trigger();

-- ---------- Data acuan (MASTER_BENDAHARA F9:F19) ----------
insert into public.periods (id, label, code, active) values ('2026-2027', '2026/2027', '2627', true);
insert into public.teams (id, name, position) values
  ('fw', 'FW', 1), ('rp', 'RP', 2), ('vtol', 'VTOL', 3), ('lela', 'LELA', 4),
  ('tubitak-technofest', 'TUBITAK / TECHNOFEST', 5),
  ('divisi-mekanik', 'DIVISI MEKANIK', 6), ('divisi-sistem', 'DIVISI SISTEM', 7),
  ('divisi-gcs', 'DIVISI GCS', 8), ('divisi-non-tech', 'DIVISI NON TECH', 9),
  ('magang', 'MAGANG', 10), ('umum', 'UMUM', 11);
insert into public.settings default values;
insert into public.sync_lock default values;
insert into public.role_permissions (role, permission) values
  ('B1', 'bayar'), ('B1', 'lihat_rekening'), ('B1', 'catat'),
  ('B2', 'tinjau'), ('B2', 'catat'), ('B2', 'anggaran'), ('B2', 'rekonsiliasi'), ('B2', 'konfigurasi');

-- Bucket bukti privat. Tanpa kebijakan di storage.objects, hanya service role yang bisa mengakses.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bukti', 'bukti', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false;
