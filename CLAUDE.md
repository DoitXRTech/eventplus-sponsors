# Guía para la IA: qué revisar antes de cerrar un ticket

Basada en lo que hubo que corregir y agregar sobre la primera base de EventPlus Patrocinios (ver "Qué se agregó sobre la base de Briam"). La primera versión estaba pensada para un solo cliente. Al volverla multi-organización, los errores no aparecieron en lo que pedía cada ticket, sino en lo que el ticket no mencionaba: a qué organización pertenece cada dato, reglas de acceso que se combinan entre sí, lo que los triggers mueven solos, quién llama a una Edge Function y la marca de cada organización. Esta guía va en el CLAUDE.md del repo o al inicio de cada sesión.

## Cómo usarla

Antes de escribir código, recorra las secciones 1 a 4 con el ticket en mano. Antes de darlo por terminado, responda por escrito la lista de la sección 10. Si no puede responder una pregunta, dígalo en lugar de suponer.

## Mapa del repo

- `src/`: app React (Vite). `src/lib/store.jsx` carga los datos y tiene `invokeEdge`, `humanError` y `humanEdgeError`. `src/lib/tenant.jsx` maneja la marca por organización, `src/lib/color.js` el contraste, `src/lib/catalog.js` los paquetes, etapas y cupos, y `src/ui.jsx` los componentes.
- `supabase/migrations/NNNN_*.sql`: esquema, reglas de acceso (RLS), RPC y triggers. `supabase/setup.sql` y `supabase/seed.sql` se generan con `npm run seed:build`.
- `supabase/functions/admin-console` y `supabase/functions/org-console`: Edge Functions.
- `scripts/*-check.mjs`: pruebas contra la base. `scripts/rls-check.mjs`: permisos por rol. `scripts/cleanup-test-data.mjs`: limpia lo que dejan las pruebas.
- `local/`: stack local sin Docker (ver `local/README.md`).

## 1. Todo dato pertenece a una organización

- Cada evento, patrocinador, perfil y archivo tiene `organization_id`. Toda consulta, regla y pantalla nueva respeta esa frontera: el equipo de una organización nunca ve ni toca datos de otra.
- La organización se deriva en la base (triggers `sponsor_org_sync` y `profile_org_sync`, función `my_org_id()`). Nunca confíe en un `organization_id`, `kind` o `sponsor_id` que mande el cliente.
- El slug de la URL (`/acme-eventos/...`) solo decide la marca que se pinta antes del login. Nunca decide permisos. Después del login, la marca sale de la organización del usuario.
- Cada organización tiene un solo evento (`data.event = events[0]`). Si un ticket necesita más de un evento por organización, señálelo: es un cambio de modelo, no de pantalla.
- No escriba "StartCo" ni ningún nombre de cliente en pantallas, textos o datos nuevos. Use el nombre de la organización (`useTenant().name`). Los valores `'startco'` (`comments.team`) y `'StartCo'` (`sponsors.contract_type`) son valores guardados de la primera versión y significan "equipo organizador": no los renombre ni los muestre tal cual (use `contractTypeLabel()`).

## 2. Reglas de acceso (RLS) y Storage

- Las policies permisivas se combinan con OR: una sola policy sin chequeo de organización alcanza para abrir la tabla entera. Así pasó con `sponsors_team_write`. Cuando toque una tabla, revise todas sus policies, no solo la que menciona el ticket.
- Separe lectura y escritura: una policy `_read` para select y policies de insert, update y delete para el equipo. No combine un `for all` con una `_read`: cada lectura evalúa las dos.
- Dentro de un `exists (...)` o de cualquier subconsulta en una policy, califique todas las columnas (`objects.name`, `sp.id`). Una columna sin calificar se resuelve primero contra la tabla de la subconsulta. Así `storage.objects.name` pasó a leerse como `sponsors.name`, y el equipo se quedó sin acceso a todos los archivos de sus patrocinadores.
- En las policies use `(select auth.uid())`, no `auth.uid()` directo, que se recalcula fila por fila.
- Toda función nueva lleva `set search_path = public`, más `revoke execute ... from public` y `grant execute ... to authenticated, service_role`. Por defecto Postgres deja ejecutarla a cualquiera, incluso sin sesión.
- Toda foreign key nueva lleva su índice.
- Si una policy no se comporta como espera y no encuentra la causa, no la afloje. Haga una RPC `security definer` con su propio chequeo de permisos en PL/pgSQL, como `create_sponsor`, `review_asset` o `set_sponsor_logo`.
- Rutas de Storage: en `sponsor-files` (privado) la primera carpeta es el id del patrocinador. En `org-logos` (público) la primera carpeta es el id de la organización. No cambie ese formato sin revisar las policies de Storage.

