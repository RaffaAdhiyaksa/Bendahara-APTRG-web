-- Pembelian langsung juga diajukan anggota: isinya sama dengan reimburse, tanpa rekening, karena bendahara yang membayar.
-- Yang dicatat sendiri oleh bendahara (created_by terisi) tetap langsung tersimpan dengan bukti bayarnya.
create function app.needs_review(t public.transactions) returns boolean language sql immutable set search_path = '' as $$
  select t.kind = 'REIMBURSE' or t.created_by is null
$$;
revoke all on function app.needs_review(public.transactions) from public, anon, authenticated;

alter table public.transactions drop constraint transactions_check2;
alter table public.transactions add constraint transactions_fund_source_recorded check (kind = 'REIMBURSE' or created_by is null or fund_source is not null);

create or replace function app.create_transaction(p jsonb, p_actor uuid, p_now timestamptz)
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
    case when v_kind = 'REIMBURSE' or p_actor is null then 'MENUNGGU' else 'DISETUJUI' end,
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

create or replace function public.submit_guest(p jsonb, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_kind text := coalesce(p ->> 'kind', 'REIMBURSE');
begin
  if v_kind not in ('REIMBURSE', 'LANGSUNG') then raise exception 'ISIAN_TIDAK_SAH|Jenis pengajuan tidak dikenal.'; end if;
  if p ->> 'acc_file_id' is null then raise exception 'ISIAN_TIDAK_SAH|Unggah screenshot ACC kapten.'; end if;
  if v_kind = 'LANGSUNG' then p := p - 'recipient'; end if;
  return app.receipt(app.create_transaction((p - 'fund_source') || jsonb_build_object('kind', v_kind), null, p_now));
end $$;

create or replace function public.revise_guest(p jsonb, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.transactions; v_session uuid := (p ->> 'upload_session_id')::uuid; v_tx uuid; v_total bigint;
  v_late boolean; v_new_account boolean; v_date date := (p ->> 'purchase_date')::date;
begin
  select transaction_id into v_tx from public.upload_sessions where id = v_session and expires_at > p_now;
  if v_tx is null then raise exception 'SESI_BERAKHIR|Sesi revisi sudah berakhir. Buka lagi dari halaman Cek Status.'; end if;
  select * into t from public.transactions where id = v_tx for update;
  if exists (select 1 from public.transaction_secrets where transaction_id = v_tx and revision_key = (p ->> 'idempotency_key')::uuid) then
    return app.receipt(v_tx);
  end if;
  if t.review_status <> 'PERLU_REVISI' then raise exception 'BUKAN_REVISI|Pengajuan ini tidak sedang diminta revisi.'; end if;
  -- Jenisnya mengikuti pengajuan yang tersimpan, bukan kiriman browser.
  if t.kind = 'LANGSUNG' then p := p - 'recipient'; end if;
  if p ->> 'acc_file_id' is null then raise exception 'ISIAN_TIDAK_SAH|Unggah screenshot ACC kapten.'; end if;
  if v_date > app.wib_date(p_now) then raise exception 'TANGGAL_DEPAN|Tanggal pembelian tidak boleh di masa depan.'; end if;
  v_total := app.items_total(p -> 'items');
  if v_total <= 0 then raise exception 'ISIAN_TIDAK_SAH|Total harus lebih dari nol.'; end if;
  -- Tenggat selalu dihitung dari pengajuan pertama, bukan dari waktu revisi.
  v_late := t.kind = 'REIMBURSE' and app.is_late(v_date, t.first_submitted_at);
  if v_late and length(btrim(coalesce(p ->> 'late_reason', ''))) < 5 then
    raise exception 'TERLAMBAT|Batas 5 hari sudah lewat. Tulis alasan keterlambatan.';
  end if;
  v_new_account := p -> 'recipient' ->> 'cipher' is not null;
  if not v_new_account and lower(btrim(p -> 'recipient' ->> 'bank')) is distinct from lower(btrim(t.recipient_bank)) then
    raise exception 'REKENING_WAJIB|Bank tujuan berubah. Isi juga nomor rekening yang baru.';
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
    jsonb_build_object('versi', t.version + 1, 'total', v_total, 'total_lama', t.total, 'rekening_diganti', v_new_account), 'Pemohon');
  return app.receipt(v_tx);
end $$;

create or replace function public.review_transaction(p_id uuid, p_version integer, p_decision text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.transactions; v_status text;
begin
  perform app.require_perm('tinjau');
  select * into t from public.transactions where id = p_id for update;
  if not found then raise exception 'TIDAK_DITEMUKAN|Pengajuan tidak ditemukan.'; end if;
  if not app.needs_review(t) then raise exception 'STATUS_BERUBAH|Pembelian yang dicatat bendahara tidak melalui peninjauan.'; end if;
  if t.version <> p_version then raise exception 'STATUS_BERUBAH|Isi pengajuan sudah berubah. Muat ulang lalu cek lagi.'; end if;
  v_status := case p_decision when 'SETUJUI' then 'DISETUJUI' when 'MINTA_REVISI' then 'PERLU_REVISI' when 'TOLAK' then 'DITOLAK' end;
  if v_status is null then raise exception 'ISIAN_TIDAK_SAH|Keputusan tidak dikenal.'; end if;
  -- Persetujuan masih bisa ditarik selama belum ada yang memproses pembayaran.
  if not (t.review_status = 'MENUNGGU'
          or (t.review_status = 'DISETUJUI' and t.payment_status = 'BELUM_DIBAYAR' and v_status <> 'DISETUJUI')) then
    raise exception 'STATUS_BERUBAH|Status pengajuan sudah berubah. Muat ulang halaman.';
  end if;
  if v_status <> 'DISETUJUI' then p_reason := app.need_reason(p_reason);
  elsif length(btrim(coalesce(p_reason, ''))) < 5 and exists (select 1 from app.same_receipts(p_id)) then
    raise exception 'NOTA_GANDA|Notanya sama dengan %. Tulis alasan bila memang boleh disetujui.', (select string_agg(code, ', ') from app.same_receipts(p_id));
  end if;
  update public.transactions set review_status = v_status, review_reason = nullif(btrim(p_reason), ''), updated_at = now() where id = p_id;
  perform app.audit(v_status, 'transaksi', p_id::text, jsonb_strip_nulls(jsonb_build_object('versi', t.version, 'alasan', nullif(btrim(p_reason), ''))));
end $$;

create or replace function public.record_payment(p jsonb) returns text language plpgsql security definer set search_path = '' as $$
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
  -- Pembayaran ke toko bisa tunai atau QRIS, jadi nomor referensinya boleh kosong.
  v_id := app.add_payment(t, p, case t.kind when 'LANGSUNG' then 'LANGSUNG' else 'MANDIRI' end);
  return (select status from public.payments where id = v_id);
end $$;

create or replace function public.resolve_payment(p_payment uuid, p_decision text, p_reason text, p_amount bigint default null) returns void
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
    update public.transactions set payment_status = case when app.needs_review(t) then 'BELUM_DIBAYAR' else 'DIBATALKAN' end,
      payment_mode = null, updated_at = now() where id = t.id;
  else raise exception 'ISIAN_TIDAK_SAH|Keputusan tidak dikenal.'; end if;
  perform app.audit('REKONSILIASI_' || p_decision, 'transaksi', t.id::text, jsonb_strip_nulls(jsonb_build_object(
    'alasan', p_reason, 'nominal_dicatat', pay.amount, 'nominal_benar', p_amount)));
end $$;

create or replace function public.reverse_payment(p_payment uuid, p_reason text, p_reopen boolean) returns void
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
    payment_status = case when app.needs_review(t) and p_reopen then 'BELUM_DIBAYAR' else 'DIBATALKAN' end where id = t.id;
  perform app.audit('PEMBAYARAN_DIBALIK', 'transaksi', t.id::text,
    jsonb_build_object('alasan', p_reason, 'nominal', pay.amount, 'dibuka_lagi', app.needs_review(t) and p_reopen));
end $$;

create or replace function public.track_by_wa(p_code text, p_wa text) returns jsonb language sql stable security definer set search_path = '' as $$
  select app.public_status(t) from public.transactions t where t.code = p_code and app.needs_review(t) and t.contact_wa = p_wa
$$;

create or replace function public.guest_profile(p_code text, p_hash text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('code', t.code, 'buyer_name', t.buyer_name, 'contact_wa', t.contact_wa, 'bank', t.recipient_bank, 'name', t.recipient_name,
    'last4', t.recipient_last4, 'cipher', s.account_cipher,
    'team_ids', (select jsonb_agg(a.team_id order by a.position) from public.transaction_allocations a join public.teams tm on tm.id = a.team_id and tm.active
                 where a.transaction_id = t.id and a.version = t.version))
  from public.transactions t join public.transaction_secrets s on s.transaction_id = t.id
  where t.code = p_code and s.tracking_hash = p_hash
$$;
