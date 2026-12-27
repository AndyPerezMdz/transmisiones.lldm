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
