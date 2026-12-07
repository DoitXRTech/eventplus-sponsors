#!/usr/bin/env node
// Prueba el admin de plataforma por el camino real: login con la llave publica (como el
// navegador) + la Edge Function admin-console. Crea una organizacion y un admin de
// plataforma nuevos en cada corrida (quedan con prefijo admin-check-<timestamp>, se puede
// borrar a mano despues si molesta -- no hay forma de borrarlos desde la app a proposito,
// ver 0008_platform_admin.sql).
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... PLATFORM_ADMIN_EMAIL=... PLATFORM_ADMIN_PASSWORD=... \
//     node scripts/admin-console-check.mjs
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const anon = process.env.SUPABASE_ANON_KEY;
const adminEmail = process.env.PLATFORM_ADMIN_EMAIL;
const adminPassword = process.env.PLATFORM_ADMIN_PASSWORD;
if (!url || !anon || !adminEmail || !adminPassword) {
  console.error('Faltan SUPABASE_URL, SUPABASE_ANON_KEY, PLATFORM_ADMIN_EMAIL y/o PLATFORM_ADMIN_PASSWORD');
  process.exit(2);
}
// Cualquier usuario de equipo real sirve para probar que uno sin el rol no puede nada de esto.
const nonAdminEmail = process.env.NON_ADMIN_EMAIL || 'juanga@startco.example';
const nonAdminPassword = process.env.DEMO_PASSWORD;

let failed = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FALLA'} ${name}${extra ? ` (${extra})` : ''}`);
};
const client = () => createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
async function login(email, password) {
  const c = client();
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`login ${email}: ${error.message}`);
  return c;
}
async function invoke(c, body) {
  return c.functions.invoke('admin-console', { body });
}
// functions.invoke deja el cuerpo de un 4xx dentro de error.context (la Response): de ahi
// sale el codigo de error que devuelve la funcion.
async function errorCode(res) {
  if (res.data?.error) return res.data.error;
  try { return (await res.error?.context?.json())?.error; } catch { return res.error?.message; }
}

const tag = `admin-check-${Date.now()}`;

// Sin sesion: la Edge Function tiene que rechazar antes de tocar nada.
{
  const anonClient = client();
  const { data, error } = await invoke(anonClient, { action: 'create_org', name: 'x', event: { name: 'x', start: '2027-01-01', end: '2027-01-02' }, team: { email: 'x@example.com' } });
  check('admin-console sin sesion se rechaza', !!error || data?.error === 'no_autorizado', error?.message || data?.error);
}

// Un usuario de equipo normal no es admin de plataforma, ni por RLS ni por la funcion.
let nonAdmin;
if (nonAdminPassword) {
  nonAdmin = await login(nonAdminEmail, nonAdminPassword);
  const { data: isAdmin } = await nonAdmin.rpc('is_platform_admin');
  check('un usuario de equipo normal no es admin de plataforma', isAdmin === false);
  const insert = await nonAdmin.from('organizations').insert({ name: 'x', slug: `${tag}-rls` }).select();
  check('un usuario de equipo no puede insertar organizaciones por RLS', !!insert.error, insert.error?.message);
  const { data: orgs } = await nonAdmin.from('organizations').select('id');
  check('un usuario de equipo solo ve su propia organizacion', (orgs || []).length === 1, `${orgs?.length}`);
  const { data: fnData, error: fnErr } = await invoke(nonAdmin, { action: 'create_org', name: 'x', event: { name: 'x', start: '2027-01-01', end: '2027-01-02' }, team: { email: 'x@example.com' } });
  check('admin-console rechaza a un usuario de equipo normal', !!fnErr || fnData?.error === 'no_autorizado', fnErr?.message || fnData?.error);
} else {
  console.log('SALTEADO chequeo de usuario normal (seteá DEMO_PASSWORD para incluirlo)');
}

// El admin de plataforma: quien es, y que NO deberia poder ver.
const admin = await login(adminEmail, adminPassword);
const { data: isAdmin } = await admin.rpc('is_platform_admin');
check('la cuenta configurada es admin de plataforma', isAdmin === true);
const { data: profile } = await admin.from('profiles').select('id').eq('id', (await admin.auth.getUser()).data.user.id).maybeSingle();
check('el admin de plataforma no tiene perfil de ninguna organizacion', profile === null);
const { data: sponsorsSeen } = await admin.from('sponsors').select('id');
check('el admin de plataforma no ve patrocinadores de ningun tenant', (sponsorsSeen || []).length === 0, `${sponsorsSeen?.length}`);
const { data: orgsSeen } = await admin.from('organizations').select('id');
check('el admin de plataforma ve organizaciones (mas de una)', (orgsSeen || []).length > 1, `${orgsSeen?.length}`);

