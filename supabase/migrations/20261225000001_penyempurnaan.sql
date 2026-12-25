-- Penyempurnaan setelah audit. Tidak menghapus data, dan versi web sebelumnya tetap berjalan di atasnya.

-- Bukti bahwa pembersihan harian benar-benar jalan. Log penyedia hanya disimpan satu jam.
alter table public.settings add column cleaned_at timestamptz;

create or replace function app.write_content(p_tx uuid, p_version integer, p jsonb, p_session uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_total bigint; v_n integer; v_kind text; r record;
begin
  select total, kind into v_total, v_kind from public.transactions where id = p_tx;
  if jsonb_array_length(p -> 'items') not between 1 and 50 then
    raise exception 'ISIAN_TIDAK_SAH|Isi 1 sampai 50 barang.';
  end if;
  select count(distinct t) into v_n from jsonb_array_elements_text(p -> 'team_ids') t;
  if v_n < 1 or v_n <> jsonb_array_length(p -> 'team_ids') then
    raise exception 'ISIAN_TIDAK_SAH|Pilih minimal satu tim, tanpa tim ganda.';
  end if;
  if v_total < v_n then raise exception 'ISIAN_TIDAK_SAH|Totalnya terlalu kecil untuk dibagi ke % tim.', v_n; end if;
  if exists (select 1 from jsonb_array_elements_text(p -> 'team_ids') t
             where not exists (select 1 from public.teams where id = t and active)) then
    raise exception 'ISIAN_TIDAK_SAH|Ada tim yang sudah tidak aktif. Pilih ulang.';
  end if;

  -- Semua foto nota ikut dilampirkan, termasuk yang tidak dipilih untuk barang mana pun, misalnya nota panjang yang difoto beberapa kali.
  for r in select (i ->> 'receipt_file_id')::uuid f from jsonb_array_elements(p -> 'items') i
           union select t::uuid from jsonb_array_elements_text(coalesce(p -> 'nota_file_ids', '[]')) t loop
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

-- Totalnya tidak lagi menghitung yang ditolak atau dibatalkan, dan ada jumlah yang benar-benar sudah keluar dari kas.
-- Pencarian mencakup kebutuhan dan nama barang. `after` memberi yang berikutnya di antrean, lalu kembali ke yang paling lama.
create or replace function public.list_transactions(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_size integer := least(greatest(coalesce((p ->> 'size')::int, 20), 1), 5000); v_page integer := greatest(coalesce((p ->> 'page')::int, 1), 1);
  v_q text := lower(nullif(btrim(p ->> 'q'), '')); v_purpose text := lower(nullif(btrim(p ->> 'purpose'), ''));
  v_after uuid := (p ->> 'after')::uuid; v_at timestamptz;
begin
  if not app.is_staff() then raise exception 'TIDAK_BERWENANG|Masuk dulu sebagai bendahara.'; end if;
  select first_submitted_at into v_at from public.transactions where id = v_after;
  return (with base as (
    select t.id, t.code, t.kind, t.buyer_name, t.purpose, t.purchase_date, t.first_submitted_at, t.is_late, t.total, t.review_status,
      t.payment_status, t.payment_mode, pay.paid_on, t.period_id, claimer.display_name claimed_by_name,
      coalesce(mine.amount, t.total) amount, t.review_status = 'DITOLAK' or t.payment_status = 'DIBATALKAN' void,
      (select -sum(la.amount) from public.ledger_entries e join public.ledger_allocations la on la.entry_id = e.id
        where e.payment_id = pay.id and e.reverses_id is null and (p ->> 'team' is null or la.team_id = p ->> 'team')) paid,
      (select string_agg(tm.name, ', ' order by a.position) from public.transaction_allocations a join public.teams tm on tm.id = a.team_id
        where a.transaction_id = t.id and a.version = t.version) teams
    from public.transactions t
    left join public.payments pay on pay.transaction_id = t.id and pay.status in ('TERKONFIRMASI', 'PERLU_REKONSILIASI')
    left join public.profiles claimer on claimer.user_id = t.claimed_by
    left join public.transaction_allocations mine on mine.transaction_id = t.id and mine.version = t.version and mine.team_id = p ->> 'team'
    where (p ->> 'team' is null or mine.team_id is not null)
      and (v_after is null or t.id <> v_after)
      and (p ->> 'kind' is null or t.kind = p ->> 'kind')
      and (p ->> 'period' is null or t.period_id = p ->> 'period')
      and (p ->> 'payment' is null or t.payment_status = p ->> 'payment')
      and (p ->> 'review' is null or t.review_status = p ->> 'review')
      and (p ->> 'late' is null or t.is_late = (p ->> 'late')::boolean)
      and (case p ->> 'queue' when 'tinjau' then t.review_status = 'MENUNGGU'
        when 'bayar' then t.review_status = 'DISETUJUI' and t.payment_status in ('BELUM_DIBAYAR', 'DIPROSES')
        when 'rekonsiliasi' then t.payment_status = 'PERLU_REKONSILIASI' when 'revisi' then t.review_status = 'PERLU_REVISI' else true end)
      and (v_q is null or position(v_q in lower(concat_ws(' ', t.code, t.buyer_name, t.purpose))) > 0
        or exists (select 1 from public.transaction_items i where i.transaction_id = t.id and i.version = t.version and position(v_q in lower(i.name)) > 0))
      and (v_purpose is null or position(v_purpose in lower(t.purpose)) > 0)
      and (p ->> 'from' is null or (case p ->> 'date_field' when 'submitted' then app.wib_date(t.first_submitted_at)
            when 'paid' then pay.paid_on else t.purchase_date end) >= (p ->> 'from')::date)
      and (p ->> 'to' is null or (case p ->> 'date_field' when 'submitted' then app.wib_date(t.first_submitted_at)
            when 'paid' then pay.paid_on else t.purchase_date end) <= (p ->> 'to')::date)
  ), page as (
    select b.*, row_number() over (order by v_at is not null and (b.first_submitted_at, b.id) < (v_at, v_after),
      case when p ->> 'queue' is not null then b.first_submitted_at end, b.first_submitted_at desc, b.id) n
    from base b order by n limit v_size offset (v_page - 1) * v_size
  )
  select jsonb_build_object('count', count(*), 'sum', coalesce(sum(amount) filter (where not void), 0), 'void', count(*) filter (where void),
    'paid', coalesce(sum(paid), 0), 'page', v_page, 'size', v_size,
    'rows', (select coalesce(jsonb_agg(to_jsonb(page) - 'n' - 'void' order by n), '[]') from page)) from base);
end $$;

-- "Tanpa sanksi" tidak pernah membawa nominal.
create or replace function public.decide_late(p_id uuid, p_decision text, p_amount bigint, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_perm('tinjau');
  if not exists (select 1 from public.transactions where id = p_id and is_late) then
    raise exception 'ISIAN_TIDAK_SAH|Pengajuan ini tidak terlambat.';
  end if;
  if p_decision = 'TANPA_SANKSI' then p_amount := null; end if;
  insert into public.late_decisions values (p_id, p_decision, p_amount, app.need_reason(p_note), auth.uid(), now())
  on conflict (transaction_id) do update set decision = excluded.decision, amount = excluded.amount, note = excluded.note,
    decided_by = excluded.decided_by, decided_at = now();
  perform app.audit('KEPUTUSAN_TERLAMBAT', 'transaksi', p_id::text,
    jsonb_strip_nulls(jsonb_build_object('keputusan', p_decision, 'nominal', p_amount, 'alasan', btrim(p_note))));
end $$;

-- Pemohon tidak menerima berkas milik bendahara.
create or replace function public.open_revision(p_code text, p_hash text, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
              where tf.transaction_id = t.id and tf.version = t.version and f.kind <> 'BUKTI_BAYAR'));
end $$;

-- Kiriman ulang revisi dengan isi yang sudah diubah tidak lagi diam-diam dianggap berhasil: sidik isinya dibandingkan seperti pengajuan pertama.
alter table public.transaction_secrets add column revision_hash text;
create or replace function public.revise_guest(p jsonb, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.transactions; v_session uuid := (p ->> 'upload_session_id')::uuid; v_tx uuid; v_total bigint; v_hash text;
  v_late boolean; v_new_account boolean; v_date date := (p ->> 'purchase_date')::date;
begin
  select transaction_id into v_tx from public.upload_sessions where id = v_session and expires_at > p_now;
  if v_tx is null then raise exception 'SESI_BERAKHIR|Sesi revisi sudah berakhir. Buka lagi dari halaman Cek Status.'; end if;
  select * into t from public.transactions where id = v_tx for update;
  select revision_hash into v_hash from public.transaction_secrets where transaction_id = v_tx and revision_key = (p ->> 'idempotency_key')::uuid;
  if found then
    if v_hash <> p ->> 'payload_hash' then raise exception 'IDEMPOTENSI_BEDA|Revisi dengan kunci ini sudah tersimpan dengan isi berbeda. Muat ulang halaman.'; end if;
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
  update public.transaction_secrets set revision_key = (p ->> 'idempotency_key')::uuid, revision_hash = p ->> 'payload_hash',
    account_cipher = coalesce(p -> 'recipient' ->> 'cipher', account_cipher) where transaction_id = v_tx;
  perform app.write_content(v_tx, t.version + 1, p, v_session);
  perform app.audit('DIREVISI', 'transaksi', v_tx::text,
    jsonb_build_object('versi', t.version + 1, 'total', v_total, 'total_lama', t.total, 'rekening_diganti', v_new_account), 'Pemohon');
  return app.receipt(v_tx);
end $$;

-- Permintaan revisi yang tidak kunjung dijawab, atau yang ternyata sudah jelas lewat chat, bisa langsung diputuskan.
create or replace function public.review_transaction(p_id uuid, p_version integer, p_decision text, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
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
  if not (t.review_status in ('MENUNGGU', 'PERLU_REVISI')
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

-- Tim baru (p_id kosong) mendapat ID dari namanya. Sebelumnya ID diketik sendiri, dan ID yang sudah ada menimpa tim lain.
create or replace function public.save_team(p_id text, p_name text, p_position integer, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_base text; v_id text := p_id; n integer := 1;
begin
  perform app.require_perm('konfigurasi');
  if v_id is null then
    v_base := btrim(left(regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'), 32), '-');
    if length(v_base) < 2 then v_base := btrim('tim-' || v_base, '-'); end if;
    v_id := v_base;
    while exists (select 1 from public.teams where id = v_id) loop n := n + 1; v_id := v_base || '-' || n; end loop;
  end if;
  insert into public.teams values (v_id, btrim(p_name), p_position, p_active)
    on conflict (id) do update set name = excluded.name, position = excluded.position, active = excluded.active;
  perform app.audit('TIM', 'tim', v_id, jsonb_build_object('nama', btrim(p_name), 'aktif', p_active));
exception when unique_violation then raise exception 'ISIAN_TIDAK_SAH|Nama tim sudah dipakai.';
end $$;

-- Mengisi anggaran banyak tim dengan satu alasan. Yang angkanya tidak berubah tidak ikut dicatat.
create function public.set_budgets(p_amounts jsonb, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  perform app.require_perm('anggaran');
  for r in select a.key team, a.value::bigint amount from jsonb_each_text(p_amounts) a
           left join public.budgets b on b.team_id = a.key and b.period_id = (select id from public.periods where active)
           where a.value is not null and a.value::bigint <> coalesce(b.amount, 0) loop
    perform public.set_budget(r.team, r.amount, p_reason);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'ISIAN_TIDAK_SAH|Belum ada angka yang berubah.'; end if;
  return n;
end $$;
revoke all on function public.set_budgets(jsonb, text) from public, anon, authenticated;
grant execute on function public.set_budgets(jsonb, text) to authenticated;

-- `verify`: uangnya sudah terlihat di rekening, jadi dicatat dan diverifikasi sekaligus. Aturan haknya tetap milik decide_income.
create or replace function public.record_income(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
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
    if (p ->> 'verify')::boolean then perform public.decide_income(v_id, 'VERIFIKASI'); end if;
  end if;
  return (p ->> 'id')::uuid;
end $$;

-- Tanda terima disusun dari yang tersimpan, bukan dari isian di layar.
create or replace function app.receipt(p_tx uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'code', t.code, 'kind', t.kind, 'total', t.total, 'is_late', t.is_late, 'version', t.version,
    'submitted_at', t.first_submitted_at, 'review_status', t.review_status, 'payment_status', t.payment_status,
    'buyer_name', t.buyer_name, 'contact_wa', t.contact_wa, 'purchase_date', t.purchase_date,
    'teams', (select jsonb_agg(tm.name order by a.position) from public.transaction_allocations a join public.teams tm on tm.id = a.team_id
              where a.transaction_id = t.id and a.version = t.version),
    'item_count', (select count(*) from public.transaction_items i where i.transaction_id = t.id and i.version = t.version))
  from public.transactions t where t.id = p_tx
$$;

-- Jawaban kiriman pertama bisa hilang di jalan walau datanya sudah tersimpan. Tanda terimanya bisa diminta lagi
-- dengan kunci acak yang hanya dikenal pengirimnya: tamu untuk kiriman tamu, bendahara untuk catatannya sendiri.
create function public.stored_submission(p_key uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is not null then perform app.require_perm('catat'); end if;
  return (select app.receipt(t.id) from public.transaction_secrets s join public.transactions t on t.id = s.transaction_id
          where p_key in (s.idempotency_key, s.revision_key) and t.created_by is not distinct from auth.uid());
end $$;
revoke all on function public.stored_submission(uuid) from public, anon, authenticated;
grant execute on function public.stored_submission(uuid) to authenticated, service_role;
