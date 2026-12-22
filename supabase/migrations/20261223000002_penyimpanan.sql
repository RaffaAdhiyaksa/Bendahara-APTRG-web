-- Pemakaian penyimpanan bukti, supaya bendahara tahu jauh sebelum jatahnya habis.
create function public.storage_usage() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_staff() then raise exception 'TIDAK_BERWENANG|Masuk dulu sebagai bendahara.'; end if;
  return (select jsonb_build_object('bytes', coalesce(sum(size_bytes), 0), 'files', count(*)) from public.files where in_storage);
end $$;
revoke all on function public.storage_usage() from public, anon, authenticated;
grant execute on function public.storage_usage() to authenticated, service_role;
