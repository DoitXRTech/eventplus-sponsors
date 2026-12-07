-- El admin de plataforma puede ocultar el logo de una organizacion (login, panel y portal),
-- igual que ya puede ocultar el logo de EventPlus (0016). Ocultarlo no lo borra: logo_path
-- queda guardado para volver a mostrarlo. Lo cambia solo admin-console (update_org) con
-- service_role; el equipo no tiene UPDATE sobre organizations desde 0016.
--
-- Con default true, las organizaciones que ya existen y los inserts que no traen la columna
-- (create_org, scripts) siguen mostrando su logo.

alter table public.organizations add column if not exists show_org_logo boolean not null default true;

-- La vista publica la necesita antes del login (el login muestra o no el logo). Columna nueva
-- al final: CREATE OR REPLACE VIEW solo deja agregar columnas al final.
create or replace view public.organizations_public as
  select slug, name, logo_path, color_primary, color_accent, favicon_path,
         font_family, font_size, show_eventplus_login, show_eventplus_portal, show_org_logo
  from public.organizations;
grant select on public.organizations_public to anon, authenticated;
