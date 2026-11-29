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
