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
