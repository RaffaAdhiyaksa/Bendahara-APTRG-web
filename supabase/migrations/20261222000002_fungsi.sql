-- Semua perubahan data lewat fungsi di bawah. Galat bisnis memakai format 'KODE|Pesan'.

-- ---------- Hitungan murni ----------
create function app.wib_date(ts timestamptz) returns date language sql immutable as
  $$ select (ts at time zone 'Asia/Jakarta')::date $$;

-- Beli 10 Januari: batasnya 15 Januari 23.59 WIB, mulai 16 Januari terlambat.
create function app.is_late(p_purchase date, p_submitted timestamptz) returns boolean language sql immutable as
  $$ select app.wib_date(p_submitted) > p_purchase + 5 $$;

-- Bagi rata, sisa Rp1 diberikan ke posisi terdepan.
create function app.split_amount(p_total bigint, p_n integer) returns table (pos integer, amount bigint)
language sql immutable as
  $$ select i, p_total / p_n + case when i <= p_total % p_n then 1 else 0 end from generate_series(1, p_n) i $$;

create function app.norm_ref(t text) returns text language sql immutable as
  $$ select nullif(upper(regexp_replace(coalesce(t, ''), '[^A-Za-z0-9]', '', 'g')), '') $$;

-- ---------- Otorisasi ----------
create function app.is_staff() returns boolean language sql stable security definer set search_path = '' as
  $$ select exists (select 1 from public.profiles where user_id = auth.uid() and active) $$;

create function app.has_perm(p text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles pr join public.role_permissions rp on rp.role = pr.role
                 where pr.user_id = auth.uid() and pr.active and rp.permission = p)
$$;

create function app.require_perm(p text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_perm(p) then raise exception 'TIDAK_BERWENANG|Akun kamu tidak punya hak untuk tindakan ini.'; end if;
end $$;

-- Tindakan sensitif butuh MFA bila diwajibkan atau bila akun sudah mendaftarkan MFA.
create function app.require_mfa() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' and (
    (select mfa_required from public.settings)
    or exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified')
  ) then raise exception 'BUTUH_MFA|Verifikasi kode autentikator dulu untuk tindakan ini.'; end if;
end $$;

create function app.audit(p_action text, p_entity text, p_id text, p_detail jsonb default '{}', p_label text default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor, actor_label, action, entity, entity_id, detail)
  values (auth.uid(), coalesce(p_label, (select display_name from public.profiles where user_id = auth.uid()), 'Sistem'),
          p_action, p_entity, p_id, p_detail)
$$;

create function app.need_reason(t text) returns text language plpgsql immutable as $$
begin
  if length(btrim(coalesce(t, ''))) < 5 then raise exception 'ALASAN_WAJIB|Tulis alasan minimal 5 karakter.'; end if;
  return btrim(t);
end $$;

-- ---------- Isi transaksi ----------
create function app.attach_file(p_file uuid, p_kind text, p_session uuid, p_tx uuid, p_version integer)
returns void language plpgsql security definer set search_path = '' as $$
declare f public.files;
begin
  select * into f from public.files where id = p_file for update;
  if not found or f.kind <> p_kind
     or not ((f.status = 'TERVERIFIKASI' and f.upload_session_id = p_session)
             or (f.status = 'TERLAMPIR' and f.transaction_id = p_tx)) then
    raise exception 'BERKAS_TIDAK_SAH|Ada berkas yang belum terunggah atau bukan milik sesi ini. Unggah ulang berkasnya.';
  end if;
  if f.status = 'TERVERIFIKASI' then
    update public.files set status = 'TERLAMPIR', transaction_id = p_tx where id = p_file;
  end if;
  insert into public.transaction_files values (p_tx, p_version, p_file) on conflict do nothing;
end $$;

create function app.items_total(p_items jsonb) returns bigint language sql immutable as $$
  select coalesce(sum(round((i ->> 'qty')::numeric * (i ->> 'unit_price')::bigint)), 0)::bigint
  from jsonb_array_elements(p_items) i
$$;