## 3. Cada escritura mueve algo más

La base hace cosas solas que la pantalla no muestra. Antes de escribir, revise qué triggers y funciones se disparan:

- Cambiar la etapa de un patrocinador actualiza `stage_changed_at` y deja una entrada en `activity`. Pasar el contrato a "Firmado" completa `contract_signed_at`.
- Aprobar o rechazar una pieza o una propuesta pasa por `review_asset` o `review_proposal`, que además escriben un comentario y actividad. No actualice esas tablas directo.
- Inscritos y apadrinamientos tienen cupo por nivel (`enforce_attendee_capacity`, `enforce_startup_capacity`). Los cupos están en dos lugares: `src/lib/catalog.js` y las funciones `tier_ticket_capacity` / `tier_startup_capacity`. Si cambia uno, cambie el otro.
- Al borrar un registro que tiene archivo, borre la fila y también el archivo (`removeFile`). No deje archivos sin fila ni filas sin archivo.
- En una Edge Function no hay transacción entre pasos: valide todo antes de la primera escritura. `create_org` creaba la organización y su evento y recién después rechazaba el email repetido, y dejaba una organización sin nadie que pudiera entrar. Haga que cada acción se pueda repetir sin duplicar (upsert por slug, buscar antes de crear).

## 4. Roles y casos que el ticket no nombra

- **Admin de plataforma** (tabla `platform_admins`, `is_platform_admin()`): no pertenece a ninguna organización. Ser admin y tener perfil son excluyentes, salvo el perfil temporal de "entrar como".
- **Admin dentro de una organización:** tiene un perfil de equipo temporal y solo puede estar en una a la vez. Qué ve cada pestaña lo decide su URL, nunca un estado de la cuenta compartido entre pestañas. Una pestaña vieja de otra organización muestra un aviso en vez de mezclar datos.
- **Equipo** (`profiles.kind = 'team'`): ve y edita todo lo de su organización.
- **Contacto de patrocinador** (`kind = 'sponsor'`): ve solo su patrocinador, en el portal. No ve notas internas (`comments.internal`) ni prospectos.
- **Un email es una sola identidad:** no puede ser admin de plataforma y a la vez miembro de una organización, ni estar en dos organizaciones. Las Edge Functions lo rechazan con `findExistingIdentity`, y cualquier alta nueva tiene que pasar por ese mismo chequeo.
- Pruebe cada flujo al menos con: equipo de una organización, equipo de otra organización, contacto del patrocinador, admin de plataforma dentro y fuera de una organización, y usuario sin sesión.

## 5. Usuarios y Edge Functions

- Crear o modificar usuarios necesita la service role key: solo en Edge Functions o scripts, nunca en el navegador ni en variables `VITE_*`.
- `admin-console` es para el admin de plataforma y `org-console` para el equipo de una organización. Cada acción valida primero el JWT de quien llama y su rol, y nunca usa ids del body para decidir permisos.
- Desde el cliente, llame a las Edge Functions con `invokeEdge()` y muestre el error con `humanEdgeError()`. `supabase.functions.invoke` a secas esconde el error real. Cada código de error nuevo se agrega al mapa de `humanEdgeError`.
- Las claves generadas se muestran con `CredentialsModal` (se cierra a propósito y tiene botón de copiar), nunca en un toast o en texto en línea.
- `auth.admin.listUsers` devuelve páginas. No asuma que la primera alcanza: recorra todas, como `scripts/create-users.mjs`.

## 6. Marca y diseño

