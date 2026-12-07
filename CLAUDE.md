# EventPlus Patrocinios: guía para Claude

Plataforma de patrocinios de eventos para varias organizaciones. El equipo de cada organización lleva cada patrocinio de kickoff a post-evento (etapas, piezas para aprobar, contrato, propuesta, compromisos, inscritos, apadrinamientos, datos legales y conversación). Cada patrocinador tiene un portal para aprobar, pedir cambios, subir documentos e inscribir gente.

Stack: Vite 5, React 18, Tailwind 3 y Supabase (Postgres con RLS, Auth por email y clave o con Google, Storage y Edge Functions en Deno). Interfaz en español, de tú, con montos en COP.

Contexto: la primera base (Briam, 1 de noviembre) resolvió todo el flujo de patrocinios para un solo cliente, StartCo, con usuarios de prueba creados por script. Del 9 al 18 de noviembre se volvió multi-organización, con altas desde la app, Edge Functions, administrador de plataforma y marca por organización. Muchas reglas de esta guía salen de errores reales de esa transición: aparecieron en lo que el ticket no mencionaba.

## Cómo usar esta guía

Antes de escribir código, recorra "Modelo y roles" y las reglas 1 a 4 con el ticket en mano. Antes de darlo por terminado, responda por escrito la "Lista para cerrar el ticket". Si no puede responder una pregunta, dígalo en lugar de suponer. Si un ticket pide algo que contradice estas reglas, no lo implemente en silencio: señálelo.

## Comandos

```sh
npm run dev          # Vite en http://localhost:5173
npm run lint         # ESLint; tiene que quedar sin errores
npm run build        # build de producción en dist/
npm run seed:build   # regenera supabase/seed.sql y supabase/setup.sql (migraciones + scripts/seed-data.mjs)
```

- Scripts contra la base: cada `scripts/*.mjs` dice en sus primeras líneas qué variables necesita y cómo se corre. En general, `SUPABASE_URL` más `SUPABASE_ANON_KEY` para los que entran como usuario (`rls-check.mjs` y los `*-check.mjs`), o `SUPABASE_SERVICE_ROLE_KEY` para los de administración. `DEMO_PASSWORD` es la clave de los usuarios de demo y QA.
- `node scripts/rls-check.mjs`: permisos de cada rol y aislamiento entre organizaciones.
- `APP_URL=https://<dominio>/ node scripts/login-google-check.mjs`: configuración del login con Google (proveedor activo, registro cerrado y URL de vuelta). No crea nada.
- `node scripts/cleanup-test-data.mjs --dry-run` y después sin `--dry-run`: borra lo que dejaron las pruebas.
- `node scripts/live-snapshot.mjs save` y `restore`: foto de los datos y del bucket antes de pruebas que escriben (`scripts/e2e-live.cjs`).
- Stack local sin Docker: ver `local/README.md`; `./local/reset.sh` y `node local/e2e.cjs`.
- Credenciales locales, fuera de git: `.env.local` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`), `.demo-credentials`, `.qa-credentials` y `.admin-credentials` (admin de plataforma para `admin-console-check` y `tenant-branding-check`; se carga con `set -a; . ./.admin-credentials; set +a`). No las muestre en el chat ni las copie a otros archivos.

## Mapa del repo

- `src/App.jsx`: login, ruteo y layout. El primer segmento del path es el slug de la organización (`/acme-eventos/`) y la vista va en el hash (`#/sponsor/<id>/<pestaña>`). Sin slug, a un administrador de plataforma se le abre su panel.
- `src/views/`: `Dashboard`, `Pipeline`, `SponsorsList`, `SponsorDetail` (ficha en pestañas), `Approvals`, `NewSponsor`, `Settings` (evento, equipo, marca para ver y sugerir cambios, y clave), `Portal` (patrocinador; el equipo lo ve como vista previa), `Admin` (panel del administrador de plataforma: organizaciones, su marca y las solicitudes de cambio de marca), `ChangePassword`, `panels.jsx` y `docs.jsx` (paneles de la ficha), `brand.jsx` (piezas de marca que comparten `Settings` y `Admin`).
- `src/lib/store.jsx`: carga todo lo que el usuario puede ver (RLS filtra) y expone `run()` para escrituras (avisa y recarga), `invokeEdge`, `humanError`, `humanEdgeError`, `uploadFile` y `removeFile`.
- `src/lib/tenant.jsx`: marca por organización (colores y su opacidad, logo, favicon, fuente, tamaño y logo de EventPlus). `src/lib/fonts.js`: fuentes que se pueden elegir. `src/lib/theme.js`: modo claro u oscuro. `src/lib/color.js`: contraste. `src/assets/eventplus/`: logos y favicon de EventPlus (copiados de `admin-eventplus/public/svgs`; el favicon es `GreenAndWhiteIcon.svg`, el mismo del admin). `src/lib/catalog.js`: paquetes, precios, cupos y etapas. `src/ui.jsx`: componentes.
- `supabase/migrations/NNNN_*.sql`: esquema, RLS, RPC, triggers y Storage. `supabase/functions/admin-console` y `supabase/functions/org-console`: Edge Functions.
- `scripts/`: altas, datos de QA, pruebas `*-check.mjs` y limpieza. `scripts/qa/`: auditorías visuales.

