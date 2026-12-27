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
