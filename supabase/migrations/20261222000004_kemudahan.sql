-- Pelacakan tanpa mengetik token, pembatalan oleh pemohon, dan pemeriksaan otomatis untuk peninjau.

-- Transaksi lain yang masih berlaku dan memakai berkas nota atau invoice yang persis sama.
create index files_sha on public.files (sha256) where transaction_id is not null;
create function app.same_receipts(p_tx uuid) returns table (id uuid, code text, buyer_name text)
language sql stable security definer set search_path = '' as $$
  select distinct o.id, o.code, o.buyer_name
  from public.transactions t
  join public.transaction_files tf on tf.transaction_id = t.id and tf.version = t.version
  join public.files f on f.id = tf.file_id and f.kind in ('NOTA', 'INVOICE')
  join public.files g on g.sha256 = f.sha256 and g.kind in ('NOTA', 'INVOICE') and g.transaction_id <> t.id
  join public.transactions o on o.id = g.transaction_id and o.review_status <> 'DITOLAK' and o.payment_status <> 'DIBATALKAN'
  join public.transaction_files og on og.transaction_id = o.id and og.version = o.version and og.file_id = g.id
  where t.id = p_tx
$$;

create function public.transaction_checks(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_staff() then raise exception 'TIDAK_BERWENANG|Masuk dulu sebagai bendahara.'; end if;
  return jsonb_build_object(
    'receipts', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from app.same_receipts(p_id) s),
    -- Tim yang anggarannya terlampaui bila pengajuan yang masih menunggu ini disetujui.
    'over_budget', (select coalesce(jsonb_agg(jsonb_build_object('team', x.name, 'over', x.used - x.budget)), '[]') from (
      select tm.name, b.amount budget, a.amount
        + coalesce((select -sum(l.amount) from public.ledger_allocations l join public.ledger_entries e on e.id = l.entry_id
                    where e.period_id = t.period_id and l.team_id = a.team_id), 0)
        + coalesce((select sum(c.amount) from public.transaction_allocations c join public.transactions ct on ct.id = c.transaction_id and ct.version = c.version
                    where ct.period_id = t.period_id and c.team_id = a.team_id and ct.review_status = 'DISETUJUI'
                      and ct.payment_status in ('BELUM_DIBAYAR', 'DIPROSES', 'PERLU_REKONSILIASI')), 0) used
      from public.transactions t
      join public.transaction_allocations a on a.transaction_id = t.id and a.version = t.version
      join public.teams tm on tm.id = a.team_id
      join public.budgets b on b.team_id = a.team_id and b.period_id = t.period_id and b.amount > 0
      where t.id = p_id and t.review_status = 'MENUNGGU') x where x.used > x.budget));
end $$;

create or replace function public.review_transaction(p_id uuid, p_version integer, p_decision text, p_reason text default null) returns void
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
  if v_status <> 'DISETUJUI' then p_reason := app.need_reason(p_reason);
  elsif length(btrim(coalesce(p_reason, ''))) < 5 and exists (select 1 from app.same_receipts(p_id)) then
    raise exception 'NOTA_GANDA|Notanya sama dengan %. Tulis alasan bila memang boleh disetujui.', (select string_agg(code, ', ') from app.same_receipts(p_id));
  end if;
  update public.transactions set review_status = v_status, review_reason = nullif(btrim(p_reason), ''), updated_at = now() where id = p_id;
  perform app.audit(v_status, 'transaksi', p_id::text, jsonb_strip_nulls(jsonb_build_object('versi', t.version, 'alasan', nullif(btrim(p_reason), ''))));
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
  if v_date > app.wib_date(p_now) then raise exception 'TANGGAL_DEPAN|Tanggal pembelian tidak boleh di masa depan.'; end if;
  v_total := app.items_total(p -> 'items');
  if v_total <= 0 then raise exception 'ISIAN_TIDAK_SAH|Total harus lebih dari nol.'; end if;
  -- Tenggat selalu dihitung dari pengajuan pertama, bukan dari waktu revisi.
  v_late := app.is_late(v_date, t.first_submitted_at);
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

