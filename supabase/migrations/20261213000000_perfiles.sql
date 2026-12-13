-- =====================================================================
-- Perfiles: nombre, foto y preferencias de cada persona.
-- Las preferencias (tema claro u oscuro, modo experto, vista, paneles
-- plegados) siguen a la persona en cualquier computadora.
-- =====================================================================

create table if not exists public.perfiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  nombre        text not null default '' check (char_length(nombre) <= 80),
  foto          text check (foto is null or char_length(foto) <= 300),   -- ruta en el bucket "avatares"
  preferencias  jsonb not null default '{}'::jsonb
                check (jsonb_typeof(preferencias) = 'object' and pg_column_size(preferencias) < 16384),
  updated_at    timestamptz not null default now()
);
alter table public.perfiles enable row level security;

drop trigger if exists perfiles_updated_at on public.perfiles;
create trigger perfiles_updated_at before update on public.perfiles
  for each row execute function public.tocar_updated_at();

-- ¿Esa persona está en alguno de mis equipos? (o soy yo). Recibe texto para servir también con las carpetas de las fotos.
create or replace function public.comparte_equipo(otro text) returns boolean
language sql stable security definer set search_path = '' as $$
  select otro = (select auth.uid())::text or exists (
    select 1 from public.team_members a
    join public.team_members b on b.team_id = a.team_id
    where a.user_id = (select auth.uid()) and b.user_id::text = otro);
$$;
revoke all on function public.comparte_equipo(text) from public;
grant execute on function public.comparte_equipo(text) to authenticated;

-- Ves tu perfil y el de tu equipo (nombre y foto); solo cambias el tuyo. Se borra junto con la cuenta.
drop policy if exists "Perfiles: ver (yo y mi equipo)" on public.perfiles;
create policy "Perfiles: ver (yo y mi equipo)" on public.perfiles for select to authenticated
  using (public.comparte_equipo(id::text));
drop policy if exists "Perfiles: crear el mío" on public.perfiles;
create policy "Perfiles: crear el mío" on public.perfiles for insert to authenticated
  with check (id = (select auth.uid()));
drop policy if exists "Perfiles: cambiar el mío" on public.perfiles;
create policy "Perfiles: cambiar el mío" on public.perfiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
grant select, insert, update on public.perfiles to authenticated;

-- El nombre del perfil también se ve en la lista del equipo.
create or replace function public.perfil_nombre_al_equipo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.nombre <> '' then
    update public.team_members set name = new.nombre where user_id = new.id and name is distinct from new.nombre;
  end if;
  return new;
end;
$$;
revoke all on function public.perfil_nombre_al_equipo() from public, anon, authenticated;
drop trigger if exists perfiles_nombre_equipo on public.perfiles;
create trigger perfiles_nombre_equipo after insert or update of nombre on public.perfiles
  for each row execute function public.perfil_nombre_al_equipo();

-- Fotos de perfil: privadas (solo tu equipo las ve), hasta 2 MB, cada quien en su carpeta.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatares', 'avatares', false, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Avatares: ver (yo y mi equipo)" on storage.objects;
create policy "Avatares: ver (yo y mi equipo)" on storage.objects for select to authenticated
  using (bucket_id = 'avatares' and public.comparte_equipo((storage.foldername(name))[1]));
drop policy if exists "Avatares: subir a mi carpeta" on storage.objects;
create policy "Avatares: subir a mi carpeta" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "Avatares: cambiar mis fotos" on storage.objects;
create policy "Avatares: cambiar mis fotos" on storage.objects for update to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "Avatares: borrar mis fotos" on storage.objects;
create policy "Avatares: borrar mis fotos" on storage.objects for delete to authenticated
  using (bucket_id = 'avatares' and (storage.foldername(name))[1] = (select auth.uid())::text);