## Entornos y datos

- Hay un solo proyecto Supabase (`mxndudrespjvnywypwhn`, conectado por el MCP de `.mcp.json`). Es producción y también tiene los datos de demo y QA; no hay staging. Lo que se aplique por el MCP (migraciones, Edge Functions o SQL) impacta en vivo, así que pida confirmación antes.
- `supabase/seed.sql` y `supabase/setup.sql` borran y vuelven a cargar los patrocinadores de ejemplo de StartCo. No los corra contra producción sin permiso explícito. `scripts/go-live.sh` es solo para instalar desde cero.
- Organizaciones de prueba: StartCo (demo), Org B QA (`rls-check.mjs`), y QA Norte y QA Sur (`create-qa-dataset.mjs`). No las borre ni las modifique a mano.
- El frontend se publica en Vercel (`vercel.json` manda todas las rutas a `index.html`; las variables se cargan con `scripts/vercel-env.sh`). Las Edge Functions se despliegan aparte en Supabase.
- El registro abierto de Supabase Auth tiene que estar apagado ("Allow new users to sign up"): las cuentas se crean desde la app. Con el registro abierto, quien entra con Google sin tener cuenta queda con un usuario sin acceso.
- Login con Google: entra solo quien ya tiene cuenta con ese email (Supabase vincula Google a la cuenta existente). El botón aparece solo si Google está activado en Supabase Auth (`authProviders()` en `src/lib/supabase.js`). El cliente usa PKCE porque la vista va en el `#`. Se configura en Google Cloud (cliente OAuth con `https://<proyecto>.supabase.co/auth/v1/callback`) y en Supabase (Google con su client id y secret, y `https://<dominio>/**` en Redirect URLs, también para los previews de Vercel).

## Modelo y roles

- `organizations` → `events` (uno por organización) → `sponsors` → `assets`, `proposals`, `documents`, `comments`, `attendees`, `sponsored_startups`, `commitment_status` y `activity`. `prospects` cuelga del evento. `brand_requests` (solicitudes de cambio de marca) cuelga de la organización.
- `profiles`: un perfil por usuario, con `kind` (`'team'` o `'sponsor'`), `organization_id` y, si es patrocinador, `sponsor_id`. `platform_admins` es una tabla aparte.
- **Administrador de plataforma** (`is_platform_admin()`): no pertenece a ninguna organización. Ser administrador y tener perfil son excluyentes, salvo el perfil temporal de "entrar como".
- **Administrador dentro de una organización:** tiene un perfil de equipo temporal y solo puede estar en una organización a la vez. Abrir el panel de admin (la raíz, sin slug) lo saca de la organización en la que estaba. Qué ve cada pestaña lo decide su URL, nunca un estado de la cuenta compartido entre pestañas. Una pestaña vieja de otra organización muestra un aviso en vez de mezclar datos.
- **Equipo** (`kind = 'team'`): ve y edita todo lo de su organización. Hoy todos los miembros tienen los mismos permisos.
- **Contacto de patrocinador** (`kind = 'sponsor'`): ve solo su patrocinador, en el portal. No ve notas internas (`comments.internal`) ni prospectos.
- **Un email es una sola identidad:** no puede ser administrador de plataforma y a la vez miembro de una organización, ni estar en dos organizaciones. Las Edge Functions lo controlan con `findExistingIdentity`, y toda alta nueva tiene que pasar por ese chequeo.

## Reglas

### 1. Todo dato pertenece a una organización