// Crear una organizacion nueva por la Edge Function: organizacion + evento + primer team.
// El link (slug) sale del nombre: "Org admin-check-123" -> "org-admin-check-123".
const orgName = `Org ${tag}`;
const slug = `org-${tag}`;
const teamEmail = `team@${tag}.example`;
const { data: created, error: createErr } = await invoke(admin, {
  action: 'create_org', name: orgName, slug: 'lo-ignora',
  event: { name: 'Evento Admin Check', city: 'Test', venue: 'Test', start: '2027-06-01', end: '2027-06-02' },
  team: { email: teamEmail, name: 'Team Admin Check' },
});
check('admin-console crea organizacion + evento + equipo', !createErr && !created?.error && Boolean(created?.team?.password), createErr?.message || created?.error);
check('el link sale del nombre (el slug que manda el cliente se ignora)', created?.organization?.slug === slug, created?.organization?.slug);

if (created?.team?.password) {
  const newTeam = await login(teamEmail, created.team.password);
  const { data: newTeamAdmin } = await newTeam.rpc('is_platform_admin');
  check('el equipo nuevo no hereda el rol de admin de plataforma', newTeamAdmin === false);
  const { data: myEvents } = await newTeam.from('events').select('id, organization_id');
  check('el equipo nuevo ve su propio evento', myEvents?.length === 1 && myEvents[0].organization_id === created.organization.id, `${myEvents?.length}`);
  const { data: crossSponsors } = await newTeam.from('sponsors').select('id');
  check('el equipo nuevo no ve patrocinadores de otras organizaciones (parte vacio)', (crossSponsors || []).length === 0, `${crossSponsors?.length}`);
}

// Volver a correr con el mismo nombre y email: no deberia duplicar la organizacion ni el evento.
const { data: repeat } = await invoke(admin, {
  action: 'create_org', name: orgName,
  event: { name: 'Evento Admin Check (otra vez)', start: '2027-06-01', end: '2027-06-02' },
  team: { email: teamEmail, name: 'Team Admin Check' },
});
check('crear de nuevo con el mismo nombre y email reusa la organizacion (no duplica)', repeat?.organization?.id === created?.organization?.id);

// Mismo nombre con otro email: es otra organizacion que choca con el link, no se mete en esta.
{
  const code = await errorCode(await invoke(admin, {
    action: 'create_org', name: orgName.toUpperCase(),
    event: { name: 'x', start: '2027-06-01', end: '2027-06-02' },
    team: { email: `otro@${tag}.example` },
  }));
  check('create_org con un nombre que arma el mismo link se rechaza', code === 'ya_existe_una_organizacion_con_ese_nombre', code);
}

