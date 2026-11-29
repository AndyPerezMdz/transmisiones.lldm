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
