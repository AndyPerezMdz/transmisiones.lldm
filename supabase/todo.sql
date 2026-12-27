-- =====================================================================
-- Cabina en Vivo: TODO el SQL en un solo archivo.
-- Pégalo completo en Supabase → SQL Editor → Run.
-- Se puede correr las veces que quieras: lo que ya existe se queda igual
-- y solo agrega lo que falta. (Es lo mismo que supabase/migrations/.)
-- =====================================================================

create extension if not exists pgcrypto;

create or replace function public.tocar_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------- Cantos ----------------------------------------------------
create table if not exists public.songs (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('hymn', 'coro')),
  number      integer check (number between 1 and 9999),
  title       text not null check (char_length(title) between 1 and 200),
  sections    jsonb not null default '[]'::jsonb check (jsonb_typeof(sections) = 'array'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint songs_owner_kind_number_key unique (owner, kind, number)
);
create index if not exists songs_owner_idx on public.songs (owner);
drop trigger if exists songs_updated_at on public.songs;
create trigger songs_updated_at before update on public.songs
  for each row execute function public.tocar_updated_at();

alter table public.songs enable row level security;
drop policy if exists "Cada quien ve sus cantos" on public.songs;
create policy "Cada quien ve sus cantos" on public.songs
  for select to authenticated using (owner = (select auth.uid()));
drop policy if exists "Cada quien agrega sus cantos" on public.songs;
create policy "Cada quien agrega sus cantos" on public.songs
  for insert to authenticated with check (owner = (select auth.uid()));
drop policy if exists "Cada quien edita sus cantos" on public.songs;
create policy "Cada quien edita sus cantos" on public.songs
  for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
drop policy if exists "Cada quien borra sus cantos" on public.songs;
create policy "Cada quien borra sus cantos" on public.songs
  for delete to authenticated using (owner = (select auth.uid()));