- Toda consulta, regla y pantalla nueva respeta la frontera de la organización: el equipo de una organización nunca ve ni toca datos de otra.
- La organización se deriva en la base (triggers `sponsor_org_sync` y `profile_org_sync`, y la función `my_org_id()`). Nunca confíe en un `organization_id`, `kind` o `sponsor_id` que mande el cliente.
- El slug de la URL solo decide la marca que se pinta antes del login, nunca los permisos. Después del login, la marca sale de la organización del usuario.
- El slug sale del nombre de la organización (minúsculas, sin tildes, guiones en vez de espacios): `orgSlug` en `src/lib/tenant.jsx` y en `admin-console`, que es la que decide. No se edita a mano y solo cambia si cambia el nombre. Dos organizaciones no pueden tener nombres que armen el mismo slug.
- Cada organización tiene un solo evento (`data.event = events[0]`). Necesitar más de uno es un cambio de modelo, no de pantalla: señálelo.
- No escriba "StartCo" ni ningún nombre de cliente en pantallas, textos o datos nuevos. Use el nombre de la organización (`useTenant().name`).
- `'startco'` (en `comments.team`) y `'StartCo'` (en `sponsors.contract_type`) son valores guardados de la primera versión y significan "equipo organizador". Los usan los checks de esas columnas, la policy `comments_insert` y las funciones `review_asset` y `review_proposal`. No los renombre sin una migración que cambie todo eso, y no los muestre tal cual: use `contractTypeLabel()`.

### 2. Reglas de acceso (RLS) y Storage

- Las policies permisivas se combinan con OR: una sola policy sin chequeo de organización abre la tabla entera. Así pasó con `sponsors_team_write`. Cuando toque una tabla, revise todas sus policies, no solo la que menciona el ticket.
- Separe lectura y escritura: una policy `_read` para select y policies de insert, update y delete para el equipo. No combine un `for all` con una `_read`, porque cada lectura evalúa las dos.
- Dentro de un `exists (...)` o de cualquier subconsulta en una policy, califique todas las columnas (`objects.name`, `sp.id`). Una columna sin calificar se resuelve primero contra la tabla de la subconsulta: así `storage.objects.name` se leyó como `sponsors.name`, y el equipo se quedó sin acceso a todos sus archivos.
- En las policies use `(select auth.uid())`, no `auth.uid()` directo, que se recalcula fila por fila.
- Toda función nueva lleva `set search_path = public`, más `revoke execute ... from public` y `grant execute ... to authenticated, service_role`. Por defecto Postgres deja ejecutarla a cualquiera, incluso sin sesión.
- Toda foreign key nueva lleva su índice.
- Si una policy no se comporta como espera y no encuentra la causa, no la afloje. Haga una RPC `security definer` con su propio chequeo de permisos en PL/pgSQL, como `create_sponsor`, `review_asset` o `set_sponsor_logo`.
- Rutas de Storage: en `sponsor-files` (privado) la primera carpeta es el id del patrocinador, y en `org-logos` (público) es el id de la organización. No cambie ese formato sin revisar las policies de Storage.

### 3. Cada escritura mueve algo más

La base hace cosas solas que la pantalla no muestra. Antes de escribir, revise qué se dispara:

- Cambiar la etapa de un patrocinador actualiza `stage_changed_at` y deja una entrada en `activity`. Pasar el contrato a "Firmado" completa `contract_signed_at`.
- Aprobar o rechazar una pieza o una propuesta pasa por `review_asset` o `review_proposal`, que además escriben un comentario y la actividad. No actualice esas tablas directo.
- Inscritos y apadrinamientos tienen cupo por nivel (`enforce_attendee_capacity`, `enforce_startup_capacity`). Los cupos están en dos lugares: `src/lib/catalog.js` y las funciones `tier_ticket_capacity` / `tier_startup_capacity`. Si cambia uno, cambie el otro.
- Al borrar un registro que tiene archivo, borre la fila y también el archivo (`removeFile`). No deje archivos sin fila ni filas sin archivo.
- En una Edge Function no hay transacción entre pasos: valide todo antes de la primera escritura. `create_org` creaba la organización y su evento y recién después rechazaba el email repetido, y quedaba una organización sin nadie que pudiera entrar. Haga que cada acción se pueda repetir sin duplicar (upsert por slug, buscar antes de crear).

### 4. Casos que el ticket no nombra

- Pruebe cada flujo al menos con: el equipo de una organización, el equipo de otra, el contacto del patrocinador, un administrador de plataforma dentro y fuera de una organización, y un usuario sin sesión.
- Pruebe la marca con colores claros y con una organización sin logo.
- Si la pantalla muestra una lista (personas, contactos, archivos), pregúntese cómo se agrega, se edita y se quita un elemento. Si un campo como "email de contacto" supone un acceso, el flujo tiene que darlo o avisar que no lo da.
- Pregúntese quién va a hacer cada tarea cuando el desarrollador no esté. Si la respuesta es "alguien con acceso a la base", falta una pantalla.