// Listar organizaciones (con el email de cada equipo, eso no sale de un select comun) y
// editar una: las dos pasan por la Admin API / service_role, por eso viven en la funcion.
if (created?.organization) {
  const { data: listed, error: listErr } = await invoke(admin, { action: 'list_orgs' });
  check('list_orgs no tira error', !listErr && !listed?.error, listErr?.message || listed?.error);
  const found = listed?.organizations?.find((o) => o.id === created.organization.id);
  check('list_orgs trae el email del equipo recien creado', found?.team?.some((t) => t.email === teamEmail), JSON.stringify(found?.team));

  const editedName = `${created.organization.name} (editado)`;
  const { data: updated, error: updErr } = await invoke(admin, {
    action: 'update_org', id: created.organization.id, name: editedName, color_primary: '#111111', color_accent: '#222222',
  });
  check('update_org guarda los cambios', !updErr && updated?.organization?.name === editedName, updErr?.message || updated?.error);
  check('al cambiar el nombre cambia el link', updated?.organization?.slug === `${slug}-editado`, updated?.organization?.slug);
  const { data: relisted } = await invoke(admin, { action: 'list_orgs' });
  const after = relisted?.organizations?.find((o) => o.id === created.organization.id);
  check('el cambio de update_org persiste en una relectura', after?.name === editedName && after?.color_accent === '#222222');

  // Fuente, tamaño y logo de EventPlus (0016): solo el admin los cambia.
  const { data: typo, error: typoErr } = await invoke(admin, {
    action: 'update_org', id: created.organization.id, name: editedName, color_primary: '#111111', color_accent: '#222222',
    font_family: 'montserrat', font_size: 17, show_eventplus_login: false, show_eventplus_portal: false,
  });
  const o = typo?.organization;
  check('update_org guarda fuente, tamaño y logo de EventPlus', !typoErr && o?.font_family === 'montserrat' && o?.font_size === 17 && o?.show_eventplus_login === false && o?.show_eventplus_portal === false, typoErr?.message || typo?.error);
  const { data: badFont, error: badFontErr } = await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, font_family: 'comic-sans' });
  check('update_org rechaza una fuente fuera de la lista', Boolean(badFontErr) || badFont?.error === 'fuente_invalida');
  const { error: badSizeErr, data: badSize } = await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, font_size: 30 });
  check('update_org rechaza un tamaño fuera de 14 a 18', Boolean(badSizeErr) || badSize?.error === 'tamano_invalido');
  const { data: keep } = await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, color_primary: '#111111', color_accent: '#222222' });
  check('update_org sin fuente ni logo de EventPlus no los borra', keep?.organization?.font_family === 'montserrat' && keep?.organization?.show_eventplus_portal === false);
  // 0019: ocultar el logo de la organizacion no borra logo_path, y no se pierde si no se manda.
  const { data: hidden, error: hiddenErr } = await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, show_org_logo: false });
  check('update_org oculta el logo de la organizacion', !hiddenErr && hidden?.organization?.show_org_logo === false, hiddenErr?.message || hidden?.error);
  const { data: stillHidden } = await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, color_accent: '#222222' });
  check('update_org sin show_org_logo no lo vuelve a mostrar', stillHidden?.organization?.show_org_logo === false);
  await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, show_org_logo: true });
  // 0021: ocultar el nombre al lado del logo no cambia el nombre, y no se pierde si no se manda.
  check('una organizacion nueva muestra su nombre', created.organization.show_org_name === true, `${created.organization.show_org_name}`);
  const { data: nameHidden, error: nameHiddenErr } = await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, show_org_name: false });
  check('update_org oculta el nombre al lado del logo sin cambiarlo',
    !nameHiddenErr && nameHidden?.organization?.show_org_name === false && nameHidden?.organization?.name === editedName, nameHiddenErr?.message || nameHidden?.error);
  const { data: stillNameHidden } = await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, color_accent: '#222222' });
  check('update_org sin show_org_name no lo vuelve a mostrar', stillNameHidden?.organization?.show_org_name === false);
  await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, show_org_name: true });
  // 0022: ocultar "Patrocinios" al lado del logo, igual que el nombre.
  check('una organizacion nueva muestra "Patrocinios"', created.organization.show_app_name === true, `${created.organization.show_app_name}`);
  const { data: appHidden, error: appHiddenErr } = await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, show_app_name: false });
  check('update_org oculta "Patrocinios" al lado del logo', !appHiddenErr && appHidden?.organization?.show_app_name === false, appHiddenErr?.message || appHidden?.error);
  const { data: stillAppHidden } = await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, color_accent: '#222222' });
  check('update_org sin show_app_name no lo vuelve a mostrar', stillAppHidden?.organization?.show_app_name === false);
  await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, show_app_name: true });
  // 0020: opacidad de los colores, 20 por defecto (la de EventPlus), de 10 a 100.
  check('una organizacion nueva arranca con la opacidad de EventPlus (20)', created.organization.color_opacity === 20, `${created.organization.color_opacity}`);
  const { data: op, error: opErr } = await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, color_opacity: 40 });
  check('update_org guarda la opacidad de los colores', !opErr && op?.organization?.color_opacity === 40, opErr?.message || op?.error);
  const badOpacity = await errorCode(await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, color_opacity: 5 }));
  check('update_org rechaza una opacidad fuera de 10 a 100', badOpacity === 'opacidad_invalida', badOpacity);
  const { data: keepOp } = await invoke(admin, { action: 'update_org', id: created.organization.id, name: editedName, color_accent: '#222222' });
  check('update_org sin opacidad no la cambia', keepOp?.organization?.color_opacity === 40, `${keepOp?.organization?.color_opacity}`);
  check('guardar sin cambiar el nombre no cambia el link', keep?.organization?.slug === `${slug}-editado`, keep?.organization?.slug);
  const clash = await errorCode(await invoke(admin, { action: 'update_org', id: created.organization.id, name: 'StartCo' }));
  check('update_org no deja usar el nombre (link) de otra organizacion', clash === 'ya_existe_una_organizacion_con_ese_nombre', clash);
  const noName = await errorCode(await invoke(admin, { action: 'update_org', id: created.organization.id, name: '¡¡!!' }));
  check('update_org rechaza un nombre sin letras ni numeros', noName === 'nombre_invalido', noName);

  // Logo y favicon: el admin no es "team" de esta organizacion, asi que si funcionan es
  // porque pasan por service_role adentro de la funcion, no por una policy de storage.
  const dataBase64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
  const { data: withLogo, error: logoErr } = await invoke(admin, { action: 'upload_org_logo', id: created.organization.id, filename: 'logo.svg', contentType: 'image/svg+xml', dataBase64 });
  check('admin-console sube un logo para una organizacion que no es la suya', !logoErr && Boolean(withLogo?.organization?.logo_path), logoErr?.message || withLogo?.error);
  const { data: withFavicon, error: favErr } = await invoke(admin, { action: 'upload_org_favicon', id: created.organization.id, filename: 'favicon.svg', contentType: 'image/svg+xml', dataBase64 });
  check('admin-console sube un favicon para una organizacion que no es la suya', !favErr && Boolean(withFavicon?.organization?.favicon_path), favErr?.message || withFavicon?.error);

  if (nonAdminPassword) {
    const { data: d3, error: e3 } = await invoke(nonAdmin, { action: 'upload_org_logo', id: created.organization.id, filename: 'x.svg', contentType: 'image/svg+xml', dataBase64 });
    check('upload_org_logo rechaza a un usuario de equipo normal', !!e3 || d3?.error === 'no_autorizado', e3?.message || d3?.error);
    const { data: d4, error: e4 } = await invoke(nonAdmin, { action: 'upload_org_favicon', id: created.organization.id, filename: 'x.svg', contentType: 'image/svg+xml', dataBase64 });
    check('upload_org_favicon rechaza a un usuario de equipo normal', !!e4 || d4?.error === 'no_autorizado', e4?.message || d4?.error);
  }
}
if (nonAdmin) {
  const { data: d1, error: e1 } = await invoke(nonAdmin, { action: 'list_orgs' });
  check('list_orgs rechaza a un usuario de equipo normal', !!e1 || d1?.error === 'no_autorizado', e1?.message || d1?.error);
  const { data: d2, error: e2 } = await invoke(nonAdmin, { action: 'update_org', id: 'x', name: 'x' });
  check('update_org rechaza a un usuario de equipo normal', !!e2 || d2?.error === 'no_autorizado', e2?.message || d2?.error);
}

