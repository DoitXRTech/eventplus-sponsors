-- Marca administrada por EventPlus. Hasta ahora el equipo de cada organizacion cambiaba su
-- logo, favicon y colores directo desde Configuracion (0010, 0011). Desde aca:
--
-- 1. Solo el admin de plataforma cambia la marca (logo, favicon, colores, fuente, tamaño de
--    letra y si se ve el logo de EventPlus). Lo hace por admin-console con service_role, asi
--    que alcanza con quitarle al equipo el UPDATE sobre organizations.
-- 2. El equipo ve su marca y SUGIERE cambios: cada sugerencia es una fila de brand_requests
--    que el admin aprueba (se aplica a organizations) o rechaza. Una sola pendiente por
--    organizacion, para que el admin nunca tenga que elegir entre dos pedidos que se pisan.
-- 3. Fuente y tamaño por organizacion: font_family es una clave de una lista fija (la misma
--    de src/lib/fonts.js, que es donde se cargan los archivos) y font_size el tamaño base del
--    texto en px. null = los valores por defecto de la app (Inter, 16 px).
-- 4. show_eventplus_login / show_eventplus_portal: si se muestra "by EventPlus" en el login
--    y el logo de EventPlus en el panel y el portal de esa organizacion.

-- 1. Columnas nuevas ------------------------------------------------------------------------

-- Lista fija de fuentes. Si se agrega una, va aca y en src/lib/fonts.js (con su paquete).
create or replace function public.brand_font_ok(f text) returns boolean
language sql immutable set search_path = public as $$
  select f in ('inter', 'roboto', 'open-sans', 'montserrat', 'poppins', 'lato', 'nunito',
               'dm-sans', 'plus-jakarta-sans', 'raleway', 'work-sans', 'lora', 'playfair-display');
$$;
revoke execute on function public.brand_font_ok(text) from public;
grant execute on function public.brand_font_ok(text) to anon, authenticated, service_role;

alter table public.organizations add column if not exists font_family text;
alter table public.organizations add column if not exists font_size smallint;
alter table public.organizations add column if not exists show_eventplus_login boolean not null default true;
alter table public.organizations add column if not exists show_eventplus_portal boolean not null default true;

alter table public.organizations drop constraint if exists organizations_font_family_check;
alter table public.organizations add constraint organizations_font_family_check
  check (font_family is null or public.brand_font_ok(font_family));
alter table public.organizations drop constraint if exists organizations_font_size_check;
alter table public.organizations add constraint organizations_font_size_check
  check (font_size is null or font_size between 14 and 18);

-- Columnas nuevas al final: CREATE OR REPLACE VIEW solo deja agregar columnas al final.
-- Se ven sin sesion (el login ya se pinta con la fuente y decide si muestra "by EventPlus").
create or replace view public.organizations_public as
  select slug, name, logo_path, color_primary, color_accent, favicon_path,
         font_family, font_size, show_eventplus_login, show_eventplus_portal
  from public.organizations;
grant select on public.organizations_public to anon, authenticated;

-- 2. El equipo ya no edita organizations --------------------------------------------------
drop policy if exists organizations_team_update on public.organizations;

-- Storage (org-logos, publico): el equipo ya no sube logo/favicon a su carpeta; solo sube
-- archivos para una sugerencia, en <org_id>/sugerencias/. Lo aplicado lo sube admin-console.
-- select va aparte porque Storage lee la fila al subir y al borrar (no es un permiso extra:
-- el bucket ya es publico).
drop policy if exists org_logos_write on storage.objects;
drop policy if exists org_logos_suggest_select on storage.objects;
create policy org_logos_suggest_select on storage.objects for select to authenticated
  using (bucket_id = 'org-logos' and public.is_team()
    and (storage.foldername(objects.name))[1] = public.my_org_id()::text
    and (storage.foldername(objects.name))[2] = 'sugerencias');
drop policy if exists org_logos_suggest_insert on storage.objects;
create policy org_logos_suggest_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'org-logos' and public.is_team()
    and (storage.foldername(objects.name))[1] = public.my_org_id()::text
    and (storage.foldername(objects.name))[2] = 'sugerencias');
drop policy if exists org_logos_suggest_delete on storage.objects;
create policy org_logos_suggest_delete on storage.objects for delete to authenticated
  using (bucket_id = 'org-logos' and public.is_team()
    and (storage.foldername(objects.name))[1] = public.my_org_id()::text
    and (storage.foldername(objects.name))[2] = 'sugerencias');

-- 3. Sugerencias de marca -----------------------------------------------------------------
-- requested_by / reviewed_by van contra auth.users y no contra profiles: el admin de
-- plataforma no tiene perfil (o tiene uno temporal que se borra al salir de la organizacion).
-- requested_by_name guarda el nombre tal como estaba, para mostrarlo en el panel del admin.
create table if not exists public.brand_requests (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id) on delete cascade,
  changes           jsonb not null,
  note              text,
  status            text not null default 'pendiente' check (status in ('pendiente', 'aprobada', 'rechazada', 'retirada')),
  requested_by      uuid references auth.users(id) on delete set null,
  requested_by_name text,
  reviewed_by       uuid references auth.users(id) on delete set null,
  review_note       text,
  reviewed_at       timestamptz,
  created_at        timestamptz not null default now()
);
create index if not exists brand_requests_org_idx on public.brand_requests(organization_id);
create index if not exists brand_requests_requested_by_idx on public.brand_requests(requested_by);
create index if not exists brand_requests_reviewed_by_idx on public.brand_requests(reviewed_by);
create unique index if not exists brand_requests_one_pending on public.brand_requests(organization_id) where status = 'pendiente';