- Los colores de la organización se usan como fondo con `.ink-bg` / `.accent-bg`. El texto encima sale de las variables `--tenant-on-ink` y `--tenant-on-accent` y de las clases `.on-ink-muted` y `.on-ink-overlay`. Nunca ponga `text-white` ni un color fijo sobre un color de marca: con un color claro el texto deja de leerse. Para calcular contraste use `src/lib/color.js`.
- Sin organización (sin slug, o con un slug que no existe) la app es neutra (`DEFAULT_COLORS` en `tenant.jsx`).
- Fuentes autoalojadas: Fraunces para títulos (`.font-display`) y Geist para el resto. No agregue otra familia. Las cifras van con `tabular-nums`.
- Textos de 12 px o más, sin micro etiquetas en mayúsculas, sin glows ni íconos en cajitas. Inputs de 16 px en mobile y objetivos táctiles amplios.
- Foco de teclado visible en todo control, contraste AA, `prefers-reduced-motion` respetado, y `h-dvh` / `min-h-dvh` en vez de `h-screen`.
- Si tocó pantallas, corra `scripts/qa/visual-qa-audit.cjs` y `scripts/qa/visual-qa-focus-snap.cjs`.

## 7. Textos y errores

- La app le habla al usuario, de tú, con un solo término por concepto. Nada de referencias a README, scripts, "demo" o a cómo se construyó.
- Los errores se muestran en lenguaje claro y dicen qué hacer (`humanError`, `humanEdgeError`). Si una operación en lote falla en parte, diga cuántas fallaron y por qué, como en la carga de inscritos.
- Los estados que se validan son opciones fijas, no texto libre: `/vigente/i` aceptaba "No vigente".

## 8. Migraciones, seed y datos de prueba

- Cada cambio en la base es una migración nueva y numerada en `supabase/migrations/`. No edite una migración ya aplicada. Después, corra `npm run seed:build` para regenerar `supabase/seed.sql` y `supabase/setup.sql`.
- Una columna `NOT NULL` nueva rompe todos los inserts que no la incluyen. Busque todos los lugares que escriben esa tabla (`build-seed.mjs`, `seed-data.mjs`, `create-*.mjs`, Edge Functions, RPC) y actualícelos. Así se rompió el reseed con `events.organization_id`.
- Organizaciones de prueba: StartCo y Org B QA (`rls-check.mjs`), QA Norte y QA Sur (`create-qa-dataset.mjs`). No las borre ni las modifique a mano.

## 9. Pruebas

- Cada función nueva lleva su `scripts/<nombre>-check.mjs` contra la base, que etiqueta lo que crea como `<nombre>-<timestamp>`. Al terminar, corra `node scripts/cleanup-test-data.mjs`.
- Todo cambio de permisos se prueba con `node scripts/rls-check.mjs`, incluido el bloque de aislamiento entre organizaciones.
- Pruebe en el navegador con dos organizaciones, no solo leyendo el código.
- Antes de cerrar: `npm run lint` y `npm run build` sin errores, y los advisors de Supabase (seguridad y performance) sin avisos nuevos.

## 10. Lista para cerrar el ticket

Responda cada punto en el resumen final. "No aplica" es una respuesta válida si dice por qué.

1. ¿Qué tablas, policies y rutas de Storage toca este cambio, y revisé todas las policies de esas tablas?
2. ¿Probé que el equipo de otra organización no ve ni toca esto, y que el contacto del patrocinador solo ve lo suyo?
3. ¿Qué triggers, RPC y entradas de actividad dispara esta escritura? ¿Los cupos de `catalog.js` y de SQL siguen iguales?
4. Si hay varios pasos (Edge Function, alta de usuario), ¿valido todo antes de escribir y se puede repetir sin duplicar?
5. ¿Las funciones nuevas tienen `search_path`, `revoke` de public y `grant` a authenticated? ¿Las foreign keys nuevas tienen índice? ¿El advisor queda limpio?
6. ¿Agregué una migración nueva y regeneré `setup.sql` con `npm run seed:build`? Si agregué una columna obligatoria, ¿actualicé todo lo que inserta en esa tabla?
7. ¿Los errores llegan al usuario en lenguaje claro (`invokeEdge`, `humanEdgeError`, `humanError`)?
8. ¿Escribí algún nombre de cliente o color fijo? ¿Se lee bien con una marca de colores claros?
9. ¿Agregué o actualicé el `*-check.mjs`, y corrí `rls-check`, `lint` y `build`?
10. ¿Qué supuestos hice y qué dejé sin verificar? Escríbalos, no los omita.

## Sobre los tickets chicos

Un ticket chico casi nunca es chico en el dato que toca. Antes de empezar, busque en `src/`, `supabase/` y `scripts/` todos los lugares que leen o escriben la misma tabla o columna, y revise que su cambio no los deje inconsistentes. Si el ticket pide algo que contradice estas reglas (por ejemplo, un dato visible entre organizaciones), no lo implemente en silencio: señálelo.