// Sumar otro admin de plataforma desde la app, sin tocar la base a mano.
const newAdminEmail = `${tag}@qa-test.example`;
const { data: addResult, error: addErr } = await invoke(admin, { action: 'add_platform_admin', email: newAdminEmail, full_name: 'Admin Check' });
check('admin-console suma un admin de plataforma nuevo', !addErr && !addResult?.error && Boolean(addResult?.password), addErr?.message || addResult?.error);
if (addResult?.password) {
  const newAdmin = await login(newAdminEmail, addResult.password);
  const { data: reallyAdmin } = await newAdmin.rpc('is_platform_admin');
  check('el admin recien sumado ya tiene el rol', reallyAdmin === true);
}

// Conflictos de identidad: un email que ya pertenece a una organizacion no puede sumarse
// como admin de plataforma (hoy "ser admin" y "tener perfil" son excluyentes en App.jsx).
{
  const { data, error } = await invoke(admin, { action: 'add_platform_admin', email: 'juanga@startco.example', full_name: 'x' });
  check('no se puede sumar como admin de plataforma a un email que ya es de una organización', !!error || data?.error === 'ese_email_ya_pertenece_a_una_organizacion', error?.message || data?.error);
}

// create_org con el email de equipo de un admin de plataforma existente: se tiene que
// rechazar SIN dejar una organizacion huerfana (sin nadie que pueda entrar a ella).
{
  const orphanSlug = `huerfana-${tag}`;
  const { data, error } = await invoke(admin, {
    action: 'create_org', name: `Huérfana ${tag}`,
    event: { name: 'x', start: '2027-01-01', end: '2027-01-02' },
    team: { email: adminEmail },
  });
  check('create_org rechaza un email de equipo que ya es admin de plataforma', !!error || data?.error === 'ese_email_ya_es_admin_de_plataforma', error?.message || data?.error);
  const { data: orphanOrg } = await admin.from('organizations').select('id').eq('slug', orphanSlug).maybeSingle();
  check('ese rechazo no deja una organización huérfana creada', orphanOrg === null);
}

console.log(`\nQuedaron creados (no se borran solos): organizacion "${slug}-editado", equipo "${teamEmail}", admin "${newAdminEmail}".`);
console.log(failed ? `\n${failed} pruebas fallaron` : '\nTodas las pruebas pasaron');
process.exit(failed ? 1 : 0);