### 5. Usuarios y Edge Functions

- Crear o modificar usuarios necesita la service role key: solo en Edge Functions o en scripts, nunca en el navegador ni en variables `VITE_*`.
- `admin-console` es para el administrador de plataforma y `org-console` para el equipo de una organización. Cada acción valida primero el JWT de quien llama y su rol, y nunca usa ids del body para decidir permisos.
- Desde el cliente, llame a las Edge Functions con `invokeEdge()` y muestre el error con `humanEdgeError()`: `supabase.functions.invoke` a secas esconde el error real. Cada código de error nuevo (snake_case en español, como `ese_email_ya_pertenece_a_otra_organizacion`) se agrega al mapa de `humanEdgeError`.
- Las claves generadas se muestran con `CredentialsModal` (se cierra a propósito y tiene botón de copiar), nunca en un toast ni en texto en línea.
- `auth.admin.listUsers` devuelve páginas. No asuma que la primera alcanza: recorra todas, como `scripts/create-users.mjs`. Las Edge Functions todavía no lo hacen (ver "Pendiente a futuro").
- Volver a dar de alta a alguien que ya está en la organización le pone una clave nueva (`ensureAuthUser`). Hoy es la única forma de cambiarle la clave a otra persona.

### 6. Marca y diseño

- La sidebar del panel sigue el modo claro u oscuro (`app-bg`, `bg-white`, `.side-item`, `.side-active`), no el color principal de la organización: con un color claro el logo de EventPlus quedaba mal.
- Los colores de la organización se usan como fondo "lavados", como EventPlus: mezclados a la opacidad que elige la organización (`color_opacity`, 20 % por defecto, la de EventPlus; 100 % es lleno). El principal se mezcla con el fondo de la página, igual que el item activo de la sidebar, para que el mismo color se vea igual en los dos (sobre la tarjeta quedaba otro tono); el acento, con la tarjeta. Si un color casi no se distingue de la página o de la tarjeta (negro en modo oscuro), `washBg` en `color.js` sube la opacidad lo justo para que se vea. `.ink-bg` es el principal (tarjeta destacada, avisos, mensajes propios) y `.accent-wash` el acento (globitos con números, inicial); `.accent-bg` es el acento lleno, solo para puntitos. Como la mezcla depende del modo, `brandVars` arma cada variable en versión `-l` y `-d`; fuera de la marca actual (por ejemplo, la lista de organizaciones del admin) use `inkWash` / `accentWash` de `tenant.jsx`. El texto encima sale de las variables `--tenant-on-ink` y `--tenant-on-accent-wash` y de las clases `.on-ink-muted` y `.on-ink-overlay`. Nunca ponga `text-white` ni un color fijo sobre un color de marca: con un color claro el texto deja de leerse. Para calcular contraste use `src/lib/color.js`.
- Los colores que no son de la organización son los de EventPlus, nunca un hex suelto ni una escala de Tailwind (`emerald`, `amber`, `orange`). Paquetes, etapas e íconos de actividad usan la paleta del modal de accesos de EventPlus (`.cat-<color>` en `index.css`, `TIER_CAT` y `STAGES[].cat` en `catalog.js`), pintada como EventPlus pinta los accesos: el color al 20 % y el texto en el mismo tono (`.cat-tag`). Las barras de progreso van en verde, amarillo o rojo de EventPlus (`.bar-ok`, `.bar-warn`, `.bar-danger` sobre `.track`); los avisos grandes, en `.warn-surface` / `.danger-surface`, y los textos de estado, en `.ok-text`, `.warn-text` y `.danger-text`.
- La app es un módulo de EventPlus y se ve como EventPlus (`admin-eventplus/DESIGN.md`): fondo #080808, tarjetas gris carbón, verde #33CA75, botón principal "lavado" en el verde de EventPlus para todas las organizaciones (`.ep-wash`: verde al 20 %, borde y texto verdes, nunca relleno sólido; lo mismo el item activo de la sidebar y los filtros seleccionados), radios de 6 px en controles y 24 px en tarjetas. Sin organización (sin slug, o con un slug que no existe) la app usa los colores y el logo de EventPlus (`DEFAULT_COLORS` en `tenant.jsx`).
- Modo claro y oscuro (oscuro por defecto, switch `ThemeToggle`; cada persona elige en su navegador). Las clases `white`, `stone`, `red`, `emerald`, `amber` y `orange` apuntan a variables que cambian con la clase `.dark` (`tailwind.config.js`): `bg-white` es la tarjeta y `text-stone-500` el texto secundario en los dos modos. No use colores hex fijos para fondos, bordes o textos; use esas clases, `.cream-border`, `.field`, `.app-bg` y las pastillas `<Pill tone="neutral|ok|warn|danger">`. Para un blanco de verdad (fondo de un logo, texto sobre un color fijo) use `bg-[#fff]` / `text-[#fff]`. Pruebe cada pantalla en los dos modos.
- La marca de cada organización (logo, favicon, colores y su opacidad, fuente, tamaño, si se ven su logo y, al lado, su nombre y la palabra "Patrocinios" (`useBrandText` en `tenant.jsx`), y si se ve el logo de EventPlus en el login y en el panel/portal) la cambia solo el admin de plataforma, desde su panel (`update_org` y `upload_org_*` en `admin-console`). El equipo la ve en Configuración y manda solicitudes de cambio (`request_brand_change`, `withdraw_brand_change`) que el admin aprueba o rechaza (`review_brand_change`). No le devuelva al equipo el update sobre `organizations`.
- Fuentes autoalojadas (@fontsource): Inter por defecto (la de EventPlus). Cada organización puede tener otra de la lista fija de `src/lib/fonts.js`, que es la misma de `public.brand_font_ok()` y de `FONTS` en `admin-console`: si agrega una, agréguela en los tres lugares. Los títulos (`.font-display`) usan la misma fuente en semibold. Las cifras van con `tabular-nums`.
- El tamaño de letra de la organización cambia el `font-size` de `<html>`: escriba tamaños en rem (`text-sm`, `text-[0.8125rem]`), nunca en px, para que escalen.
- Textos de 12 px o más, sin micro etiquetas en mayúsculas, sin glows ni íconos en cajitas. Inputs de 16 px en mobile y objetivos táctiles amplios.
- Foco de teclado visible en todo control, contraste AA, `prefers-reduced-motion` respetado, y `h-dvh` / `min-h-dvh` en vez de `h-screen`.
- Use los componentes de `src/ui.jsx` antes de crear uno nuevo.
- Si tocó pantallas, corra `scripts/qa/visual-qa-audit.cjs` y `scripts/qa/visual-qa-focus-snap.cjs`.