alter table public.brand_requests enable row level security;
-- Solo lectura por PostgREST: crear, retirar y revisar pasan por las RPC de abajo, que
-- validan el contenido y derivan la organizacion (nunca se confia en la del cliente).
revoke all on public.brand_requests from anon, authenticated;
grant select on public.brand_requests to authenticated;
grant select, insert, update, delete on public.brand_requests to service_role;

drop policy if exists brand_requests_read on public.brand_requests;
create policy brand_requests_read on public.brand_requests for select to authenticated
  using ((public.is_team() and organization_id = (select public.my_org_id())) or (select public.is_platform_admin()));

-- El equipo pide un cambio. p_changes trae solo lo que cambia, con las mismas claves que
-- organizations: logo_path, favicon_path (archivos ya subidos a <org>/sugerencias/),
-- color_primary, color_accent, font_family, font_size.
create or replace function public.request_brand_change(p_changes jsonb, p_note text default null)
returns public.brand_requests
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.my_org_id();
  v_clean jsonb := '{}'::jsonb;
  k text; v jsonb; s text;
  r public.brand_requests;
begin
  if not public.is_team() or v_org is null then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' then raise exception 'SUGERENCIA_VACIA'; end if;
  for k, v in select * from jsonb_each(p_changes) loop
    s := case when jsonb_typeof(v) = 'string' then v #>> '{}' end;
    if k in ('color_primary', 'color_accent') then
      if s is null or s !~* '^#([0-9a-f]{3}|[0-9a-f]{6})$' then raise exception 'SUGERENCIA_INVALIDA'; end if;
    elsif k in ('logo_path', 'favicon_path') then
      if s is null or split_part(s, '/', 1) <> v_org::text or split_part(s, '/', 2) <> 'sugerencias' then
        raise exception 'SUGERENCIA_INVALIDA';
      end if;
    elsif k = 'font_family' then
      if s is null or not public.brand_font_ok(s) then raise exception 'SUGERENCIA_INVALIDA'; end if;
    elsif k = 'font_size' then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^\d+$' or (v #>> '{}')::int not between 14 and 18 then
        raise exception 'SUGERENCIA_INVALIDA';
      end if;
    else
      raise exception 'SUGERENCIA_INVALIDA';
    end if;
    v_clean := v_clean || jsonb_build_object(k, v);
  end loop;
  if v_clean = '{}'::jsonb then raise exception 'SUGERENCIA_VACIA'; end if;
  if exists (select 1 from public.brand_requests br where br.organization_id = v_org and br.status = 'pendiente') then
    raise exception 'YA_HAY_SUGERENCIA';
  end if;
  insert into public.brand_requests (organization_id, changes, note, requested_by, requested_by_name)
  values (v_org, v_clean, nullif(trim(p_note), ''), auth.uid(),
          (select p.full_name from public.profiles p where p.id = auth.uid()))
  returning * into r;
  return r;
end $$;

-- El equipo retira su sugerencia mientras siga pendiente.
create or replace function public.withdraw_brand_change(p_request uuid)
returns public.brand_requests
language plpgsql security definer set search_path = public as $$
declare r public.brand_requests;
begin
  if not public.is_team() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  select * into r from public.brand_requests br where br.id = p_request for update;
  if not found or r.organization_id <> public.my_org_id() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if r.status <> 'pendiente' then raise exception 'NO_ESTA_PENDIENTE'; end if;
  update public.brand_requests set status = 'retirada', reviewed_at = now() where id = p_request returning * into r;
  return r;
end $$;

-- El admin de plataforma aprueba (y se aplica todo junto) o rechaza, con una nota opcional.
create or replace function public.review_brand_change(p_request uuid, p_decision text, p_note text default null)
returns public.brand_requests
language plpgsql security definer set search_path = public as $$
declare r public.brand_requests; c jsonb;
begin
  if not public.is_platform_admin() then raise exception 'NO_AUTORIZADO' using errcode = '42501'; end if;
  if p_decision not in ('aprobada', 'rechazada') then raise exception 'DECISION_INVALIDA'; end if;
  select * into r from public.brand_requests br where br.id = p_request for update;
  if not found then raise exception 'NO_EXISTE'; end if;
  if r.status <> 'pendiente' then raise exception 'NO_ESTA_PENDIENTE'; end if;
  c := r.changes;
  if p_decision = 'aprobada' then
    update public.organizations o set
      logo_path     = case when c ? 'logo_path' then c ->> 'logo_path' else o.logo_path end,
      favicon_path  = case when c ? 'favicon_path' then c ->> 'favicon_path' else o.favicon_path end,
      color_primary = case when c ? 'color_primary' then c ->> 'color_primary' else o.color_primary end,
      color_accent  = case when c ? 'color_accent' then c ->> 'color_accent' else o.color_accent end,
      font_family   = case when c ? 'font_family' then c ->> 'font_family' else o.font_family end,
      font_size     = case when c ? 'font_size' then (c ->> 'font_size')::smallint else o.font_size end
    where o.id = r.organization_id;
  end if;
  update public.brand_requests
     set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(p_note), '')
   where id = p_request
  returning * into r;
  return r;
end $$;

revoke execute on function public.request_brand_change(jsonb, text) from public;
revoke execute on function public.withdraw_brand_change(uuid) from public;
revoke execute on function public.review_brand_change(uuid, text, text) from public;
grant execute on function public.request_brand_change(jsonb, text) to authenticated, service_role;
grant execute on function public.withdraw_brand_change(uuid) to authenticated, service_role;
grant execute on function public.review_brand_change(uuid, text, text) to authenticated, service_role;
