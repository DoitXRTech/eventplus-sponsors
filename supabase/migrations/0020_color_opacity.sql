-- Opacidad de los colores de la organizacion. EventPlus usa sus colores "lavados": el color
-- al 20 % como fondo, con el texto encima en el mismo tono (DESIGN.md de admin-eventplus).
-- Hasta ahora los colores de cada organizacion se pintaban llenos (tarjeta destacada, avisos,
-- mensajes del chat, globitos con numeros, inicial). Ahora cada organizacion elige con que
-- opacidad se usan sus dos colores como fondo: 20 por defecto (la de EventPlus) y 100 es
-- lleno, como antes.
--
-- La cambia el admin de plataforma (admin-console, update_org) y el equipo la puede pedir en
-- una solicitud de marca, igual que los colores. Con default 20, las organizaciones que ya
-- existen y los inserts que no traen la columna (create_org, scripts) quedan como EventPlus.

alter table public.organizations add column if not exists color_opacity smallint not null default 20;
alter table public.organizations drop constraint if exists organizations_color_opacity_check;
alter table public.organizations add constraint organizations_color_opacity_check
  check (color_opacity between 10 and 100);

-- La vista publica la necesita antes del login (la inicial del login usa el acento). Columna
-- nueva al final: CREATE OR REPLACE VIEW solo deja agregar columnas al final.
create or replace view public.organizations_public as
  select slug, name, logo_path, color_primary, color_accent, favicon_path,
         font_family, font_size, show_eventplus_login, show_eventplus_portal, show_org_logo,
         color_opacity
  from public.organizations;
grant select on public.organizations_public to anon, authenticated;

-- Solicitudes de marca: aceptan color_opacity (entero entre 10 y 100). El resto queda igual
-- que en 0018.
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
      if s is null
         or s !~ ('^' || v_org::text || '/sugerencias/[A-Za-z0-9._-]+$')
         or split_part(s, '/', 3) in ('.', '..') then
        raise exception 'SUGERENCIA_INVALIDA';
      end if;
    elsif k = 'font_family' then
      if s is null or not public.brand_font_ok(s) then raise exception 'SUGERENCIA_INVALIDA'; end if;
    elsif k = 'font_size' then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^\d+$' or (v #>> '{}')::int not between 14 and 18 then
        raise exception 'SUGERENCIA_INVALIDA';
      end if;
    elsif k = 'color_opacity' then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^\d+$' or (v #>> '{}')::int not between 10 and 100 then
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

-- Al aprobar se aplica tambien la opacidad. El resto queda igual que en 0016.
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
      font_size     = case when c ? 'font_size' then (c ->> 'font_size')::smallint else o.font_size end,
      color_opacity = case when c ? 'color_opacity' then (c ->> 'color_opacity')::smallint else o.color_opacity end
    where o.id = r.organization_id;
  end if;
  update public.brand_requests
     set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(p_note), '')
   where id = p_request
  returning * into r;
  return r;
end $$;

revoke execute on function public.request_brand_change(jsonb, text) from public;
revoke execute on function public.review_brand_change(uuid, text, text) from public;
grant execute on function public.request_brand_change(jsonb, text) to authenticated, service_role;
grant execute on function public.review_brand_change(uuid, text, text) to authenticated, service_role;
