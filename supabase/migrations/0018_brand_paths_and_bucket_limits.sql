-- Dos ajustes de seguridad del flujo de marca, encontrados al probarlo:
--
-- 1. request_brand_change aceptaba rutas de archivo con segmentos "." o ".." (por ejemplo
--    "<org>/sugerencias/../../otra-org/logo.png"): solo miraba las dos primeras carpetas. El
--    navegador resuelve esos segmentos en la URL publica, asi que una solicitud armada a mano
--    podia terminar mostrando un archivo de otra carpeta del bucket (el admin igual tenia que
--    aprobarla). Ahora la ruta tiene que ser exactamente <org>/sugerencias/<archivo>, con un
--    nombre de archivo de letras, numeros, punto, guion y guion bajo (lo que arma SuggestForm
--    con safeName), y el nombre no puede ser "." ni "..".
--
-- 2. El bucket org-logos (publico) no tenia limite de tamaño ni de tipo: el equipo podia
--    subir cualquier archivo de cualquier tamaño a su carpeta de sugerencias. Las pantallas
--    ya limitaban a imagenes de 5 MB; ahora lo limita tambien Storage.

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

revoke execute on function public.request_brand_change(jsonb, text) from public;
grant execute on function public.request_brand_change(jsonb, text) to authenticated, service_role;

-- Solo imagenes de hasta 5 MB (logos y favicons, del admin y de las solicitudes del equipo).
-- Aplica a las subidas nuevas; lo que ya esta subido no cambia.
update storage.buckets
   set file_size_limit = 5242880,
       allowed_mime_types = array['image/*']
 where id = 'org-logos';
