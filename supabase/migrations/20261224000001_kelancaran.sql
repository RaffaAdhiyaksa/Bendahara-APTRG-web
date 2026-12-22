-- Pemakaian dihitung dari isi penyimpanan yang sebenarnya, termasuk unggahan yang belum selesai diperiksa.
create or replace function public.storage_usage() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  -- Tanpa auth.uid() berarti service role: anon tidak punya hak menjalankan fungsi ini.
  if auth.uid() is not null and not app.is_staff() then raise exception 'TIDAK_BERWENANG|Masuk dulu sebagai bendahara.'; end if;
  return (select jsonb_build_object('bytes', coalesce(sum((metadata ->> 'size')::bigint), 0), 'files', count(*)) from storage.objects where bucket_id = 'bukti');
end $$;

-- Objek lebih dari sehari yang tidak dimiliki catatan berkas mana pun. Hanya untuk pembersihan harian.
create function public.stray_objects() returns setof text language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o where o.bucket_id = 'bukti' and o.created_at < now() - interval '1 day'
    and not exists (select 1 from public.files f where f.storage_path = o.name) limit 500
$$;
revoke all on function public.stray_objects() from public, anon, authenticated;
grant execute on function public.stray_objects() to service_role;