-- ---------- Salas: lo que está al aire y el diseño de cada templo -------
-- Las pantallas y OBS leen la sala sin iniciar sesión (es lo mismo que se
-- ve en las TVs). Solo el dueño la puede cambiar.
create table if not exists public.rooms (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null default 'Templo' check (char_length(name) between 1 and 80),
  state       jsonb not null default '{}'::jsonb check (jsonb_typeof(state) = 'object'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.rooms
  add column if not exists design jsonb not null default '{}'::jsonb
  check (jsonb_typeof(design) = 'object');
create index if not exists rooms_owner_idx on public.rooms (owner);
drop trigger if exists rooms_updated_at on public.rooms;
create trigger rooms_updated_at before update on public.rooms
  for each row execute function public.tocar_updated_at();

alter table public.rooms enable row level security;
drop policy if exists "Las pantallas leen la sala" on public.rooms;
create policy "Las pantallas leen la sala" on public.rooms
  for select to anon, authenticated using (true);
drop policy if exists "El dueño crea salas" on public.rooms;
create policy "El dueño crea salas" on public.rooms
  for insert to authenticated with check (owner = (select auth.uid()));
drop policy if exists "El dueño controla su sala" on public.rooms;
create policy "El dueño controla su sala" on public.rooms
  for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
drop policy if exists "El dueño borra su sala" on public.rooms;
create policy "El dueño borra su sala" on public.rooms
  for delete to authenticated using (owner = (select auth.uid()));

-- Cambios en tiempo real para TVs y OBS.
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms') then
    alter publication supabase_realtime add table public.rooms;
  end if;
end;
$$;

-- ---------- Imágenes del diseño (letrero, fondo, logo) -----------------
-- Lectura pública porque OBS y las TVs las cargan sin sesión;
-- cada usuario solo escribe en su propia carpeta.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('disenos', 'disenos', true, 8388608, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Diseños: ver mis archivos" on storage.objects;
create policy "Diseños: ver mis archivos" on storage.objects
  for select to authenticated
  using (bucket_id = 'disenos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "Diseños: subir a mi carpeta" on storage.objects;
create policy "Diseños: subir a mi carpeta" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'disenos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "Diseños: cambiar mis archivos" on storage.objects;
create policy "Diseños: cambiar mis archivos" on storage.objects
  for update to authenticated
  using (bucket_id = 'disenos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'disenos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "Diseños: borrar mis archivos" on storage.objects;
create policy "Diseños: borrar mis archivos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'disenos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- =====================================================================
-- Equipos (compartir cantos, salas y diseños con la congregación)
-- =====================================================================
-- Equipos: cantos, salas y diseños se comparten con toda la congregación.
-- Los administradores invitan por correo; quien se registra sin invitación no ve nada.

-- ---------- Tablas ----------
create table if not exists public.teams (
  id          uuid primary key default gen_random_uuid(),
  name        text not null default 'Mi congregación' check (char_length(name) between 1 and 80),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists public.team_members (
  team_id   uuid not null references public.teams (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  role      text not null default 'miembro' check (role in ('admin', 'miembro')),
  email     text,
  name      text,
  added_at  timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index if not exists team_members_user_idx on public.team_members (user_id);

create table if not exists public.team_invites (
  team_id     uuid not null references public.teams (id) on delete cascade,
  email       text not null check (email = lower(email) and position('@' in email) > 1),
  role        text not null default 'miembro' check (role in ('admin', 'miembro')),
  invited_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (team_id, email)
);
create index if not exists team_invites_email_idx on public.team_invites (email);

alter table public.songs add column if not exists team_id uuid references public.teams (id) on delete cascade;
alter table public.rooms add column if not exists team_id uuid references public.teams (id) on delete cascade;
create index if not exists songs_team_idx on public.songs (team_id);
create index if not exists rooms_team_idx on public.rooms (team_id);

-- ---------- Funciones de permiso (no dependen de RLS para no ciclarse) ----------
create or replace function public.is_member(t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_members m where m.team_id = t and m.user_id = (select auth.uid()));
$$;
create or replace function public.is_admin(t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_members m where m.team_id = t and m.user_id = (select auth.uid()) and m.role = 'admin');
$$;
revoke all on function public.is_member(uuid), public.is_admin(uuid) from public;
grant execute on function public.is_member(uuid), public.is_admin(uuid) to authenticated, anon;

-- Quien crea un equipo queda como administrador.
create or replace function public.team_creator_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.created_by is not null then
    insert into public.team_members (team_id, user_id, role, email, name)
    select new.id, u.id, 'admin', u.email, coalesce(u.raw_user_meta_data ->> 'name', '')
    from auth.users u where u.id = new.created_by
    on conflict do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists teams_creator_admin on public.teams;
create trigger teams_creator_admin after insert on public.teams
  for each row execute function public.team_creator_admin();

-- Siempre debe quedar al menos un administrador.
create or replace function public.keep_one_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin')
     and exists (select 1 from public.teams t where t.id = old.team_id)
     and not exists (select 1 from public.team_members m
                     where m.team_id = old.team_id and m.role = 'admin' and m.user_id <> old.user_id) then
    raise exception 'El equipo necesita al menos un administrador.';
  end if;
  return coalesce(new, old);
end;
$$;
drop trigger if exists team_members_keep_admin on public.team_members;
create trigger team_members_keep_admin before update or delete on public.team_members
  for each row execute function public.keep_one_admin();

-- Al entrar, se aceptan las invitaciones hechas a tu correo (solo si ya lo confirmaste).
create or replace function public.accept_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  my_email text;
  my_name text;
  n integer;
begin
  select lower(u.email), coalesce(u.raw_user_meta_data ->> 'name', '') into my_email, my_name
  from auth.users u where u.id = me and u.email_confirmed_at is not null;
  if my_email is null then return 0; end if;
  insert into public.team_members (team_id, user_id, role, email, name)
  select i.team_id, me, i.role, my_email, my_name from public.team_invites i where i.email = my_email
  on conflict (team_id, user_id) do nothing;
  get diagnostics n = row_count;
  delete from public.team_invites where email = my_email;
  return n;
end;
$$;
revoke all on function public.accept_invites() from public;
grant execute on function public.accept_invites() to authenticated;

-- ---------- Pasar lo que ya existe a un equipo por persona ----------
do $$
declare u uuid; t uuid;
begin
  for u in (select owner from public.rooms where team_id is null union select owner from public.songs where team_id is null) loop
    select m.team_id into t from public.team_members m where m.user_id = u and m.role = 'admin' order by m.added_at limit 1;
    if t is null then
      insert into public.teams (name, created_by) values ('Mi congregación', u) returning id into t;
    end if;
    update public.rooms set team_id = t where owner = u and team_id is null;
    update public.songs set team_id = t where owner = u and team_id is null;
  end loop;
end;
$$;
alter table public.songs alter column team_id set not null;
alter table public.rooms alter column team_id set not null;

-- Los números de himno/coro ahora son únicos por equipo.
alter table public.songs drop constraint if exists songs_owner_kind_number_key;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'songs_team_kind_number_key') then
    alter table public.songs add constraint songs_team_kind_number_key unique (team_id, kind, number);
  end if;
end $$;

-- ---------- Reglas (RLS) ----------
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_invites enable row level security;

drop policy if exists "Equipos: ver los míos" on public.teams;
create policy "Equipos: ver los míos" on public.teams for select to authenticated using (public.is_member(id) or created_by = (select auth.uid()));
drop policy if exists "Equipos: crear" on public.teams;
create policy "Equipos: crear" on public.teams for insert to authenticated with check (created_by = (select auth.uid()));
drop policy if exists "Equipos: cambiar (admin)" on public.teams;
create policy "Equipos: cambiar (admin)" on public.teams for update to authenticated using (public.is_admin(id)) with check (public.is_admin(id));
drop policy if exists "Equipos: borrar (admin)" on public.teams;
create policy "Equipos: borrar (admin)" on public.teams for delete to authenticated using (public.is_admin(id));

drop policy if exists "Miembros: ver a mi equipo" on public.team_members;
create policy "Miembros: ver a mi equipo" on public.team_members for select to authenticated using (public.is_member(team_id));
drop policy if exists "Miembros: cambiar rol (admin)" on public.team_members;
create policy "Miembros: cambiar rol (admin)" on public.team_members for update to authenticated using (public.is_admin(team_id)) with check (public.is_admin(team_id));
drop policy if exists "Miembros: quitar (admin) o salirme" on public.team_members;
create policy "Miembros: quitar (admin) o salirme" on public.team_members for delete to authenticated
  using (public.is_admin(team_id) or user_id = (select auth.uid()));

drop policy if exists "Invitaciones: ver (admin)" on public.team_invites;
create policy "Invitaciones: ver (admin)" on public.team_invites for select to authenticated using (public.is_admin(team_id));
drop policy if exists "Invitaciones: crear (admin)" on public.team_invites;
create policy "Invitaciones: crear (admin)" on public.team_invites for insert to authenticated with check (public.is_admin(team_id));
drop policy if exists "Invitaciones: borrar (admin)" on public.team_invites;
create policy "Invitaciones: borrar (admin)" on public.team_invites for delete to authenticated using (public.is_admin(team_id));

-- Cantos: todo el equipo los ve y los edita.
drop policy if exists "Cada quien ve sus cantos" on public.songs;
drop policy if exists "Cada quien agrega sus cantos" on public.songs;
drop policy if exists "Cada quien edita sus cantos" on public.songs;
drop policy if exists "Cada quien borra sus cantos" on public.songs;
drop policy if exists "Cantos: ver (equipo)" on public.songs;
create policy "Cantos: ver (equipo)" on public.songs for select to authenticated using (public.is_member(team_id));
drop policy if exists "Cantos: agregar (equipo)" on public.songs;
create policy "Cantos: agregar (equipo)" on public.songs for insert to authenticated with check (public.is_member(team_id));
drop policy if exists "Cantos: editar (equipo)" on public.songs;
create policy "Cantos: editar (equipo)" on public.songs for update to authenticated using (public.is_member(team_id)) with check (public.is_member(team_id));
drop policy if exists "Cantos: borrar (equipo)" on public.songs;
create policy "Cantos: borrar (equipo)" on public.songs for delete to authenticated using (public.is_member(team_id));

-- Salas: las pantallas y OBS las leen sin sesión; el equipo las opera; solo admins crean o borran.
drop policy if exists "El dueño crea salas" on public.rooms;
drop policy if exists "El dueño controla su sala" on public.rooms;
drop policy if exists "El dueño borra su sala" on public.rooms;
drop policy if exists "Salas: crear (admin)" on public.rooms;
create policy "Salas: crear (admin)" on public.rooms for insert to authenticated with check (public.is_admin(team_id));
drop policy if exists "Salas: operar (equipo)" on public.rooms;
create policy "Salas: operar (equipo)" on public.rooms for update to authenticated using (public.is_member(team_id)) with check (public.is_member(team_id));
drop policy if exists "Salas: borrar (admin)" on public.rooms;
create policy "Salas: borrar (admin)" on public.rooms for delete to authenticated using (public.is_admin(team_id));

-- =====================================================================
-- Apariencia
-- =====================================================================
-- Paleta de colores de la app, por equipo (la cambian los administradores).
alter table public.teams
  add column if not exists theme jsonb not null default '{}'::jsonb
  check (jsonb_typeof(theme) = 'object');

-- =====================================================================
-- Manual de usuario: un PDF en el bucket "manual" que cualquier usuario con sesión puede abrir.
-- El archivo se sube desde el panel de Supabase (Storage → manual) con el nombre manual-cabina-en-vivo.pdf.
insert into storage.buckets (id, name, public, allowed_mime_types)
values ('manual', 'manual', false, array['application/pdf'])
on conflict (id) do nothing;
drop policy if exists "Manual: leer (con sesión)" on storage.objects;
create policy "Manual: leer (con sesión)" on storage.objects
  for select to authenticated using (bucket_id = 'manual');

-- =====================================================================
-- Calidad: canal privado del Oído, reporte de errores y respaldo automático semanal.

-- ---------- Oído: solo el equipo de la sala manda o recibe (Realtime privado) ----------
do $$ begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists "Oído: recibir (equipo)" on realtime.messages';
    execute $p$create policy "Oído: recibir (equipo)" on realtime.messages for select to authenticated
      using (realtime.topic() like 'oido-%' and exists (
        select 1 from public.rooms r where r.id::text = substr(realtime.topic(), 6) and public.is_member(r.team_id)))$p$;
    execute 'drop policy if exists "Oído: mandar (equipo)" on realtime.messages';
    execute $p$create policy "Oído: mandar (equipo)" on realtime.messages for insert to authenticated
      with check (realtime.topic() like 'oido-%' and exists (
        select 1 from public.rooms r where r.id::text = substr(realtime.topic(), 6) and public.is_member(r.team_id)))$p$;
  end if;
end $$;

-- ---------- Errores que ocurren en el navegador (se ven desde el panel de Supabase) ----------
create table if not exists public.errores (
  id         bigint generated always as identity primary key,
  creado     timestamptz not null default now(),
  user_id    uuid default auth.uid(),
  pagina     text check (char_length(pagina) <= 300),
  mensaje    text not null check (char_length(mensaje) between 1 and 1000),
  detalle    text check (char_length(detalle) <= 4000),
  navegador  text check (char_length(navegador) <= 300)
);
create index if not exists errores_creado_idx on public.errores (creado desc);
alter table public.errores enable row level security;
-- Cualquiera (también OBS sin sesión) puede reportar; nadie puede leer desde la app.
drop policy if exists "Errores: reportar" on public.errores;
create policy "Errores: reportar" on public.errores for insert to anon, authenticated
  with check (user_id is null or user_id = (select auth.uid()));
grant insert on public.errores to anon, authenticated;

-- ---------- Respaldo automático: una copia por equipo cada semana (se guardan las últimas 8) ----------
create table if not exists public.respaldos (
  id       bigint generated always as identity primary key,
  team_id  uuid not null references public.teams (id) on delete cascade,
  creado   timestamptz not null default now(),
  cantos   integer not null default 0,
  datos    jsonb not null
);
create index if not exists respaldos_team_idx on public.respaldos (team_id, creado desc);
alter table public.respaldos enable row level security;
drop policy if exists "Respaldos: ver (equipo)" on public.respaldos;
create policy "Respaldos: ver (equipo)" on public.respaldos for select to authenticated using (public.is_member(team_id));
grant select on public.respaldos to authenticated;

create or replace function public.respaldar_equipos() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into public.respaldos (team_id, cantos, datos)
  select t.id,
    (select count(*) from public.songs s where s.team_id = t.id),
    jsonb_build_object('app', 'Cabina en Vivo', 'version', 1, 'fecha', now(), 'equipo', t.name, 'automatico', true,
      'cantos', coalesce((select jsonb_agg(jsonb_build_object('kind', s.kind, 'number', s.number, 'title', s.title, 'sections', s.sections)
                          order by s.kind, s.number nulls last, s.title) from public.songs s where s.team_id = t.id), '[]'::jsonb),
      'salas', coalesce((select jsonb_agg(jsonb_build_object('name', r.name, 'design', r.design) order by r.created_at)
                         from public.rooms r where r.team_id = t.id), '[]'::jsonb))
  from public.teams t;
  get diagnostics n = row_count;
  delete from public.respaldos x where x.id in (
    select id from (select id, row_number() over (partition by team_id order by creado desc) as k from public.respaldos) q where q.k > 8);
  delete from public.errores where creado < now() - interval '90 days';
  return n;
end $$;
revoke all on function public.respaldar_equipos() from public, anon, authenticated;

-- Programación semanal con pg_cron (domingo 06:00 UTC = 00:00 en el centro de México).
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.unschedule(jobid) from cron.job where jobname = 'cabina-respaldo-semanal';
    perform cron.schedule('cabina-respaldo-semanal', '0 6 * * 0', 'select public.respaldar_equipos()');
  end if;
end $$;

-- Registro del culto en la nube: lo que se escuchó y lo que se puso, por sala y por día.
-- Lo escribe la cabina (cualquier miembro del equipo) y se descarga desde Salas.
create table if not exists public.registros (
  id          uuid primary key default gen_random_uuid(),
  room_id     uuid not null references public.rooms (id) on delete cascade,
  team_id     uuid not null references public.teams (id) on delete cascade,
  fecha       date not null,
  datos       jsonb not null default '{}'::jsonb check (jsonb_typeof(datos) = 'object' and pg_column_size(datos) < 2000000),
  actualizado timestamptz not null default now(),
  unique (room_id, fecha)
);
create index if not exists registros_team_fecha on public.registros (team_id, fecha desc);
alter table public.registros enable row level security;

drop policy if exists "Registros: ver (miembros)" on public.registros;
create policy "Registros: ver (miembros)" on public.registros for select to authenticated
  using (public.is_member(team_id));
drop policy if exists "Registros: escribir (miembros)" on public.registros;
create policy "Registros: escribir (miembros)" on public.registros for insert to authenticated
  with check (public.is_member(team_id) and exists (select 1 from public.rooms r where r.id = room_id and r.team_id = registros.team_id));
drop policy if exists "Registros: actualizar (miembros)" on public.registros;
create policy "Registros: actualizar (miembros)" on public.registros for update to authenticated
  using (public.is_member(team_id))
  with check (public.is_member(team_id) and exists (select 1 from public.rooms r where r.id = room_id and r.team_id = registros.team_id));
drop policy if exists "Registros: borrar (admin)" on public.registros;
create policy "Registros: borrar (admin)" on public.registros for delete to authenticated
  using (public.is_admin(team_id));
grant select, insert, update, delete on public.registros to authenticated;

-- Se guardan 120 días; lo más viejo se borra con el respaldo semanal.
create or replace function public.limpiar_registros() returns void language sql security definer set search_path = '' as
$$ delete from public.registros where fecha < current_date - 120 $$;
revoke all on function public.limpiar_registros() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'cabina-limpiar-registros';
    perform cron.schedule('cabina-limpiar-registros', '15 6 * * 0', 'select public.limpiar_registros()');
  end if;
end $$;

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

-- =====================================================================
-- Papeles: qué puede hacer cada quien en el equipo.
--   Administrador: todo (invitar, cambiar papeles, crear, renombrar y borrar salas, colores).
--   Miembro: lo que digan sus papeles:
--     cabina → poner cosas al aire (y el Oído y el registro del culto)
--     diseno → letreros, logos y letra completa
--     cantos → agregar, corregir y borrar cantos
--   Un miembro sin papeles es "Solo ver".
-- Los miembros que ya existían se quedan con los tres papeles (nadie pierde nada).
-- =====================================================================

alter table public.team_members add column if not exists permisos text[] not null default array['cabina', 'diseno', 'cantos'];
alter table public.team_invites add column if not exists permisos text[] not null default array['cabina', 'diseno', 'cantos'];
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'team_members_permisos_validos') then
    alter table public.team_members add constraint team_members_permisos_validos check (permisos <@ array['cabina', 'diseno', 'cantos']::text[]);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'team_invites_permisos_validos') then
    alter table public.team_invites add constraint team_invites_permisos_validos check (permisos <@ array['cabina', 'diseno', 'cantos']::text[]);
  end if;
end $$;

-- ¿Tengo ese papel en ese equipo? (los administradores tienen todos)
create or replace function public.puede(t uuid, p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_members m where m.team_id = t and m.user_id = (select auth.uid())
    and (m.role = 'admin' or p = any (m.permisos)));
$$;
revoke all on function public.puede(uuid, text) from public;
grant execute on function public.puede(uuid, text) to authenticated, anon;

-- Al aceptar una invitación también se copian sus papeles.
create or replace function public.accept_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  my_email text;
  my_name text;
  n integer;
begin
  select lower(u.email), coalesce(u.raw_user_meta_data ->> 'name', '') into my_email, my_name
  from auth.users u where u.id = me and u.email_confirmed_at is not null;
  if my_email is null then return 0; end if;
  insert into public.team_members (team_id, user_id, role, permisos, email, name)
  select i.team_id, me, i.role, i.permisos, my_email, my_name from public.team_invites i where i.email = my_email
  on conflict (team_id, user_id) do nothing;
  get diagnostics n = row_count;
  delete from public.team_invites where email = my_email;
  return n;
end;
$$;
revoke all on function public.accept_invites() from public;
grant execute on function public.accept_invites() to authenticated;

-- ---------- Cantos: todo el equipo los ve; los cambia quien tiene el papel Cantos ----------
drop policy if exists "Cantos: agregar (equipo)" on public.songs;
drop policy if exists "Cantos: editar (equipo)" on public.songs;
drop policy if exists "Cantos: borrar (equipo)" on public.songs;
drop policy if exists "Cantos: agregar (papel Cantos)" on public.songs;
create policy "Cantos: agregar (papel Cantos)" on public.songs for insert to authenticated with check (public.puede(team_id, 'cantos'));
drop policy if exists "Cantos: editar (papel Cantos)" on public.songs;
create policy "Cantos: editar (papel Cantos)" on public.songs for update to authenticated
  using (public.puede(team_id, 'cantos')) with check (public.puede(team_id, 'cantos'));
drop policy if exists "Cantos: borrar (papel Cantos)" on public.songs;
create policy "Cantos: borrar (papel Cantos)" on public.songs for delete to authenticated using (public.puede(team_id, 'cantos'));

-- ---------- Salas: lo que está al aire (Cabina), el diseño (Diseño) y el nombre (admin) ----------
-- La regla de la tabla deja pasar a los miembros; este candado revisa qué columna cambió cada quien.
create or replace function public.salas_permisos() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then return new; end if; -- tareas internas (respaldo, panel de Supabase)
  if new.team_id is distinct from old.team_id or new.owner is distinct from old.owner then
    if not (public.is_admin(old.team_id) and public.is_admin(new.team_id)) then
      raise exception 'Solo un administrador puede mover la sala a otro equipo.' using errcode = '42501';
    end if;
  end if;
  if new.name is distinct from old.name and not public.is_admin(old.team_id) then
    raise exception 'Solo un administrador puede cambiarle el nombre a la sala.' using errcode = '42501';
  end if;
  if new.state is distinct from old.state and not public.puede(old.team_id, 'cabina') then
    raise exception 'Tu papel no te deja poner cosas al aire (falta el papel Cabina).' using errcode = '42501';
  end if;
  if new.design is distinct from old.design and not public.puede(old.team_id, 'diseno') then
    raise exception 'Tu papel no te deja cambiar el diseño (falta el papel Diseño).' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.salas_permisos() from public, anon, authenticated;
drop trigger if exists rooms_permisos on public.rooms;
create trigger rooms_permisos before update on public.rooms
  for each row execute function public.salas_permisos();

-- ---------- Registro del culto: lo escribe la cabina ----------
drop policy if exists "Registros: escribir (miembros)" on public.registros;
drop policy if exists "Registros: actualizar (miembros)" on public.registros;
drop policy if exists "Registros: escribir (papel Cabina)" on public.registros;
create policy "Registros: escribir (papel Cabina)" on public.registros for insert to authenticated
  with check (public.puede(team_id, 'cabina') and exists (select 1 from public.rooms r where r.id = room_id and r.team_id = registros.team_id));
drop policy if exists "Registros: actualizar (papel Cabina)" on public.registros;
create policy "Registros: actualizar (papel Cabina)" on public.registros for update to authenticated
  using (public.puede(team_id, 'cabina'))
  with check (public.puede(team_id, 'cabina') and exists (select 1 from public.rooms r where r.id = room_id and r.team_id = registros.team_id));

-- ---------- Oído: lo escucha todo el equipo; lo manda quien tiene el papel Cabina ----------
do $$ begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists "Oído: mandar (equipo)" on realtime.messages';
    execute 'drop policy if exists "Oído: mandar (papel Cabina)" on realtime.messages';
    execute $p$create policy "Oído: mandar (papel Cabina)" on realtime.messages for insert to authenticated
      with check (realtime.topic() like 'oido-%' and exists (
        select 1 from public.rooms r where r.id::text = substr(realtime.topic(), 6) and public.puede(r.team_id, 'cabina')))$p$;
  end if;
end $$;

-- =====================================================================
-- Bitácora: quién cambió qué (diseño, salas, papeles, invitaciones, cantos y colores).
-- Solo la ven los administradores. La escriben solos los candados (triggers): nadie la puede editar.
-- Se guarda un año.
-- =====================================================================

create table if not exists public.bitacora (
  id       bigint generated always as identity primary key,
  team_id  uuid not null references public.teams (id) on delete cascade,
  creado   timestamptz not null default now(),
  user_id  uuid default auth.uid(),
  quien    text,
  que      text not null check (que in ('diseno', 'sala', 'equipo', 'invitacion', 'cantos', 'apariencia')),
  detalle  text not null check (char_length(detalle) <= 500)
);
create index if not exists bitacora_team_creado on public.bitacora (team_id, creado desc);
alter table public.bitacora enable row level security;
drop policy if exists "Bitácora: ver (admin)" on public.bitacora;
create policy "Bitácora: ver (admin)" on public.bitacora for select to authenticated using (public.is_admin(team_id));
grant select on public.bitacora to authenticated;

-- Anota un renglón con el nombre de quien lo hizo (del perfil, del equipo o su correo).
create or replace function public.anotar(t uuid, q text, d text) returns void
language plpgsql security definer set search_path = '' as $$
declare yo uuid := auth.uid(); nombre text;
begin
  if t is null or not exists (select 1 from public.teams x where x.id = t) then return; end if; -- el equipo se está borrando
  if yo is not null then
    if to_regclass('public.perfiles') is not null then
      execute 'select nullif(nombre, '''') from public.perfiles where id = $1' into nombre using yo;
    end if;
    nombre := coalesce(nombre,
      (select coalesce(nullif(m.name, ''), m.email) from public.team_members m where m.team_id = t and m.user_id = yo),
      (select coalesce(nullif(u.raw_user_meta_data ->> 'name', ''), u.email) from auth.users u where u.id = yo));
  end if;
  insert into public.bitacora (team_id, user_id, quien, que, detalle) values (t, yo, coalesce(nombre, 'Sistema'), q, left(d, 500));
end;
$$;
revoke all on function public.anotar(uuid, text, text) from public, anon, authenticated;

-- Cómo se llaman los papeles en la bitácora
create or replace function public.papeles_texto(r text, p text[]) returns text
language sql immutable set search_path = '' as $$
  select case when r = 'admin' then 'Administrador'
    when coalesce(cardinality(p), 0) = 0 then 'Solo ver'
    else array_to_string(array(select case x when 'cabina' then 'Cabina' when 'diseno' then 'Diseño' when 'cantos' then 'Cantos' else x end
                               from unnest(p) x), ', ') end;
$$;

-- ---------- Salas ----------
create or replace function public.bitacora_salas() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then perform public.anotar(new.team_id, 'sala', format('Creó la sala “%s”', new.name));
  elsif tg_op = 'DELETE' then perform public.anotar(old.team_id, 'sala', format('Borró la sala “%s”', old.name));
  else
    if new.name is distinct from old.name then perform public.anotar(new.team_id, 'sala', format('Le cambió el nombre a la sala “%s”: ahora es “%s”', old.name, new.name)); end if;
    if new.design is distinct from old.design then perform public.anotar(new.team_id, 'diseno', format('Guardó cambios en el diseño de “%s”', new.name)); end if;
  end if;
  return null;
end;
$$;
drop trigger if exists rooms_bitacora on public.rooms;
create trigger rooms_bitacora after insert or delete or update of name, design on public.rooms
  for each row execute function public.bitacora_salas();

-- ---------- Equipo: personas, papeles, nombre y colores ----------
create or replace function public.bitacora_miembros() returns trigger
language plpgsql security definer set search_path = '' as $$
declare quien text;
begin
  quien := coalesce(nullif(coalesce(new.name, old.name), ''), coalesce(new.email, old.email), 'alguien');
  if tg_op = 'INSERT' then
    perform public.anotar(new.team_id, 'equipo', format('Entró %s al equipo (%s)', quien, public.papeles_texto(new.role, new.permisos)));
  elsif tg_op = 'DELETE' then
    if old.user_id = (select auth.uid()) then perform public.anotar(old.team_id, 'equipo', format('%s se salió del equipo', quien));
    else perform public.anotar(old.team_id, 'equipo', format('Quitó a %s del equipo', quien)); end if;
  elsif new.role is distinct from old.role or new.permisos is distinct from old.permisos then
    perform public.anotar(new.team_id, 'equipo', format('Cambió los papeles de %s: %s → %s', quien,
      public.papeles_texto(old.role, old.permisos), public.papeles_texto(new.role, new.permisos)));
  end if;
  return null;
end;
$$;
drop trigger if exists team_members_bitacora on public.team_members;
create trigger team_members_bitacora after insert or delete or update of role, permisos on public.team_members
  for each row execute function public.bitacora_miembros();

create or replace function public.bitacora_invitaciones() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.anotar(new.team_id, 'invitacion', format('Invitó a %s (%s)', new.email, public.papeles_texto(new.role, new.permisos)));
  return null;
end;
$$;
drop trigger if exists team_invites_bitacora on public.team_invites;
create trigger team_invites_bitacora after insert on public.team_invites
  for each row execute function public.bitacora_invitaciones();

create or replace function public.bitacora_equipo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.name is distinct from old.name then perform public.anotar(new.id, 'apariencia', format('Le cambió el nombre al equipo: “%s”', new.name)); end if;
  if new.theme is distinct from old.theme then perform public.anotar(new.id, 'apariencia', 'Cambió los colores de la app'); end if;
  return null;
end;
$$;
drop trigger if exists teams_bitacora on public.teams;
create trigger teams_bitacora after update of name, theme on public.teams
  for each row execute function public.bitacora_equipo();

-- ---------- Cantos: un renglón por operación (importar 600 cantos es un solo renglón) ----------
create or replace function public.bitacora_cantos_anotar(verbo text, filas jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in
    select (f ->> 'team_id')::uuid as team_id, count(*) as n,
      min(case f ->> 'kind' when 'hymn' then 'el himno ' else 'el coro ' end || coalesce((f ->> 'number') || ' ', '') || '“' || (f ->> 'title') || '”') as uno
    from jsonb_array_elements(filas) f group by 1
  loop
    perform public.anotar(r.team_id, 'cantos', case when r.n = 1 then verbo || ' ' || r.uno else format('%s %s cantos', verbo, r.n) end);
  end loop;
end;
$$;
revoke all on function public.bitacora_cantos_anotar(text, jsonb) from public, anon, authenticated;
create or replace function public.bitacora_cantos_agregados() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform public.bitacora_cantos_anotar('Agregó', (select coalesce(jsonb_agg(to_jsonb(n)), '[]') from nuevos n)); return null; end;
$$;
create or replace function public.bitacora_cantos_corregidos() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform public.bitacora_cantos_anotar('Corrigió', (select coalesce(jsonb_agg(to_jsonb(n)), '[]') from nuevos n)); return null; end;
$$;
create or replace function public.bitacora_cantos_borrados() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform public.bitacora_cantos_anotar('Borró', (select coalesce(jsonb_agg(to_jsonb(v)), '[]') from viejos v)); return null; end;
$$;
drop trigger if exists songs_bitacora_ins on public.songs;
create trigger songs_bitacora_ins after insert on public.songs referencing new table as nuevos
  for each statement execute function public.bitacora_cantos_agregados();
drop trigger if exists songs_bitacora_upd on public.songs;
create trigger songs_bitacora_upd after update on public.songs referencing new table as nuevos
  for each statement execute function public.bitacora_cantos_corregidos();
drop trigger if exists songs_bitacora_del on public.songs;
create trigger songs_bitacora_del after delete on public.songs referencing old table as viejos
  for each statement execute function public.bitacora_cantos_borrados();

-- Funciones de los candados: nadie las llama a mano.
revoke all on function public.bitacora_salas(), public.bitacora_miembros(), public.bitacora_invitaciones(), public.bitacora_equipo(),
  public.bitacora_cantos_agregados(), public.bitacora_cantos_corregidos(), public.bitacora_cantos_borrados() from public, anon, authenticated;

-- ---------- Limpieza: la bitácora se guarda un año (corre con la limpieza semanal de registros) ----------
create or replace function public.limpiar_registros() returns void language sql security definer set search_path = '' as
$$ delete from public.registros where fecha < current_date - 120; delete from public.bitacora where creado < now() - interval '365 days' $$;
revoke all on function public.limpiar_registros() from public, anon, authenticated;

-- =====================================================================
-- Sistema: historial del diseño (regresar a una versión anterior) y respaldo a la mano.
-- Se puede correr las veces que quieras.
-- =====================================================================

-- ---------- Historial del diseño: cada vez que se guarda, queda una copia (las últimas 40 por sala) ----------
create table if not exists public.disenos_historial (
  id       bigint generated always as identity primary key,
  room_id  uuid not null references public.rooms (id) on delete cascade,
  team_id  uuid not null references public.teams (id) on delete cascade,
  creado   timestamptz not null default now(),
  user_id  uuid default auth.uid(),
  quien    text,
  design   jsonb not null
);
create index if not exists disenos_historial_room on public.disenos_historial (room_id, creado desc);
alter table public.disenos_historial enable row level security;
drop policy if exists "Historial del diseño: ver (equipo)" on public.disenos_historial;
create policy "Historial del diseño: ver (equipo)" on public.disenos_historial for select to authenticated using (public.is_member(team_id));
grant select on public.disenos_historial to authenticated;

-- Nombre de quien está haciendo el cambio (del perfil, del equipo o su correo).
create or replace function public.nombre_en_equipo(t uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare yo uuid := auth.uid(); nombre text;
begin
  if yo is null then return 'Sistema'; end if;
  if to_regclass('public.perfiles') is not null then
    execute 'select nullif(nombre, '''') from public.perfiles where id = $1' into nombre using yo;
  end if;
  return coalesce(nombre,
    (select coalesce(nullif(m.name, ''), m.email) from public.team_members m where m.team_id = t and m.user_id = yo),
    (select coalesce(nullif(u.raw_user_meta_data ->> 'name', ''), u.email) from auth.users u where u.id = yo), 'Alguien');
end;
$$;
revoke all on function public.nombre_en_equipo(uuid) from public, anon, authenticated;

create or replace function public.historial_diseno() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.design is distinct from old.design and new.team_id is not null then
    -- La primera vez, también la versión de antes (para poder regresar a como estaba).
    if not exists (select 1 from public.disenos_historial h where h.room_id = new.id) and old.design is not null and old.design <> '{}'::jsonb then
      insert into public.disenos_historial (room_id, team_id, creado, user_id, quien, design)
      values (new.id, new.team_id, now() - interval '1 second', null, 'Antes del historial', old.design);
    end if;
    insert into public.disenos_historial (room_id, team_id, quien, design) values (new.id, new.team_id, public.nombre_en_equipo(new.team_id), new.design);
    delete from public.disenos_historial x where x.room_id = new.id and x.id in (
      select id from public.disenos_historial where room_id = new.id order by creado desc offset 40);
  end if;
  return null;
end;
$$;
drop trigger if exists rooms_historial_diseno on public.rooms;
create trigger rooms_historial_diseno after update of design on public.rooms
  for each row execute function public.historial_diseno();

-- ---------- Respaldo: hacer uno ahora (administradores) ----------
-- Si pg_cron no está, la app lo pide sola cuando un administrador abre Equipo y el último tiene más de 7 días.
create or replace function public.respaldar_mi_equipo(t uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare nuevo bigint;
begin
  if not public.is_admin(t) then raise exception 'Solo un administrador puede hacer respaldos.' using errcode = '42501'; end if;
  insert into public.respaldos (team_id, cantos, datos)
  select x.id,
    (select count(*) from public.songs s where s.team_id = x.id),
    jsonb_build_object('app', 'Cabina en Vivo', 'version', 1, 'fecha', now(), 'equipo', x.name, 'automatico', true,
      'cantos', coalesce((select jsonb_agg(jsonb_build_object('kind', s.kind, 'number', s.number, 'title', s.title, 'sections', s.sections)
                          order by s.kind, s.number nulls last, s.title) from public.songs s where s.team_id = x.id), '[]'::jsonb),
      'salas', coalesce((select jsonb_agg(jsonb_build_object('name', r.name, 'design', r.design) order by r.created_at)
                         from public.rooms r where r.team_id = x.id), '[]'::jsonb))
  from public.teams x where x.id = t
  returning id into nuevo;
  delete from public.respaldos r where r.team_id = t and r.id in (
    select id from public.respaldos where team_id = t order by creado desc offset 8);
  return nuevo;
end;
$$;
revoke all on function public.respaldar_mi_equipo(uuid) from public, anon;
grant execute on function public.respaldar_mi_equipo(uuid) to authenticated;

-- =====================================================================
-- Papel "Transmitir": quién puede ver y usar la página de Transmisión de YouTube
-- (además de los administradores). No se le da a nadie por default.
-- Se puede correr las veces que quieras.
-- =====================================================================
alter table public.team_members drop constraint if exists team_members_permisos_validos;
alter table public.team_members add constraint team_members_permisos_validos check (permisos <@ array['cabina', 'diseno', 'cantos', 'transmision']::text[]);
alter table public.team_invites drop constraint if exists team_invites_permisos_validos;
alter table public.team_invites add constraint team_invites_permisos_validos check (permisos <@ array['cabina', 'diseno', 'cantos', 'transmision']::text[]);

-- Cómo se llaman los papeles en la bitácora
create or replace function public.papeles_texto(r text, p text[]) returns text
language sql immutable set search_path = '' as $$
  select case when r = 'admin' then 'Administrador'
    when coalesce(cardinality(p), 0) = 0 then 'Solo ver'
    else array_to_string(array(select case x when 'cabina' then 'Cabina' when 'diseno' then 'Diseño' when 'cantos' then 'Cantos' when 'transmision' then 'Transmitir' else x end
                               from unnest(p) x), ', ') end;
$$;

-- =====================================================================
-- Seguridad (revisión de diciembre 2026). Se puede correr las veces que quieras.
-- ORDEN: primero se publica la versión 1.13.0 de la app (que ya manda el encabezado x-sala),
-- se le da "Actualizar caché" a las fuentes de OBS, y DESPUÉS se corre esto.
-- =====================================================================

-- ---------- Salas: ya nadie puede listar las salas de todas las congregaciones ----------
-- Antes: cualquiera con la llave pública (la de config.js) podía pedir TODAS las salas.
-- Ahora:
--   * los miembros del equipo ven sus salas, como siempre;
--   * OBS y las TVs (sin sesión) solo leen la sala cuyo id traen en el encabezado x-sala (live.js → loadRoom);
--   * Realtime (los cambios en vivo) sigue igual: no pasa por la API REST, así que no trae request.path,
--     y además solo manda los cambios de la sala a la que se suscribió cada pantalla.
drop policy if exists "Las pantallas leen la sala" on public.rooms;
drop policy if exists "Salas: ver (equipo o la pantalla con el id)" on public.rooms;
create policy "Salas: ver (equipo o la pantalla con el id)" on public.rooms for select to anon, authenticated
  using (
    ((select auth.uid()) is not null and public.is_member(team_id))
    or coalesce(current_setting('request.path', true), '') = ''
    or id::text = coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-sala', '')
  );

-- ---------- Errores: se borran las contraseñas de OBS que se colaron en los reportes ----------
-- (la app ya no las manda: errores.js quita los valores de los parámetros del enlace)
update public.errores set
  pagina  = regexp_replace(pagina,  '([?&#](clave|password|pass|token|access_token|code|key)=)[^&#[:space:]]*', '\1…', 'gi'),
  mensaje = regexp_replace(mensaje, '([?&#](clave|password|pass|token|access_token|code|key)=)[^&#[:space:]]*', '\1…', 'gi'),
  detalle = regexp_replace(detalle, '([?&#](clave|password|pass|token|access_token|code|key)=)[^&#[:space:]]*', '\1…', 'gi')
where pagina ~* '(clave|password|pass|token|code|key)=' or mensaje ~* '(clave|password|pass|token|code|key)=' or detalle ~* '(clave|password|pass|token|code|key)=';

-- ---------- Turnos (quién tiene abierta la cabina o el diseño): canal privado del equipo ----------
-- Antes cualquiera podía entrar al canal, ver nombres y "apartar" el turno. El nombre del canal termina
-- con el id de la sala: turno-cabina-<sala>, turno-cabina-practica-<sala>, turno-diseno-<sala>.
do $$ begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists "Turnos: ver (equipo)" on realtime.messages';
    execute $p$create policy "Turnos: ver (equipo)" on realtime.messages for select to authenticated
      using (realtime.topic() like 'turno-%' and exists (
        select 1 from public.rooms r where r.id::text = right(realtime.topic(), 36) and public.is_member(r.team_id)))$p$;
    execute 'drop policy if exists "Turnos: avisar (equipo)" on realtime.messages';
    execute $p$create policy "Turnos: avisar (equipo)" on realtime.messages for insert to authenticated
      with check (realtime.topic() like 'turno-%' and exists (
        select 1 from public.rooms r where r.id::text = right(realtime.topic(), 36) and public.is_member(r.team_id)))$p$;
  end if;
end $$;

-- ---------- Respaldo hecho a mano: ya no se marca como automático ----------
create or replace function public.respaldar_mi_equipo(t uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare nuevo bigint;
begin
  if not public.is_admin(t) then raise exception 'Solo un administrador puede hacer respaldos.' using errcode = '42501'; end if;
  insert into public.respaldos (team_id, cantos, datos)
  select x.id,
    (select count(*) from public.songs s where s.team_id = x.id),
    jsonb_build_object('app', 'Cabina en Vivo', 'version', 1, 'fecha', now(), 'equipo', x.name, 'automatico', false,
      'cantos', coalesce((select jsonb_agg(jsonb_build_object('kind', s.kind, 'number', s.number, 'title', s.title, 'sections', s.sections)
                          order by s.kind, s.number nulls last, s.title) from public.songs s where s.team_id = x.id), '[]'::jsonb),
      'salas', coalesce((select jsonb_agg(jsonb_build_object('name', r.name, 'design', r.design) order by r.created_at)
                         from public.rooms r where r.team_id = x.id), '[]'::jsonb))
  from public.teams x where x.id = t
  returning id into nuevo;
  delete from public.respaldos r where r.team_id = t and r.id in (
    select id from public.respaldos where team_id = t order by creado desc offset 8);
  return nuevo;
end;
$$;
revoke all on function public.respaldar_mi_equipo(uuid) from public, anon;
grant execute on function public.respaldar_mi_equipo(uuid) to authenticated;

-- ---------- Si algo sale mal con las TVs u OBS, esto regresa la regla anterior de las salas ----------
-- drop policy if exists "Salas: ver (equipo o la pantalla con el id)" on public.rooms;
-- create policy "Las pantallas leen la sala" on public.rooms for select to anon, authenticated using (true);