### 7. Textos y errores

- La app le habla al usuario, de tú, con un solo término por concepto. Nada de referencias a README, scripts, "demo" o a cómo se construyó.
- Toda escritura desde una pantalla pasa por `run()` o muestra su error con `humanError()`. Los errores se explican en lenguaje claro y dicen qué hacer.
- Si una operación en lote falla en parte, diga cuántas fallaron y por qué, como en la carga de inscritos.
- Los estados que se validan son opciones fijas, no texto libre: `/vigente/i` aceptaba "No vigente".

### 8. Migraciones y datos

- Cada cambio en la base es una migración nueva y numerada (la próxima es `0023_*.sql`), idempotente (`if not exists`, `drop policy if exists`) y con un comentario arriba que explique el porqué. No edite una migración ya aplicada.
- Después de cada migración, corra `npm run seed:build` para regenerar `seed.sql` y `setup.sql`. No edite esos dos archivos a mano.
- Una columna `NOT NULL` nueva rompe todos los inserts que no la incluyen. Busque y actualice todo lo que escribe en esa tabla (`scripts/build-seed.mjs`, `scripts/seed-data.mjs`, `scripts/create-*.mjs`, Edge Functions y RPC). Así se rompió el reseed con `events.organization_id`.

### 9. Pruebas

- Cada función nueva lleva su `scripts/<nombre>-check.mjs` contra la base, que etiqueta lo que crea como `<nombre>-<timestamp>`. Al terminar, corra `scripts/cleanup-test-data.mjs`.
- Todo cambio de permisos se prueba con `scripts/rls-check.mjs`, incluido el bloque de aislamiento entre organizaciones.
- Pruebe en el navegador con dos organizaciones, no solo leyendo el código.
- Antes de cerrar: `npm run lint` y `npm run build` sin errores, y los advisors de Supabase (seguridad y performance) sin avisos nuevos.

## Convenciones

