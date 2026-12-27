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
