-- Satu pembelian boleh dibebankan ke berapa pun tim yang aktif, dibagi rata seperti sebelumnya.
alter table public.transaction_allocations drop constraint transaction_allocations_position_check;
alter table public.transaction_allocations add constraint transaction_allocations_position_check check (position >= 1);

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