- Commits en español con el formato `tipo: descripción` (`feat`, `fix`, `perf`, `chore`, `hardening`). El cuerpo explica el porqué y cómo se verificó.
- Trabajo en una rama propia y PR a `main`.
- Los comentarios del código van en español y explican el porqué cuando no es obvio.

## Lista para cerrar el ticket

Responda cada punto en el resumen final. "No aplica" es una respuesta válida si dice por qué.

1. ¿Qué tablas, policies y rutas de Storage toca este cambio, y revisé todas las policies de esas tablas?
2. ¿Probé que el equipo de otra organización no ve ni toca esto, y que el contacto del patrocinador solo ve lo suyo?
3. ¿Qué triggers, RPC y entradas de actividad dispara esta escritura? ¿Los cupos de `catalog.js` y de SQL siguen iguales?
4. Si hay varios pasos (Edge Function, alta de usuario), ¿valido todo antes de escribir y se puede repetir sin duplicar?
5. ¿Las funciones nuevas tienen `search_path`, `revoke` de public y `grant` a authenticated? ¿Las foreign keys nuevas tienen índice? ¿El advisor queda limpio?
6. ¿Agregué una migración nueva y regeneré `setup.sql` con `npm run seed:build`? Si agregué una columna obligatoria, ¿actualicé todo lo que inserta en esa tabla?
7. ¿Los errores llegan al usuario en lenguaje claro (`run`, `invokeEdge`, `humanEdgeError`, `humanError`)?
8. ¿Escribí algún nombre de cliente o color fijo? ¿Se lee bien con una marca de colores claros?
9. ¿Agregué o actualicé el `*-check.mjs`, y corrí `rls-check`, `lint` y `build`?
10. ¿Qué supuestos hice y qué dejé sin verificar? Escríbalos, no los omita.

## Sobre los tickets chicos

Un ticket chico casi nunca es chico en el dato que toca. Antes de empezar, busque en `src/`, `supabase/` y `scripts/` todos los lugares que leen o escriben la misma tabla o columna, y revise que su cambio no los deje inconsistentes.

## Pendiente a futuro

En orden de prioridad. Cuando un punto quede resuelto, sáquelo de esta lista en el mismo cambio.

1. **Búsqueda de usuarios sin paginar (error).** `findExistingIdentity` y `ensureAuthUser` en las dos Edge Functions, y `list_orgs` en `admin-console`, usan `listUsers({ perPage: 200 })` sin pasar de página. Con más de 200 usuarios, el chequeo de identidad no encuentra a los que quedan después, el alta falla con el error en inglés de Supabase y el panel del administrador muestra emails incompletos.
2. **Dar de baja.** Desde la app no se puede quitar a alguien del equipo, sacarle el acceso a un contacto ni desactivar una organización o un administrador.
3. **Recuperar la clave.** No hay "olvidé mi clave": la clave solo la ve quien crea al usuario. Quien tiene una cuenta de Google con ese email puede entrar con Google; para el resto, depende de tener correo.
4. **Correo y HubSpot.** Quedaron fuera de alcance y se sacaron de la pantalla (la tarjeta de Integraciones y los contactos de HubSpot de la ficha). La app no envía avisos: el admin no se entera de una solicitud de cambio de marca nueva hasta que abre su panel. Las columnas `hubspot_contacts` y `hubspot_segments` siguen en `sponsors` sin uso.
5. **Paquetes y etapas por organización.** Los niveles, precios, cupos y etapas son los de StartCo para todas las organizaciones. Están en `src/lib/catalog.js` y en `tier_ticket_capacity` / `tier_startup_capacity`.
6. **Más de un evento por organización.** Hoy la app usa `events[0]`.
7. **Valores heredados `'startco'` / `'StartCo'`.** Pasarlos a un valor neutro requiere una migración (los checks de `comments.team` y `sponsors.contract_type`, la policy `comments_insert`, `review_asset` y `review_proposal`) y actualizar el front.
8. **Permisos dentro del equipo.** Cualquier miembro del equipo puede sumar gente y cambiar la marca; no hay un rol de administrador de la organización.
9. **README desactualizado.** Describe la versión de un solo cliente (StartCo, `npm run users`) y no menciona organizaciones, Edge Functions ni el administrador de plataforma.
10. **Despliegue de Edge Functions.** No hay script ni documentación en el repo para desplegarlas.
11. **Pruebas automáticas.** No hay CI: los `*-check.mjs` se corren a mano contra la base real.
12. **Tamaño del bundle.** El build avisa que el JS principal supera los 500 kB; se puede dividir por vista (panel de administrador y portal).
