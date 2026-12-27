-- Notifikasi perangkat, hasil baca nota, dan laju belanja tim. Hanya menambah, jadi versi web sebelumnya tetap berjalan di atasnya.

-- ---------- Notifikasi ----------
-- Satu baris per perangkat dan tujuannya: akun bendahara, atau satu pengajuan milik pemohon.
create table public.push_subscriptions (
  id bigint generated always as identity primary key,
  endpoint text not null check (length(endpoint) between 20 and 1000),
  p256dh text not null check (length(p256dh) between 80 and 100),
  auth text not null check (length(auth) between 16 and 40),
  user_id uuid references public.profiles on delete cascade,
  transaction_id uuid references public.transactions on delete cascade,
  created_at timestamptz not null default now(),
  check (num_nonnulls(user_id, transaction_id) = 1),
  unique nulls not distinct (endpoint, user_id, transaction_id)
);
create index push_subscriptions_user on public.push_subscriptions (user_id);
create index push_subscriptions_transaction on public.push_subscriptions (transaction_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;

-- Bendahara: perangkat pindah ke akun yang terakhir masuk. Pemohon: hanya pengajuan yang tokennya dipegang perangkat itu.
create function public.save_push(p_sub jsonb, p_user uuid, p_mine jsonb default '[]') returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if p_user is not null then
    delete from public.push_subscriptions where endpoint = p_sub ->> 'endpoint' and user_id is not null and user_id <> p_user;
  end if;
  insert into public.push_subscriptions (endpoint, p256dh, auth, user_id, transaction_id)
  select p_sub ->> 'endpoint', p_sub ->> 'p256dh', p_sub ->> 'auth', p_user, x.id
  from (select null::uuid id where p_user is not null
        union all
        select t.id from jsonb_array_elements(p_mine) m join public.transactions t on t.code = m ->> 'code'
          join public.transaction_secrets s on s.transaction_id = t.id and s.tracking_hash = m ->> 'hash' where p_user is null) x
  on conflict (endpoint, user_id, transaction_id) do update set p256dh = excluded.p256dh, auth = excluded.auth;
  get diagnostics v_n = row_count;
  -- Paling banyak 10 perangkat per tujuan; yang terlama digantikan.
  delete from public.push_subscriptions where id in (
    select id from (select id, row_number() over (partition by user_id, transaction_id order by id desc) n from public.push_subscriptions
      where user_id = p_user or transaction_id in (select transaction_id from public.push_subscriptions where endpoint = p_sub ->> 'endpoint' and p_user is null)) z where n > 10);
  return v_n;
end $$;

-- Siapa yang perlu tahu keadaan pengajuan saat ini. Hak akses dibaca saat mengirim, jadi akun yang dicabut langsung berhenti menerima.
create function public.push_targets(p_tx uuid, p_actor uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with t as (
    select *, case when review_status = 'MENUNGGU' then 'tinjau' when review_status = 'DISETUJUI' and payment_status = 'BELUM_DIBAYAR' then 'bayar'
      when payment_status = 'PERLU_REKONSILIASI' then 'rekonsiliasi' end need
    from public.transactions where id = p_tx
  )
  select jsonb_build_object('code', t.code, 'buyer_name', t.buyer_name, 'purpose', t.purpose, 'total', t.total, 'version', t.version,
    'review_status', t.review_status, 'payment_status', t.payment_status,
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]')
      from public.push_subscriptions s join public.profiles p on p.user_id = s.user_id and p.active
        join public.role_permissions r on r.role = p.role and r.permission = t.need where s.user_id is distinct from p_actor),
    'member', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]')
      from public.push_subscriptions s where s.transaction_id = t.id))
  from t
$$;

-- ---------- Hasil baca nota ----------
alter table public.files add column reading jsonb;

-- ---------- Laju belanja ----------
create function public.budget_pace() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_staff() then raise exception 'TIDAK_BERWENANG|Masuk dulu sebagai bendahara.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', x.team_id, 'first_on', x.first_on, 'recent', x.recent, 'n', x.n)), '[]') from (
    select a.team_id, min(e.occurred_on) first_on, count(distinct e.payment_id) n,
      coalesce(-sum(a.amount) filter (where e.occurred_on > app.wib_date(now()) - 60), 0) recent
    from public.ledger_allocations a join public.ledger_entries e on e.id = a.entry_id join public.periods p on p.id = e.period_id and p.active
    group by a.team_id having sum(a.amount) < 0) x);
end $$;

revoke all on function public.save_push(jsonb, uuid, jsonb), public.push_targets(uuid, uuid), public.budget_pace() from public, anon, authenticated;
grant execute on function public.save_push(jsonb, uuid, jsonb), public.push_targets(uuid, uuid) to service_role;
grant execute on function public.budget_pace() to authenticated, service_role;
