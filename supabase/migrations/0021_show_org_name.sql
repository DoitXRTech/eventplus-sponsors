-- El admin de plataforma puede ocultar el nombre de una organizacion junto a su logo (login,
-- panel y portal), igual que ya puede ocultar el logo (0019): para las organizaciones cuyo
-- logo ya trae el nombre escrito. Ocultarlo no cambia el nombre: sigue en los textos (por
-- ejemplo "la clave que te dio ..."), en el titulo de la pestaña y en el link. Lo cambia solo
-- admin-console (update_org) con service_role; el equipo no tiene UPDATE sobre organizations
-- desde 0016.
--
-- Con default true, las organizaciones que ya existen y los inserts que no traen la columna
-- (create_org, scripts) siguen mostrando su nombre.

alter table public.organizations add column if not exists show_org_name boolean not null default true;

-- La vista publica la necesita antes del login (el login muestra o no el nombre). Columna
-- nueva al final: CREATE OR REPLACE VIEW solo deja agregar columnas al final.
create or replace view public.organizations_public as
  select slug, name, logo_path, color_primary, color_accent, favicon_path,
         font_family, font_size, show_eventplus_login, show_eventplus_portal, show_org_logo,
         color_opacity, show_org_name
  from public.organizations;
grant select on public.organizations_public to anon, authenticated;
