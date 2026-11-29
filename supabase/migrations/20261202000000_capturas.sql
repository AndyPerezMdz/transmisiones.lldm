-- Fotos de partituras y del himnario para leer cantos (Cantos → Leer de una foto).
-- Son temporales: la app las borra al guardar o descartar el canto, y las que se quedan
-- olvidadas más de 2 horas se borran la próxima vez que alguien del equipo abre Cantos.
-- Ruta: capturas/<id del equipo>/<archivo>. Solo los miembros de ese equipo las ven.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('capturas', 'capturas', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.es_captura_mia(nombre text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when (storage.foldername(nombre))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then public.is_member(((storage.foldername(nombre))[1])::uuid) else false end
$$;
revoke all on function public.es_captura_mia(text) from public;
grant execute on function public.es_captura_mia(text) to authenticated;

drop policy if exists "Capturas: subir (miembros)" on storage.objects;
create policy "Capturas: subir (miembros)" on storage.objects for insert to authenticated
  with check (bucket_id = 'capturas' and public.es_captura_mia(name));
drop policy if exists "Capturas: ver (miembros)" on storage.objects;
create policy "Capturas: ver (miembros)" on storage.objects for select to authenticated
  using (bucket_id = 'capturas' and public.es_captura_mia(name));
drop policy if exists "Capturas: borrar (miembros)" on storage.objects;
create policy "Capturas: borrar (miembros)" on storage.objects for delete to authenticated
  using (bucket_id = 'capturas' and public.es_captura_mia(name));
