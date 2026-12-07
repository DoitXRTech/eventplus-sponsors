-- El admin de plataforma puede ocultar la palabra "Patrocinios" que va al lado del logo de
-- una organizacion (login, panel y portal), igual que ya puede ocultar el logo (0019) y el
-- nombre (0021): para las organizaciones que quieren ver solo su logo o solo su nombre. No
-- cambia los textos de la app ni el titulo de la pestaña. Lo cambia solo admin-console
-- (update_org) con service_role; el equipo no tiene UPDATE sobre organizations desde 0016.
--
-- Con default true, las organizaciones que ya existen y los inserts que no traen la columna
-- (create_org, scripts) siguen mostrando "Patrocinios".

alter table public.organizations add column if not exists show_app_name boolean not null default true;

-- La vista publica la necesita antes del login. Columna nueva al final: CREATE OR REPLACE
-- VIEW solo deja agregar columnas al final.
create or replace view public.organizations_public as
  select slug, name, logo_path, color_primary, color_accent, favicon_path,
         font_family, font_size, show_eventplus_login, show_eventplus_portal, show_org_logo,
         color_opacity, show_org_name, show_app_name
  from public.organizations;
grant select on public.organizations_public to anon, authenticated;
