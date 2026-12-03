-- El equipo no puede borrar archivos de marca que estan en uso. En 0016 el equipo podia
-- borrar cualquier archivo de <org_id>/sugerencias/ en org-logos (para limpiar lo que subio y
-- no mando). Pero al aprobar una sugerencia, review_brand_change deja organizations.logo_path
-- (o favicon_path) apuntando a ese mismo archivo: con la policy de 0016 cualquier miembro del
-- equipo podia borrar el logo ya aplicado y dejar la marca rota, aunque la marca sea solo del
-- admin de plataforma. Tambien podia borrar el archivo de una sugerencia pendiente y que el
-- admin aprobara un logo que ya no existe.
--
-- Ahora el borrado excluye los archivos que usa la organizacion (logo y favicon actuales) y
-- los de su sugerencia pendiente. Lo que el equipo sube y no manda (SuggestForm lo borra al
-- cancelar) se sigue pudiendo borrar.

drop policy if exists org_logos_suggest_delete on storage.objects;
create policy org_logos_suggest_delete on storage.objects for delete to authenticated
  using (bucket_id = 'org-logos' and public.is_team()
    and (storage.foldername(objects.name))[1] = (select public.my_org_id())::text
    and (storage.foldername(objects.name))[2] = 'sugerencias'
    and not exists (
      select 1 from public.organizations o
      where o.id = (select public.my_org_id())
        and (o.logo_path = objects.name or o.favicon_path = objects.name))
    and not exists (
      select 1 from public.brand_requests br
      where br.organization_id = (select public.my_org_id())
        and br.status = 'pendiente'
        and (br.changes ->> 'logo_path' = objects.name or br.changes ->> 'favicon_path' = objects.name)));
