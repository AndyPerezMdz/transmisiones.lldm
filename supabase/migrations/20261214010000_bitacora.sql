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
