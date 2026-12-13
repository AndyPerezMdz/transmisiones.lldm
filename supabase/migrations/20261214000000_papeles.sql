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