create function app.write_content(p_tx uuid, p_version integer, p jsonb, p_session uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_total bigint; v_n integer; v_kind text; r record;
begin
  select total, kind into v_total, v_kind from public.transactions where id = p_tx;
  if jsonb_array_length(p -> 'items') not between 1 and 50 then
    raise exception 'ISIAN_TIDAK_SAH|Isi 1 sampai 50 barang.';
  end if;
  select count(distinct t) into v_n from jsonb_array_elements_text(p -> 'team_ids') t;
  if v_n not between 1 and 3 or v_n <> jsonb_array_length(p -> 'team_ids') then
    raise exception 'ISIAN_TIDAK_SAH|Pilih satu sampai tiga tim yang berbeda.';
  end if;
  if exists (select 1 from jsonb_array_elements_text(p -> 'team_ids') t
             where not exists (select 1 from public.teams where id = t and active)) then
    raise exception 'ISIAN_TIDAK_SAH|Ada tim yang sudah tidak aktif. Pilih ulang.';
  end if;

  for r in select distinct (i ->> 'receipt_file_id')::uuid f from jsonb_array_elements(p -> 'items') i loop
    perform app.attach_file(r.f, 'NOTA', p_session, p_tx, p_version);
  end loop;
  if v_kind = 'REIMBURSE' or p ->> 'acc_file_id' is not null then
    perform app.attach_file((p ->> 'acc_file_id')::uuid, 'ACC_KAPTEN', p_session, p_tx, p_version);
  end if;
  for r in select distinct t::uuid f from jsonb_array_elements_text(coalesce(p -> 'invoice_file_ids', '[]')) t loop
    perform app.attach_file(r.f, 'INVOICE', p_session, p_tx, p_version);
  end loop;

  insert into public.transaction_items (transaction_id, version, position, name, qty, unit, unit_price, subtotal, receipt_file_id)
  select p_tx, p_version, n, btrim(i ->> 'name'), (i ->> 'qty')::numeric, btrim(i ->> 'unit'), (i ->> 'unit_price')::bigint,
         round((i ->> 'qty')::numeric * (i ->> 'unit_price')::bigint), (i ->> 'receipt_file_id')::uuid
  from jsonb_array_elements(p -> 'items') with ordinality x(i, n);

  insert into public.transaction_allocations (transaction_id, version, team_id, position, amount)
  select p_tx, p_version, t.id, t.pos, s.amount
  from (select t id, row_number() over (order by t collate "C")::int pos from jsonb_array_elements_text(p -> 'team_ids') t) t
  join app.split_amount(v_total, v_n) s on s.pos = t.pos;

  insert into public.transaction_versions (transaction_id, version, snapshot)
  select p_tx, p_version, jsonb_build_object(
    'buyer_name', t.buyer_name, 'purpose', t.purpose, 'purchase_date', t.purchase_date, 'total', t.total,
    'late_reason', t.late_reason, 'recipient_bank', t.recipient_bank, 'recipient_name', t.recipient_name,
    'recipient_last4', t.recipient_last4, 'team_ids', p -> 'team_ids', 'items', p -> 'items')
  from public.transactions t where t.id = p_tx;
end $$;

create function app.similar_transactions(p_buyer text, p_date date, p_total bigint, p_exclude uuid default null)
returns table (id uuid, code text, buyer_name text, purchase_date date, total bigint, review_status text, payment_status text)
language sql stable security definer set search_path = '' as $$
  select t.id, t.code, t.buyer_name, t.purchase_date, t.total, t.review_status, t.payment_status
  from public.transactions t
  where t.total = p_total and t.review_status <> 'DITOLAK' and t.payment_status <> 'DIBATALKAN'
    and t.id is distinct from p_exclude
    and (t.purchase_date = p_date
         or (lower(btrim(t.buyer_name)) = lower(btrim(p_buyer)) and abs(t.purchase_date - p_date) <= 7))
  order by t.first_submitted_at desc limit 5
$$;

-- Sengaja volatile: harus melihat baris yang baru ditulis di pernyataan yang sama.
create function app.receipt(p_tx uuid) returns jsonb language sql volatile security definer set search_path = '' as $$
  select jsonb_build_object('id', id, 'code', code, 'kind', kind, 'total', total, 'is_late', is_late, 'version', version,
    'submitted_at', first_submitted_at, 'review_status', review_status, 'payment_status', payment_status)
  from public.transactions where id = p_tx
$$;

create function app.create_transaction(p jsonb, p_actor uuid, p_now timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_key uuid := (p ->> 'idempotency_key')::uuid; v_session uuid := (p ->> 'upload_session_id')::uuid;
  v_kind text := p ->> 'kind'; v_date date := (p ->> 'purchase_date')::date;
  v_id uuid; v_hash text; v_owner uuid; v_period public.periods; v_no integer; v_total bigint; v_late boolean;
begin
  -- Double tap atau retry menunggu di sini, lalu menerima pengajuan yang sama.
  perform pg_advisory_xact_lock(hashtextextended(v_key::text, 0));
  select s.transaction_id, s.payload_hash, t.created_by into v_id, v_hash, v_owner
    from public.transaction_secrets s join public.transactions t on t.id = s.transaction_id where s.idempotency_key = v_key;
  if found then
    if v_hash <> p ->> 'payload_hash' or v_owner is distinct from p_actor then
      raise exception 'IDEMPOTENSI_BEDA|Pengajuan dengan kunci ini sudah tersimpan dengan isi berbeda. Muat ulang halaman.';
    end if;
    return v_id;
  end if;

  if not exists (select 1 from public.upload_sessions where id = v_session and expires_at > p_now
                 and transaction_id is null and created_by is not distinct from p_actor) then
    raise exception 'SESI_BERAKHIR|Sesi unggah sudah berakhir. Unggah ulang berkasnya.';
  end if;
  if v_date > app.wib_date(p_now) then raise exception 'TANGGAL_DEPAN|Tanggal pembelian tidak boleh di masa depan.'; end if;
  select * into v_period from public.periods where active;
  v_total := app.items_total(p -> 'items');
  if v_total <= 0 then raise exception 'ISIAN_TIDAK_SAH|Total harus lebih dari nol.'; end if;
  v_late := v_kind = 'REIMBURSE' and app.is_late(v_date, p_now);
  if v_late and length(btrim(coalesce(p ->> 'late_reason', ''))) < 5 then
    raise exception 'TERLAMBAT|Batas 5 hari sudah lewat. Tulis alasan keterlambatan.';
  end if;
  if p_actor is not null and length(btrim(coalesce(p ->> 'duplicate_note', ''))) < 5
     and exists (select 1 from app.similar_transactions(p ->> 'buyer_name', v_date, v_total)) then
    raise exception 'MUNGKIN_GANDA|Ada catatan serupa: %. Cek dulu, lalu tulis alasan bila memang berbeda.',
      (select string_agg(code, ', ') from app.similar_transactions(p ->> 'buyer_name', v_date, v_total));
  end if;

  insert into public.period_counters as c (period_id, kind, last_no) values (v_period.id, v_kind, 1)
    on conflict (period_id, kind) do update set last_no = c.last_no + 1 returning last_no into v_no;

  insert into public.transactions (code, kind, period_id, buyer_name, contact_wa, purpose, purchase_date, first_submitted_at,
    is_late, late_reason, total, review_status, recipient_bank, recipient_name, recipient_last4, fund_source, duplicate_note, created_by)
  values (case v_kind when 'REIMBURSE' then 'RB-' else 'PL-' end || v_period.code || '-' || lpad(v_no::text, 4, '0'),
    v_kind, v_period.id, btrim(p ->> 'buyer_name'), p ->> 'contact_wa', btrim(p ->> 'purpose'), v_date, p_now,
    v_late, case when v_late then btrim(p ->> 'late_reason') end, v_total,
    case v_kind when 'REIMBURSE' then 'MENUNGGU' else 'DISETUJUI' end,
    p -> 'recipient' ->> 'bank', p -> 'recipient' ->> 'name', p -> 'recipient' ->> 'last4',
    p ->> 'fund_source', nullif(btrim(p ->> 'duplicate_note'), ''), p_actor)
  returning id into v_id;
  insert into public.transaction_secrets (transaction_id, idempotency_key, payload_hash, tracking_hash, account_cipher)
  values (v_id, v_key, p ->> 'payload_hash', p ->> 'tracking_hash', p -> 'recipient' ->> 'cipher');
  if v_kind = 'REIMBURSE' and p -> 'recipient' ->> 'cipher' is null then
    raise exception 'ISIAN_TIDAK_SAH|Rekening tujuan wajib diisi.';
  end if;

  perform app.write_content(v_id, 1, p, v_session);
  perform app.audit('DIAJUKAN', 'transaksi', v_id::text, jsonb_build_object('versi', 1, 'total', v_total, 'terlambat', v_late),
    case when p_actor is null then 'Pemohon' end);
  return v_id;
end $$;

-- Tamu: hanya dipanggil server dengan service role.
create function public.submit_guest(p jsonb, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return app.receipt(app.create_transaction(p || '{"kind":"REIMBURSE"}', null, p_now));
end $$;

create function public.track_status(p_code text, p_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('code', t.code, 'total', t.total, 'is_late', t.is_late, 'submitted_at', t.first_submitted_at,
    'updated_at', t.updated_at, 'review_status', t.review_status, 'payment_status', t.payment_status,
    'reason', case when t.review_status in ('PERLU_REVISI', 'DITOLAK') then t.review_reason end)
  from public.transactions t join public.transaction_secrets s on s.transaction_id = t.id
  where t.code = p_code and s.tracking_hash = p_hash
$$;

create function public.open_revision(p_code text, p_hash text, p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.transactions; v_session uuid;
begin
  select tr.* into t from public.transactions tr join public.transaction_secrets s on s.transaction_id = tr.id
    where tr.code = p_code and s.tracking_hash = p_hash;
  if not found then raise exception 'TIDAK_DITEMUKAN|Kode atau token tidak cocok.'; end if;
  if t.review_status <> 'PERLU_REVISI' then raise exception 'BUKAN_REVISI|Pengajuan ini tidak sedang diminta revisi.'; end if;
  insert into public.upload_sessions (token_hash, transaction_id, expires_at)
    values (p_token_hash, t.id, now() + interval '2 hours') returning id into v_session;
  return jsonb_build_object('code', t.code, 'reason', t.review_reason, 'first_submitted_at', t.first_submitted_at,
    'buyer_name', t.buyer_name, 'contact_wa', t.contact_wa, 'purpose', t.purpose, 'purchase_date', t.purchase_date,
    'late_reason', t.late_reason, 'recipient_bank', t.recipient_bank, 'recipient_name', t.recipient_name,
    'recipient_last4', t.recipient_last4,
    'team_ids', (select jsonb_agg(team_id order by position) from public.transaction_allocations a
                 where a.transaction_id = t.id and a.version = t.version),
    'items', (select jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'unit', unit, 'unit_price', unit_price,
                 'receipt_file_id', receipt_file_id) order by position) from public.transaction_items i
              where i.transaction_id = t.id and i.version = t.version),
    'files', (select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.original_name) order by f.created_at)
              from public.transaction_files tf join public.files f on f.id = tf.file_id
              where tf.transaction_id = t.id and tf.version = t.version));
end $$;

create function public.revise_guest(p jsonb, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.transactions; v_session uuid := (p ->> 'upload_session_id')::uuid; v_tx uuid; v_total bigint;
  v_late boolean; v_date date := (p ->> 'purchase_date')::date;
begin
  select transaction_id into v_tx from public.upload_sessions where id = v_session and expires_at > p_now;
  if v_tx is null then raise exception 'SESI_BERAKHIR|Sesi revisi sudah berakhir. Buka lagi dari halaman Cek Status.'; end if;
  select * into t from public.transactions where id = v_tx for update;
  if exists (select 1 from public.transaction_secrets where transaction_id = v_tx and revision_key = (p ->> 'idempotency_key')::uuid) then
    return app.receipt(v_tx);
  end if;
  if t.review_status <> 'PERLU_REVISI' then raise exception 'BUKAN_REVISI|Pengajuan ini tidak sedang diminta revisi.'; end if;
  if v_date > app.wib_date(p_now) then raise exception 'TANGGAL_DEPAN|Tanggal pembelian tidak boleh di masa depan.'; end if;
  v_total := app.items_total(p -> 'items');
  if v_total <= 0 then raise exception 'ISIAN_TIDAK_SAH|Total harus lebih dari nol.'; end if;
  -- Tenggat selalu dihitung dari pengajuan pertama, bukan dari waktu revisi.
  v_late := app.is_late(v_date, t.first_submitted_at);
  if v_late and length(btrim(coalesce(p ->> 'late_reason', ''))) < 5 then
    raise exception 'TERLAMBAT|Batas 5 hari sudah lewat. Tulis alasan keterlambatan.';
  end if;
  update public.transactions set version = version + 1, buyer_name = btrim(p ->> 'buyer_name'), contact_wa = p ->> 'contact_wa',
    purpose = btrim(p ->> 'purpose'), purchase_date = v_date, is_late = v_late,
    late_reason = case when v_late then btrim(p ->> 'late_reason') end, total = v_total,
    review_status = 'MENUNGGU', review_reason = null,
    recipient_bank = p -> 'recipient' ->> 'bank', recipient_name = p -> 'recipient' ->> 'name',
    recipient_last4 = coalesce(p -> 'recipient' ->> 'last4', recipient_last4), updated_at = now()
    where id = v_tx;
  update public.transaction_secrets set revision_key = (p ->> 'idempotency_key')::uuid,
    account_cipher = coalesce(p -> 'recipient' ->> 'cipher', account_cipher) where transaction_id = v_tx;
  perform app.write_content(v_tx, t.version + 1, p, v_session);
  perform app.audit('DIREVISI', 'transaksi', v_tx::text,
    jsonb_build_object('versi', t.version + 1, 'total', v_total, 'total_lama', t.total), 'Pemohon');
  return app.receipt(v_tx);
end $$;

-- ---------- Peninjauan ----------
create function public.review_transaction(p_id uuid, p_version integer, p_decision text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.transactions; v_status text;
begin
  perform app.require_perm('tinjau');
  select * into t from public.transactions where id = p_id for update;
  if not found then raise exception 'TIDAK_DITEMUKAN|Pengajuan tidak ditemukan.'; end if;
  if t.kind <> 'REIMBURSE' then raise exception 'STATUS_BERUBAH|Transaksi langsung tidak melalui peninjauan.'; end if;
  if t.version <> p_version then raise exception 'STATUS_BERUBAH|Isi pengajuan sudah berubah. Muat ulang lalu cek lagi.'; end if;
  v_status := case p_decision when 'SETUJUI' then 'DISETUJUI' when 'MINTA_REVISI' then 'PERLU_REVISI' when 'TOLAK' then 'DITOLAK' end;
  if v_status is null then raise exception 'ISIAN_TIDAK_SAH|Keputusan tidak dikenal.'; end if;
  -- Persetujuan masih bisa ditarik selama belum ada yang memproses pembayaran.
  if not (t.review_status = 'MENUNGGU'
          or (t.review_status = 'DISETUJUI' and t.payment_status = 'BELUM_DIBAYAR' and v_status <> 'DISETUJUI')) then
    raise exception 'STATUS_BERUBAH|Status pengajuan sudah berubah. Muat ulang halaman.';
  end if;
  if v_status <> 'DISETUJUI' then p_reason := app.need_reason(p_reason); end if;
  update public.transactions set review_status = v_status, review_reason = nullif(btrim(p_reason), ''), updated_at = now() where id = p_id;
  perform app.audit(v_status, 'transaksi', p_id::text, jsonb_strip_nulls(jsonb_build_object('versi', t.version, 'alasan', nullif(btrim(p_reason), ''))));
end $$;

create function public.decide_late(p_id uuid, p_decision text, p_amount bigint, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_perm('tinjau');
  if not exists (select 1 from public.transactions where id = p_id and is_late) then
    raise exception 'ISIAN_TIDAK_SAH|Pengajuan ini tidak terlambat.';
  end if;
  insert into public.late_decisions values (p_id, p_decision, p_amount, app.need_reason(p_note), auth.uid(), now())
  on conflict (transaction_id) do update set decision = excluded.decision, amount = excluded.amount, note = excluded.note,
    decided_by = excluded.decided_by, decided_at = now();
  perform app.audit('KEPUTUSAN_TERLAMBAT', 'transaksi', p_id::text,
    jsonb_strip_nulls(jsonb_build_object('keputusan', p_decision, 'nominal', p_amount, 'alasan', btrim(p_note))));
end $$;

-- ---------- Pembayaran ----------
create function app.post_payment(p_payment uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_entry uuid; pay public.payments; t public.transactions; v_n integer;
begin
  select * into pay from public.payments where id = p_payment;
  select * into t from public.transactions where id = pay.transaction_id;
  insert into public.ledger_entries (period_id, category, amount, occurred_on, payment_id, created_by)
    values (t.period_id, t.kind, -pay.amount, pay.paid_on, pay.id, auth.uid()) returning id into v_entry;
  select count(*) into v_n from public.transaction_allocations where transaction_id = t.id and version = t.version;
  insert into public.ledger_allocations (entry_id, team_id, amount)
    select v_entry, a.team_id, -s.amount from public.transaction_allocations a
    join app.split_amount(pay.amount, v_n) s on s.pos = a.position
    where a.transaction_id = t.id and a.version = t.version;
  update public.transactions set payment_status = 'DIBAYAR', claimed_by = null, claimed_at = null, updated_at = now() where id = t.id;
end $$;

create function app.reverse_entry(p_entry uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare v_new uuid;
begin
  insert into public.ledger_entries (period_id, category, amount, occurred_on, payment_id, income_id, reverses_id, reason, created_by)
    select period_id, category, -amount, app.wib_date(now()), payment_id, income_id, id, app.need_reason(p_reason), auth.uid()
    from public.ledger_entries where id = p_entry returning id into v_new;
  insert into public.ledger_allocations select v_new, team_id, -amount from public.ledger_allocations where entry_id = p_entry;
end $$;

-- Dipanggil setelah baris transaksi dikunci. Data meragukan tidak menyentuh kas.
create function app.add_payment(t public.transactions, p jsonb, p_method text, p_issues text[] default '{}') returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_issues text[] := p_issues; v_amount bigint := (p ->> 'amount')::bigint; v_paid date := (p ->> 'paid_on')::date;
  v_ref text := nullif(btrim(p ->> 'reference'), '');
begin
  if v_paid > app.wib_date(now()) then raise exception 'TANGGAL_DEPAN|Tanggal bayar tidak boleh di masa depan.'; end if;
  if v_amount <> t.total then v_issues := v_issues || 'NOMINAL_BEDA'::text; end if;
  if v_paid < t.purchase_date then v_issues := v_issues || 'TANGGAL_JANGGAL'::text; end if;
  if v_ref is null and p_method = 'MANDIRI' then v_issues := v_issues || 'TANPA_REFERENSI'::text; end if;
  if v_ref is not null then
    perform pg_advisory_xact_lock(hashtextextended('ref:' || app.norm_ref(v_ref), 0));
    if exists (select 1 from public.payments where app.norm_ref(reference) = app.norm_ref(v_ref)
               and status in ('TERKONFIRMASI', 'PERLU_REKONSILIASI')) then
      v_issues := v_issues || 'REFERENSI_GANDA'::text;
    end if;
  end if;
  insert into public.payments (transaction_id, method, amount, paid_on, reference, proof_file_id, proof_url, note, status, issues, idempotency_key, created_by)
  values (t.id, p_method, v_amount, v_paid, v_ref, (p ->> 'proof_file_id')::uuid, p ->> 'proof_url', nullif(btrim(p ->> 'note'), ''),
    case when cardinality(v_issues) = 0 then 'TERKONFIRMASI' else 'PERLU_REKONSILIASI' end, v_issues, p ->> 'idempotency_key', auth.uid())
  returning id into v_id;
  if cardinality(v_issues) = 0 then
    perform app.post_payment(v_id);
    perform app.audit('DIBAYAR', 'transaksi', t.id::text, jsonb_build_object('nominal', v_amount, 'tanggal', v_paid, 'metode', p_method));
  else
    update public.transactions set payment_status = 'PERLU_REKONSILIASI', claimed_by = null, claimed_at = null, updated_at = now() where id = t.id;
    perform app.audit('PERLU_REKONSILIASI', 'transaksi', t.id::text, jsonb_build_object('nominal', v_amount, 'tagihan', t.total, 'masalah', v_issues));
  end if;
  return v_id;
end $$;

-- Bendahara mencatat reimburse atas nama anggota, atau pembelian langsung yang sudah dibayar.
create function public.record_transaction(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid; t public.transactions; v_session uuid := (p ->> 'upload_session_id')::uuid;
begin
  perform app.require_perm('catat');
  if p ->> 'kind' not in ('REIMBURSE', 'LANGSUNG') then raise exception 'ISIAN_TIDAK_SAH|Jenis transaksi tidak dikenal.'; end if;
  if p ->> 'kind' = 'LANGSUNG' then perform app.require_mfa(); end if;
  v_id := app.create_transaction(p, auth.uid(), now());
  select * into t from public.transactions where id = v_id for update;
  if t.kind = 'LANGSUNG' and not exists (select 1 from public.payments where transaction_id = v_id) then
    perform app.attach_file((p -> 'payment' ->> 'proof_file_id')::uuid, 'BUKTI_BAYAR', v_session, v_id, 1);
    update public.transactions set payment_mode = 'LANGSUNG' where id = v_id;
    perform app.add_payment(t, (p -> 'payment') || jsonb_build_object('idempotency_key', 'langsung:' || v_id), 'LANGSUNG');
  end if;
  return app.receipt(v_id);
end $$;

create function public.claim_payment(p_id uuid, p_mode text) returns void language plpgsql security definer set search_path = '' as $$
declare t public.transactions;
begin
  perform app.require_perm('bayar');
  if p_mode not in ('MANDIRI', 'FORM_B1') then raise exception 'ISIAN_TIDAK_SAH|Mode pembayaran tidak dikenal.'; end if;
  if p_mode = 'FORM_B1' and not (select form_b1_enabled from public.settings) then
    raise exception 'MODE_NONAKTIF|Mode form B1 belum diaktifkan. Menunggu integrasi Masteran.';
  end if;
  select * into t from public.transactions where id = p_id for update;
  if not found then raise exception 'TIDAK_DITEMUKAN|Pengajuan tidak ditemukan.'; end if;
  if t.payment_status = 'DIPROSES' and t.claimed_by = auth.uid() then return; end if;
  if t.payment_status = 'DIPROSES' then
    raise exception 'SEDANG_DIPROSES|% sedang memproses pembayaran ini.', (select display_name from public.profiles where user_id = t.claimed_by);
  end if;
  if t.review_status <> 'DISETUJUI' or t.payment_status <> 'BELUM_DIBAYAR' then
    raise exception 'STATUS_BERUBAH|Pengajuan ini tidak sedang menunggu pembayaran.';
  end if;
  update public.transactions set payment_status = 'DIPROSES', payment_mode = p_mode, claimed_by = auth.uid(), claimed_at = now(), updated_at = now() where id = p_id;
  perform app.audit('MULAI_BAYAR', 'transaksi', p_id::text, jsonb_build_object('mode', p_mode));
end $$;

create function public.release_payment(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare t public.transactions;
begin
  perform app.require_perm('bayar');
  p_reason := app.need_reason(p_reason);
  select * into t from public.transactions where id = p_id for update;
  if not found or t.payment_status <> 'DIPROSES' then raise exception 'STATUS_BERUBAH|Pembayaran ini tidak sedang diproses.'; end if;
  update public.transactions set payment_status = 'BELUM_DIBAYAR', payment_mode = null, claimed_by = null, claimed_at = null, updated_at = now() where id = p_id;
  perform app.audit('LEPAS_BAYAR', 'transaksi', p_id::text, jsonb_build_object('alasan', p_reason));
end $$;

create function public.record_payment(p jsonb) returns text language plpgsql security definer set search_path = '' as $$
declare t public.transactions; pay public.payments; v_session uuid := (p ->> 'upload_session_id')::uuid; v_id uuid;
begin
  perform app.require_perm('bayar');
  perform app.require_mfa();
  select * into t from public.transactions where id = (p ->> 'transaction_id')::uuid for update;
  if not found then raise exception 'TIDAK_DITEMUKAN|Pengajuan tidak ditemukan.'; end if;
  select * into pay from public.payments where idempotency_key = p ->> 'idempotency_key';
  if found and pay.transaction_id = t.id then return pay.status; end if;
  if t.payment_status <> 'DIPROSES' or t.claimed_by <> auth.uid() or t.payment_mode <> 'MANDIRI' then
    raise exception 'STATUS_BERUBAH|Ambil dulu pembayaran ini sebelum mencatat bukti transfer.';
  end if;
  if not exists (select 1 from public.upload_sessions where id = v_session and created_by = auth.uid() and expires_at > now()) then
    raise exception 'SESI_BERAKHIR|Sesi unggah sudah berakhir. Unggah ulang bukti transfer.';
  end if;
  perform app.attach_file((p ->> 'proof_file_id')::uuid, 'BUKTI_BAYAR', v_session, t.id, t.version);
  v_id := app.add_payment(t, p, 'MANDIRI');
  return (select status from public.payments where id = v_id);
end $$;

-- Hasil baca Form_Bendahara1. Satu sumber per transaksi: hanya untuk yang memilih mode FORM_B1.
create function public.ingest_form_payment(p jsonb) returns text language plpgsql security definer set search_path = '' as $$
declare t public.transactions; v_issues text[] := '{}';
begin
  perform app.require_perm('bayar');
  perform app.require_mfa();
  select * into t from public.transactions where code = p ->> 'code' for update;
  if not found then return 'KODE_TIDAK_DIKENAL'; end if;
  if exists (select 1 from public.payments where idempotency_key = p ->> 'idempotency_key') then return 'SUDAH_DIBACA'; end if;
  if t.payment_mode is distinct from 'FORM_B1' or t.payment_status <> 'DIPROSES' then return 'DILEWATI'; end if;
  if lower(btrim(p ->> 'name')) <> lower(btrim(t.buyer_name)) then v_issues := array['PENERIMA_BEDA']; end if;
  perform app.add_payment(t, p, 'FORM_B1', v_issues);
  return (select payment_status from public.transactions where id = t.id);
end $$;

create function public.resolve_payment(p_payment uuid, p_decision text, p_reason text, p_amount bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare pay public.payments; t public.transactions;
begin
  perform app.require_perm('rekonsiliasi');
  perform app.require_mfa();
  p_reason := app.need_reason(p_reason);
  select transaction_id into t.id from public.payments where id = p_payment;
  select * into t from public.transactions where id = t.id for update;
  select * into pay from public.payments where id = p_payment for update;
  if pay.status is distinct from 'PERLU_REKONSILIASI' then raise exception 'STATUS_BERUBAH|Pembayaran ini tidak sedang menunggu rekonsiliasi.'; end if;
  if p_decision = 'TERIMA' then
    update public.payments set status = 'TERKONFIRMASI', amount = coalesce(p_amount, amount), resolution_reason = p_reason,
      resolved_by = auth.uid(), resolved_at = now() where id = p_payment;
    perform app.post_payment(p_payment);
  elsif p_decision = 'BATALKAN' then
    update public.payments set status = 'DIBATALKAN', resolution_reason = p_reason, resolved_by = auth.uid(), resolved_at = now() where id = p_payment;
    update public.transactions set payment_status = case kind when 'REIMBURSE' then 'BELUM_DIBAYAR' else 'DIBATALKAN' end,
      payment_mode = null, updated_at = now() where id = t.id;
  else raise exception 'ISIAN_TIDAK_SAH|Keputusan tidak dikenal.'; end if;
  perform app.audit('REKONSILIASI_' || p_decision, 'transaksi', t.id::text, jsonb_strip_nulls(jsonb_build_object(
    'alasan', p_reason, 'nominal_dicatat', pay.amount, 'nominal_benar', p_amount)));
end $$;

create function public.reverse_payment(p_payment uuid, p_reason text, p_reopen boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare pay public.payments; t public.transactions; v_entry uuid;
begin
  perform app.require_perm('rekonsiliasi');
  perform app.require_mfa();
  p_reason := app.need_reason(p_reason);
  select transaction_id into t.id from public.payments where id = p_payment;
  select * into t from public.transactions where id = t.id for update;
  select * into pay from public.payments where id = p_payment for update;
  if pay.status is distinct from 'TERKONFIRMASI' then raise exception 'STATUS_BERUBAH|Pembayaran ini tidak bisa dibalik.'; end if;
  select id into v_entry from public.ledger_entries where payment_id = p_payment and reverses_id is null;
  perform app.reverse_entry(v_entry, p_reason);
  update public.payments set status = 'DIBALIK', resolution_reason = p_reason, resolved_by = auth.uid(), resolved_at = now() where id = p_payment;
  update public.bank_mutations set status = 'BELUM_COCOK', payment_id = null, note = 'Pembayaran dibalik' where payment_id = p_payment;
  update public.transactions set payment_mode = null, updated_at = now(),
    payment_status = case when kind = 'REIMBURSE' and p_reopen then 'BELUM_DIBAYAR' else 'DIBATALKAN' end where id = t.id;
  perform app.audit('PEMBAYARAN_DIBALIK', 'transaksi', t.id::text,
    jsonb_build_object('alasan', p_reason, 'nominal', pay.amount, 'dibuka_lagi', t.kind = 'REIMBURSE' and p_reopen));
end $$;

create function public.reveal_account(p_id uuid) returns text language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  perform app.require_perm('lihat_rekening');
  perform app.require_mfa();
  select account_cipher into v from public.transaction_secrets s join public.transactions t on t.id = s.transaction_id
    where t.id = p_id and t.review_status = 'DISETUJUI' and t.payment_status = 'DIPROSES' and t.claimed_by = auth.uid();
  if v is null then raise exception 'TIDAK_BERWENANG|Rekening hanya terbuka untuk bendahara yang sedang memproses pembayaran ini.'; end if;
  perform app.audit('LIHAT_REKENING', 'transaksi', p_id::text);
  return v;
end $$;

-- ---------- Kas dan anggaran ----------
create function public.set_opening_balance(p_amount bigint, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare v_period text; v_entry uuid;
begin
  perform app.require_perm('anggaran');
  perform app.require_mfa();
  p_reason := app.need_reason(p_reason);
  if p_amount is null or p_amount < 0 then raise exception 'ISIAN_TIDAK_SAH|Saldo awal tidak boleh negatif.'; end if;
  select id into v_period from public.periods where active for update;
  select id into v_entry from public.ledger_entries e where period_id = v_period and category = 'SALDO_AWAL' and reverses_id is null
    and not exists (select 1 from public.ledger_entries r where r.reverses_id = e.id);
  if v_entry is not null then perform app.reverse_entry(v_entry, p_reason); end if;
  if p_amount > 0 then
    insert into public.ledger_entries (period_id, category, amount, occurred_on, reason, created_by)
      values (v_period, 'SALDO_AWAL', p_amount, app.wib_date(now()), p_reason, auth.uid());
  end if;
  perform app.audit('SALDO_AWAL', 'periode', v_period, jsonb_build_object('nominal', p_amount, 'alasan', p_reason));
end $$;

create function public.record_income(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.require_perm('anggaran');
  if (p ->> 'received_on')::date > app.wib_date(now()) then raise exception 'TANGGAL_DEPAN|Tanggal masuk tidak boleh di masa depan.'; end if;
  insert into public.incomes (id, period_id, amount, received_on, source, reference, note, created_by)
  select (p ->> 'id')::uuid, id, (p ->> 'amount')::bigint, (p ->> 'received_on')::date, btrim(p ->> 'source'),
    nullif(btrim(p ->> 'reference'), ''), nullif(btrim(p ->> 'note'), ''), auth.uid() from public.periods where active
  on conflict (id) do nothing returning id into v_id;
  if v_id is not null then
    perform app.audit('PEMASUKAN_DICATAT', 'pemasukan', v_id::text, jsonb_build_object('nominal', (p ->> 'amount')::bigint, 'sumber', p ->> 'source'));
  end if;
  return (p ->> 'id')::uuid;
end $$;

create function public.decide_income(p_id uuid, p_decision text, p_reason text default null) returns void language plpgsql security definer set search_path = '' as $$
declare i public.incomes; v_entry uuid;
begin
  perform app.require_perm('anggaran');
  perform app.require_mfa();
  select * into i from public.incomes where id = p_id for update;
  if p_decision = 'VERIFIKASI' and i.status = 'MENUNGGU' then
    update public.incomes set status = 'TERVERIFIKASI', verified_by = auth.uid() where id = p_id;
    insert into public.ledger_entries (period_id, category, amount, occurred_on, income_id, created_by)
      values (i.period_id, 'PEMASUKAN', i.amount, i.received_on, i.id, auth.uid());
  elsif p_decision = 'BATALKAN' and i.status in ('MENUNGGU', 'TERVERIFIKASI') then
    p_reason := app.need_reason(p_reason);
    if i.status = 'TERVERIFIKASI' then
      select id into v_entry from public.ledger_entries where income_id = p_id and reverses_id is null;
      perform app.reverse_entry(v_entry, p_reason);
      update public.bank_mutations set status = 'BELUM_COCOK', income_id = null, note = 'Pemasukan dibatalkan' where income_id = p_id;
    end if;
    update public.incomes set status = 'DIBATALKAN' where id = p_id;
  else raise exception 'STATUS_BERUBAH|Status pemasukan sudah berubah. Muat ulang halaman.'; end if;
  perform app.audit('PEMASUKAN_' || p_decision, 'pemasukan', p_id::text, jsonb_strip_nulls(jsonb_build_object('nominal', i.amount, 'alasan', p_reason)));
end $$;

create function public.set_budget(p_team text, p_amount bigint, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare v_period text; v_old bigint;
begin
  perform app.require_perm('anggaran');
  p_reason := app.need_reason(p_reason);
  select id into v_period from public.periods where active;
  select amount into v_old from public.budgets where period_id = v_period and team_id = p_team for update;
  insert into public.budgets (period_id, team_id, amount) values (v_period, p_team, p_amount)
    on conflict (period_id, team_id) do update set amount = excluded.amount, updated_at = now();
  perform app.audit('ANGGARAN', 'anggaran', v_period || ':' || p_team, jsonb_build_object('lama', coalesce(v_old, 0), 'baru', p_amount, 'alasan', p_reason));
end $$;

-- ---------- Mutasi bank: hanya bukti rekonsiliasi, tidak pernah menulis buku kas ----------
create function app.match_mutation(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare m public.bank_mutations; v_ids uuid[]; v_near integer; v_hay text;
begin
  select * into m from public.bank_mutations where id = p_id for update;
  v_hay := coalesce(app.norm_ref(m.reference), '') || ' ' || coalesce(app.norm_ref(m.description), '');
  if m.direction = 'KELUAR' then
    select coalesce(array_agg(id) filter (where paid_on = m.occurred_on and length(app.norm_ref(reference)) >= 4
             and position(app.norm_ref(reference) in v_hay) > 0), '{}'), count(*)
      into v_ids, v_near from public.payments p
      where status = 'TERKONFIRMASI' and amount = m.amount and abs(paid_on - m.occurred_on) <= 3
        and not exists (select 1 from public.bank_mutations b where b.payment_id = p.id);
  else
    select coalesce(array_agg(id) filter (where received_on = m.occurred_on and length(app.norm_ref(reference)) >= 4
             and position(app.norm_ref(reference) in v_hay) > 0), '{}'), count(*)
      into v_ids, v_near from public.incomes i
      where status = 'TERVERIFIKASI' and amount = m.amount and abs(received_on - m.occurred_on) <= 3
        and not exists (select 1 from public.bank_mutations b where b.income_id = i.id);
  end if;
  if cardinality(v_ids) = 1 then
    update public.bank_mutations set status = 'COCOK', payment_id = case direction when 'KELUAR' then v_ids[1] end,
      income_id = case direction when 'MASUK' then v_ids[1] end where id = p_id;
  else
    update public.bank_mutations set status = case when v_near > 0 then 'AMBIGU' else 'BELUM_COCOK' end where id = p_id;
  end if;
end $$;

create function public.import_mutations(p_file text, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_import uuid; v_new uuid[]; v_id uuid; v_rows integer := jsonb_array_length(p_rows);
begin
  perform app.require_perm('rekonsiliasi');
  if v_rows not between 1 and 2000 then raise exception 'ISIAN_TIDAK_SAH|Impor 1 sampai 2.000 baris sekali jalan.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('impor-mutasi', 0));
  insert into public.bank_imports (file_name, row_count, created_by) values (p_file, v_rows, auth.uid()) returning id into v_import;
  with r as (
    select (x ->> 'occurred_on')::date d, x ->> 'direction' dir, (x ->> 'amount')::bigint amt, btrim(coalesce(x ->> 'description', '')) des,
      nullif(btrim(x ->> 'reference'), '') ref, n from jsonb_array_elements(p_rows) with ordinality j(x, n)
  ), f as (
    select *, encode(extensions.digest(concat_ws('|', d, dir, amt, app.norm_ref(des), app.norm_ref(ref)), 'sha256'), 'hex') fp from r
  ), ins as (
    insert into public.bank_mutations (import_id, occurred_on, direction, amount, description, reference, fingerprint, ordinal)
    select v_import, d, dir, amt, des, ref, fp, row_number() over (partition by fp order by n) from f
    on conflict (fingerprint, ordinal) do nothing returning id
  ) select coalesce(array_agg(id), '{}') into v_new from ins;
  foreach v_id in array v_new loop perform app.match_mutation(v_id); end loop;
  update public.bank_imports set inserted_count = cardinality(v_new) where id = v_import;
  perform app.audit('IMPOR_MUTASI', 'mutasi', v_import::text, jsonb_build_object('baris', v_rows, 'baru', cardinality(v_new)));
  return jsonb_build_object('rows', v_rows, 'inserted', cardinality(v_new), 'duplicates', v_rows - cardinality(v_new),
    'matched', (select count(*) from public.bank_mutations where id = any (v_new) and status = 'COCOK'));
end $$;

create function public.mutation_candidates(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.bank_mutations;
begin
  perform app.require_perm('rekonsiliasi');
  select * into m from public.bank_mutations where id = p_id;
  if m.direction = 'KELUAR' then
    return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'label', t.code || ' · ' || t.buyer_name, 'date', p.paid_on, 'amount', p.amount, 'reference', p.reference)), '[]')
      from public.payments p join public.transactions t on t.id = p.transaction_id
      where p.status = 'TERKONFIRMASI' and p.amount = m.amount and abs(p.paid_on - m.occurred_on) <= 14
        and not exists (select 1 from public.bank_mutations b where b.payment_id = p.id));
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'label', i.source, 'date', i.received_on, 'amount', i.amount, 'reference', i.reference)), '[]')
    from public.incomes i where i.status = 'TERVERIFIKASI' and i.amount = m.amount and abs(i.received_on - m.occurred_on) <= 14
      and not exists (select 1 from public.bank_mutations b where b.income_id = i.id));
end $$;

create function public.resolve_mutation(p_id uuid, p_action text, p_target uuid default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.bank_mutations; v_ok boolean;
begin
  perform app.require_perm('rekonsiliasi');
  select * into m from public.bank_mutations where id = p_id for update;
  if not found then raise exception 'TIDAK_DITEMUKAN|Mutasi tidak ditemukan.'; end if;
  if p_action = 'COCOKKAN' and m.status <> 'COCOK' then
    if m.direction = 'KELUAR' then
      select amount = m.amount and status = 'TERKONFIRMASI' into v_ok from public.payments where id = p_target;
    else
      select amount = m.amount and status = 'TERVERIFIKASI' into v_ok from public.incomes where id = p_target;
    end if;
    if v_ok is not true then raise exception 'ISIAN_TIDAK_SAH|Nominal atau status pasangannya tidak cocok.'; end if;
    update public.bank_mutations set status = 'COCOK', note = nullif(btrim(p_note), ''),
      payment_id = case m.direction when 'KELUAR' then p_target end, income_id = case m.direction when 'MASUK' then p_target end where id = p_id;
  elsif p_action = 'ABAIKAN' then
    update public.bank_mutations set status = 'DIABAIKAN', payment_id = null, income_id = null, note = app.need_reason(p_note) where id = p_id;
  elsif p_action = 'LEPAS' then
    update public.bank_mutations set status = 'BELUM_COCOK', payment_id = null, income_id = null, note = app.need_reason(p_note) where id = p_id;
  else raise exception 'STATUS_BERUBAH|Mutasi ini sudah dicocokkan.'; end if;
  perform app.audit('MUTASI_' || p_action, 'mutasi', p_id::text, jsonb_strip_nulls(jsonb_build_object('pasangan', p_target, 'catatan', p_note)));
exception when unique_violation then raise exception 'STATUS_BERUBAH|Pasangan ini sudah dipakai mutasi lain.';
end $$;

-- ---------- Pengaturan ----------
create function public.save_settings(p_wa text, p_late_policy text, p_mfa boolean, p_form_b1 boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_perm('konfigurasi');
  perform app.require_mfa();
  if p_mfa and not exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified') then
    raise exception 'BUTUH_MFA|Aktifkan MFA di akunmu dulu sebelum mewajibkannya untuk semua.';
  end if;
  update public.settings set treasurer_wa = nullif(p_wa, ''), late_policy = nullif(btrim(p_late_policy), ''), mfa_required = p_mfa,
    form_b1_enabled = p_form_b1, updated_at = now() where id;
  perform app.audit('PENGATURAN', 'pengaturan', 'umum', jsonb_build_object('wa_terisi', nullif(p_wa, '') is not null, 'mfa_wajib', p_mfa, 'form_b1', p_form_b1));
end $$;

create function public.save_team(p_id text, p_name text, p_position integer, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_perm('konfigurasi');
  insert into public.teams values (p_id, btrim(p_name), p_position, p_active)
    on conflict (id) do update set name = excluded.name, position = excluded.position, active = excluded.active;
  perform app.audit('TIM', 'tim', p_id, jsonb_build_object('nama', btrim(p_name), 'aktif', p_active));
exception when unique_violation then raise exception 'ISIAN_TIDAK_SAH|Nama tim sudah dipakai.';
end $$;

create function public.set_role_permission(p_role text, p_permission text, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_perm('konfigurasi');
  perform app.require_mfa();
  if p_enabled then insert into public.role_permissions values (p_role, p_permission) on conflict do nothing;
  else delete from public.role_permissions where role = p_role and permission = p_permission; end if;
  if not exists (select 1 from public.role_permissions rp join public.profiles pr on pr.role = rp.role and pr.active where rp.permission = 'konfigurasi') then
    raise exception 'ISIAN_TIDAK_SAH|Harus ada minimal satu akun aktif dengan hak konfigurasi.';
  end if;
  perform app.audit('HAK_AKSES', 'peran', p_role, jsonb_build_object('hak', p_permission, 'aktif', p_enabled));
end $$;

-- ---------- Bacaan bendahara ----------
create function public.dashboard_summary() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_period public.periods;
begin
  if not app.is_staff() then raise exception 'TIDAK_BERWENANG|Masuk dulu sebagai bendahara.'; end if;
  select * into v_period from public.periods where active;
  return (with led as (
    select coalesce(sum(amount), 0) cash, coalesce(sum(amount) filter (where category = 'SALDO_AWAL'), 0) opening,
      coalesce(sum(amount) filter (where category = 'PEMASUKAN'), 0) income,
      coalesce(-sum(amount) filter (where category = 'REIMBURSE'), 0) reimburse,
      coalesce(-sum(amount) filter (where category = 'LANGSUNG'), 0) direct
    from public.ledger_entries where period_id = v_period.id
  ), owed as (
    select coalesce(sum(total), 0) amount, count(*) n from public.transactions
    where period_id = v_period.id and review_status = 'DISETUJUI' and payment_status in ('BELUM_DIBAYAR', 'DIPROSES', 'PERLU_REKONSILIASI')
  ), spent as (
    select a.team_id, -sum(a.amount) amount from public.ledger_allocations a join public.ledger_entries e on e.id = a.entry_id
    where e.period_id = v_period.id group by 1
  ), committed as (
    select a.team_id, sum(a.amount) amount from public.transaction_allocations a
    join public.transactions t on t.id = a.transaction_id and t.version = a.version
    where t.period_id = v_period.id and t.review_status = 'DISETUJUI' and t.payment_status in ('BELUM_DIBAYAR', 'DIPROSES', 'PERLU_REKONSILIASI') group by 1
  ), purposes as (
    select min(t.purpose) purpose, -sum(e.amount) amount, count(distinct t.id) n from public.ledger_entries e
    join public.payments p on p.id = e.payment_id join public.transactions t on t.id = p.transaction_id
    where e.period_id = v_period.id group by lower(btrim(t.purpose)) having sum(e.amount) <> 0 order by 2 desc limit 10
  )
  select jsonb_build_object('period', v_period.label, 'opening', led.opening, 'income', led.income, 'reimburse', led.reimburse,
    'direct', led.direct, 'cash', led.cash, 'owed', owed.amount, 'owed_count', owed.n, 'available', led.cash - owed.amount,
    'queue', (select jsonb_build_object(
        'tinjau', count(*) filter (where review_status = 'MENUNGGU'),
        'bayar', count(*) filter (where review_status = 'DISETUJUI' and payment_status in ('BELUM_DIBAYAR', 'DIPROSES')),
        'rekonsiliasi', count(*) filter (where payment_status = 'PERLU_REKONSILIASI'),
        'revisi', count(*) filter (where review_status = 'PERLU_REVISI')) from public.transactions where period_id = v_period.id),
    'teams', (select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'budget', coalesce(b.amount, 0), 'spent', coalesce(s.amount, 0),
        'committed', coalesce(c.amount, 0)) order by t.position) from public.teams t
        left join public.budgets b on b.team_id = t.id and b.period_id = v_period.id
        left join spent s on s.team_id = t.id left join committed c on c.team_id = t.id
        where t.active or s.amount <> 0 or b.amount > 0),
    'purposes', (select coalesce(jsonb_agg(jsonb_build_object('purpose', purpose, 'amount', amount, 'count', n)), '[]') from purposes))
  from led, owed);
end $$;

-- Filter: kind, queue, period, date_field, from, to, team, purpose, payment, late, q, page, size.
create function public.list_transactions(p jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_size integer := least(greatest(coalesce((p ->> 'size')::int, 20), 1), 5000); v_page integer := greatest(coalesce((p ->> 'page')::int, 1), 1);
  v_q text := nullif(btrim(p ->> 'q'), ''); v_purpose text := nullif(btrim(p ->> 'purpose'), '');
begin
  if not app.is_staff() then raise exception 'TIDAK_BERWENANG|Masuk dulu sebagai bendahara.'; end if;
  return (with base as (
    select t.id, t.code, t.kind, t.buyer_name, t.purpose, t.purchase_date, t.first_submitted_at, t.is_late, t.total, t.review_status,
      t.payment_status, t.payment_mode, pay.paid_on, t.period_id, claimer.display_name claimed_by_name,
      coalesce(mine.amount, t.total) amount,
      (select string_agg(tm.name, ', ' order by a.position) from public.transaction_allocations a join public.teams tm on tm.id = a.team_id
        where a.transaction_id = t.id and a.version = t.version) teams
    from public.transactions t
    left join public.payments pay on pay.transaction_id = t.id and pay.status in ('TERKONFIRMASI', 'PERLU_REKONSILIASI')
    left join public.profiles claimer on claimer.user_id = t.claimed_by
    left join public.transaction_allocations mine on mine.transaction_id = t.id and mine.version = t.version and mine.team_id = p ->> 'team'
    where (p ->> 'team' is null or mine.team_id is not null)
      and (p ->> 'kind' is null or t.kind = p ->> 'kind')
      and (p ->> 'period' is null or t.period_id = p ->> 'period')
      and (p ->> 'payment' is null or t.payment_status = p ->> 'payment')
      and (p ->> 'review' is null or t.review_status = p ->> 'review')
      and (p ->> 'late' is null or t.is_late = (p ->> 'late')::boolean)
      and (case p ->> 'queue' when 'tinjau' then t.review_status = 'MENUNGGU'
        when 'bayar' then t.review_status = 'DISETUJUI' and t.payment_status in ('BELUM_DIBAYAR', 'DIPROSES')
        when 'rekonsiliasi' then t.payment_status = 'PERLU_REKONSILIASI' when 'revisi' then t.review_status = 'PERLU_REVISI' else true end)
      and (v_q is null or position(lower(v_q) in lower(t.code || ' ' || t.buyer_name)) > 0)
      and (v_purpose is null or position(lower(v_purpose) in lower(t.purpose)) > 0)
      and (p ->> 'from' is null or (case p ->> 'date_field' when 'submitted' then app.wib_date(t.first_submitted_at)
            when 'paid' then pay.paid_on else t.purchase_date end) >= (p ->> 'from')::date)
      and (p ->> 'to' is null or (case p ->> 'date_field' when 'submitted' then app.wib_date(t.first_submitted_at)
            when 'paid' then pay.paid_on else t.purchase_date end) <= (p ->> 'to')::date)
  ), page as (
    select * from base order by
      case when p ->> 'queue' is not null then first_submitted_at end asc, first_submitted_at desc, id
    limit v_size offset (v_page - 1) * v_size
  )
  select jsonb_build_object('count', (select count(*) from base), 'sum', (select coalesce(sum(amount), 0) from base), 'page', v_page, 'size', v_size,
    'rows', (select coalesce(jsonb_agg(to_jsonb(page) order by case when p ->> 'queue' is not null then first_submitted_at end asc, first_submitted_at desc, id), '[]') from page)));
end $$;

create function public.get_transaction(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_staff() then raise exception 'TIDAK_BERWENANG|Masuk dulu sebagai bendahara.'; end if;
  return (select to_jsonb(t) || jsonb_build_object(
    'claimed_by_name', (select display_name from public.profiles where user_id = t.claimed_by),
    'created_by_name', (select display_name from public.profiles where user_id = t.created_by),
    'items', (select jsonb_agg(to_jsonb(i) order by i.position) from public.transaction_items i where i.transaction_id = t.id and i.version = t.version),
    'allocations', (select jsonb_agg(jsonb_build_object('team', tm.name, 'amount', a.amount) order by a.position)
      from public.transaction_allocations a join public.teams tm on tm.id = a.team_id where a.transaction_id = t.id and a.version = t.version),
    'files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'name', f.original_name, 'mime', f.mime, 'archived', f.drive_verified_at is not null) order by f.kind, f.created_at), '[]')
      from public.transaction_files tf join public.files f on f.id = tf.file_id where tf.transaction_id = t.id and tf.version = t.version),
    'payments', (select coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object('created_by_name', (select display_name from public.profiles where user_id = p.created_by)) order by p.created_at), '[]') from public.payments p where p.transaction_id = t.id),
    'late_decision', (select to_jsonb(d) from public.late_decisions d where d.transaction_id = t.id),
    'similar', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from app.similar_transactions(t.buyer_name, t.purchase_date, t.total, t.id) s),
    'versions', (select jsonb_agg(jsonb_build_object('version', v.version, 'at', v.created_at, 'snapshot', v.snapshot) order by v.version desc) from public.transaction_versions v where v.transaction_id = t.id),
    'timeline', (select coalesce(jsonb_agg(jsonb_build_object('at', l.at, 'actor', l.actor_label, 'action', l.action, 'detail', l.detail) order by l.id desc), '[]') from public.audit_log l where l.entity = 'transaksi' and l.entity_id = t.id::text),
    'sync', (select jsonb_build_object('status', o.status, 'synced_at', o.synced_at, 'error', o.last_error) from public.outbox o where o.kind = 'TRANSAKSI' and o.entity_id = t.id))
  from public.transactions t where t.id = p_id);
end $$;

-- ---------- Fungsi server (service role) ----------
create function public.login_email(p_username text) returns text language sql stable security definer set search_path = '' as $$
  select u.email from public.profiles p join auth.users u on u.id = p.user_id where p.username = lower(btrim(p_username)) and p.active
$$;

create function public.hit_rate(p_key text, p_limit integer, p_window integer) returns boolean language sql security definer set search_path = '' as $$
  insert into public.rate_limits as r (key, window_start)
  values (p_key, to_timestamp(floor(extract(epoch from now()) / p_window) * p_window))
  on conflict (key, window_start) do update set hits = r.hits + 1 returning hits <= p_limit
$$;

create function public.take_sync_lock(p_holder uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.sync_lock set holder = p_holder, until = now() + interval '2 minutes' where until < now() or holder = p_holder;
  return found;
end $$;
create function public.release_sync_lock(p_holder uuid) returns void language sql security definer set search_path = '' as $$
  update public.sync_lock set holder = null, until = '-infinity' where holder = p_holder
$$;

create function public.claim_jobs(p_limit integer) returns setof public.outbox language sql security definer set search_path = '' as $$
  update public.outbox set status = 'DIKERJAKAN', attempts = attempts + 1, lease_until = now() + interval '5 minutes'
  where id in (select id from public.outbox
    where (status = 'MENUNGGU' and next_attempt_at <= now()) or (status = 'DIKERJAKAN' and lease_until < now())
    order by created_at limit p_limit for update skip locked)
  returning *
$$;

create function public.finish_job(p_id uuid, p_revision integer, p_error text default null) returns void language sql security definer set search_path = '' as $$
  update public.outbox set lease_until = null, last_error = left(p_error, 300),
    synced_at = case when p_error is null then now() else synced_at end,
    status = case when p_error is null then case when revision = p_revision then 'SELESAI' else 'MENUNGGU' end
                  when attempts >= 8 then 'GAGAL' else 'MENUNGGU' end,
    next_attempt_at = case when p_error is null then now() else now() + least(power(2, attempts), 360) * interval '1 minute' end
  where id = p_id
$$;

create function public.retry_jobs() returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not app.is_staff() then raise exception 'TIDAK_BERWENANG|Masuk dulu sebagai bendahara.'; end if;
  update public.outbox set status = 'MENUNGGU', attempts = 0, next_attempt_at = now() where status in ('GAGAL', 'MENUNGGU');
  get diagnostics n = row_count;
  return n;
end $$;

create function public.log_event(p_action text, p_entity text, p_id text, p_detail jsonb default '{}', p_actor uuid default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor, actor_label, action, entity, entity_id, detail)
  values (p_actor, coalesce((select display_name from public.profiles where user_id = p_actor), 'Sistem'), p_action, p_entity, p_id, p_detail)
$$;
