-- Peran LIHAT: membaca semua yang dibaca bendahara, tanpa satu pun tindakan.
-- role_permissions sengaja tetap hanya menerima B1 dan B2, jadi peran ini tidak pernah bisa diberi hak.
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('B1', 'B2', 'LIHAT'));

create or replace function public.retry_jobs() returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not exists (select 1 from public.profiles p join public.role_permissions r on r.role = p.role where p.user_id = auth.uid() and p.active) then
    raise exception 'TIDAK_BERWENANG|Akun kamu tidak punya hak untuk tindakan ini.';
  end if;
  update public.outbox set status = 'MENUNGGU', attempts = 0, next_attempt_at = now() where status in ('GAGAL', 'MENUNGGU');
  get diagnostics n = row_count;
  return n;
end $$;