-- ---------- Sisi pemohon (hanya service role) ----------
create function app.public_status(t public.transactions) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('code', t.code, 'total', t.total, 'is_late', t.is_late, 'submitted_at', t.first_submitted_at,
    'updated_at', t.updated_at, 'review_status', t.review_status, 'payment_status', t.payment_status,
    'reason', case when t.review_status in ('PERLU_REVISI', 'DITOLAK') then t.review_reason end,
    'paid_on', case when t.payment_status = 'DIBAYAR' then
      (select p.paid_on from public.payments p where p.transaction_id = t.id and p.status = 'TERKONFIRMASI' limit 1) end)
$$;
create or replace function public.track_status(p_code text, p_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select app.public_status(t) || jsonb_build_object('purpose', t.purpose)
  from public.transactions t join public.transaction_secrets s on s.transaction_id = t.id
  where t.code = p_code and s.tracking_hash = p_hash
$$;
-- Semua pengajuan yang diingat satu perangkat. Isi p: [{code, hash}], urutannya dipertahankan.
create function public.track_many(p jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.s order by x.n), '[]') from (
    select n, public.track_status(e ->> 'code', e ->> 'hash') s from jsonb_array_elements(p) with ordinality y(e, n) where n <= 20) x where x.s is not null
$$;
-- Cadangan tanpa link: hanya membaca status, tidak bisa merevisi atau membatalkan.
create function public.track_by_wa(p_code text, p_wa text) returns jsonb language sql stable security definer set search_path = '' as $$
  select app.public_status(t) from public.transactions t where t.code = p_code and t.kind = 'REIMBURSE' and t.contact_wa = p_wa
$$;
-- Isian yang dipakai ulang oleh pemilik link. Server membuang cipher sebelum mengirim ke browser.
create function public.guest_profile(p_code text, p_hash text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('code', t.code, 'buyer_name', t.buyer_name, 'contact_wa', t.contact_wa, 'bank', t.recipient_bank, 'name', t.recipient_name,
    'last4', t.recipient_last4, 'cipher', s.account_cipher,
    'team_ids', (select jsonb_agg(a.team_id order by a.position) from public.transaction_allocations a join public.teams tm on tm.id = a.team_id and tm.active
                 where a.transaction_id = t.id and a.version = t.version))
  from public.transactions t join public.transaction_secrets s on s.transaction_id = t.id
  where t.code = p_code and s.tracking_hash = p_hash and t.kind = 'REIMBURSE'
$$;
create function public.withdraw_guest(p_code text, p_hash text) returns void language plpgsql security definer set search_path = '' as $$
declare t public.transactions;
begin
  select tr.* into t from public.transactions tr join public.transaction_secrets s on s.transaction_id = tr.id
    where tr.code = p_code and s.tracking_hash = p_hash for update of tr;
  if not found then raise exception 'TIDAK_DITEMUKAN|Pengajuan tidak ditemukan.'; end if;
  if t.review_status not in ('MENUNGGU', 'PERLU_REVISI') then
    raise exception 'STATUS_BERUBAH|Pengajuan ini sudah diputuskan bendahara, jadi tidak bisa dibatalkan sendiri.';
  end if;
  update public.transactions set review_status = 'DITOLAK', review_reason = 'Dibatalkan oleh pemohon', updated_at = now() where id = t.id;
  perform app.audit('DIBATALKAN_PEMOHON', 'transaksi', t.id::text, jsonb_build_object('versi', t.version), 'Pemohon');
end $$;

-- ---------- Hak akses ----------
revoke all on function app.same_receipts(uuid), app.public_status(public.transactions) from public, anon, authenticated;
revoke all on function public.transaction_checks(uuid), public.track_many(jsonb), public.track_by_wa(text, text), public.guest_profile(text, text),
  public.withdraw_guest(text, text) from public, anon, authenticated;
grant execute on function public.transaction_checks(uuid) to authenticated, service_role;
grant execute on function public.track_many(jsonb), public.track_by_wa(text, text), public.guest_profile(text, text), public.withdraw_guest(text, text) to service_role;
