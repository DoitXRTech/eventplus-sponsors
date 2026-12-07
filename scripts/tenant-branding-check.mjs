#!/usr/bin/env node
// Prueba la marca por organizacion por el camino real (login con la llave publica, igual
// que el navegador): la vista publica, que el equipo ya NO edita la marca directo (desde
// 0016 la administra el admin de plataforma) y el flujo de sugerencias de marca: el equipo
// sugiere y retira, nadie de otra organizacion la ve, y solo el admin aprueba o rechaza.
//
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... DEMO_PASSWORD=... node scripts/tenant-branding-check.mjs
//   (opcional, para probar aprobar/rechazar) PLATFORM_ADMIN_EMAIL=... PLATFORM_ADMIN_PASSWORD=...
//
// Por defecto prueba con StartCo y los usuarios de demo. Para correrlo con las organizaciones
// de QA (create-qa-dataset.mjs; DEMO_PASSWORD = la clave de .qa-credentials):
//   BRAND_ORG_SLUG=qa-norte BRAND_TEAM_EMAIL=ana.norte@qa-test.example
//   BRAND_SPONSOR_EMAIL=contacto.acme.norte@qa-test.example BRAND_OTHER_TEAM_EMAIL=bruno.sur@qa-test.example
//
// Lo que crea queda marcado como tenant-branding-check-<timestamp> (nota de la sugerencia y
// nombre de los archivos): scripts/cleanup-test-data.mjs lo borra. Las sugerencias que
// aprueba proponen el mismo color que ya tiene la organizacion, asi no le cambia la marca.
import { createClient } from '@supabase/supabase-js';
import { TEST_ORG_B } from './create-org.mjs';

const url = process.env.SUPABASE_URL;
const anon = process.env.SUPABASE_ANON_KEY;
const password = process.env.DEMO_PASSWORD;
if (!url || !anon || !password) {
  console.error('Faltan SUPABASE_URL, SUPABASE_ANON_KEY y/o DEMO_PASSWORD');
  process.exit(2);
}
const adminEmail = process.env.PLATFORM_ADMIN_EMAIL;
const adminPassword = process.env.PLATFORM_ADMIN_PASSWORD;
const ORG_SLUG = process.env.BRAND_ORG_SLUG || 'startco';
const TEAM_EMAIL = process.env.BRAND_TEAM_EMAIL || 'juanga@startco.example';
const SPONSOR_EMAIL = process.env.BRAND_SPONSOR_EMAIL || 'bc@sponsor.example';
const OTHER_TEAM_EMAIL = process.env.BRAND_OTHER_TEAM_EMAIL || TEST_ORG_B.teamEmail;

// No hace falta que exista: la policy de storage compara el segmento del path contra
// my_org_id() como texto, nunca verifica que la organizacion realmente exista.
const FOREIGN_ID = '11111111-1111-4111-8111-111111111111';
const tag = `tenant-branding-check-${Date.now()}`;

let failed = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'FALLA'} ${name}${extra ? ` (${extra})` : ''}`);
};
const client = () => createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
async function login(email, pass = password) {
  const c = client();
  const { error } = await c.auth.signInWithPassword({ email, password: pass });
  if (error) throw new Error(`login ${email}: ${error.message}`);
  return c;
}
const svg = () => new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'], { type: 'image/svg+xml' });

// La vista publica es la unica forma de pintar la marca ANTES de loguearse (login, favicon,
// fuente, "by EventPlus"): la prueba real es con un cliente sin sesion.
let org;
{
  const anonClient = client();
  const { data, error } = await anonClient.from('organizations_public').select('*').eq('slug', ORG_SLUG).maybeSingle();
  org = data;
  check(`anonimo lee la marca publica de ${ORG_SLUG}`, !error && !!data?.name, error?.message);
  check('la vista publica trae fuente, tamaño y logo de EventPlus',
    data && 'font_family' in data && 'font_size' in data && typeof data.show_eventplus_login === 'boolean' && typeof data.show_eventplus_portal === 'boolean');
  check('la vista publica dice si se muestra el logo de la organizacion (0019)', data && typeof data.show_org_logo === 'boolean');
  check('la vista publica trae la opacidad de los colores, entre 10 y 100 (0020)',
    data && Number.isInteger(data.color_opacity) && data.color_opacity >= 10 && data.color_opacity <= 100, `${data?.color_opacity}`);
  check('la vista publica dice si se muestra el nombre al lado del logo (0021)', data && typeof data.show_org_name === 'boolean');
  check('la vista publica dice si se muestra "Patrocinios" al lado del logo (0022)', data && typeof data.show_app_name === 'boolean');
  const { data: full } = await anonClient.from('organizations').select('id');
  check('anonimo no lee la tabla completa de organizations (solo la vista)', (full || []).length === 0, `${full?.length}`);
  const { data: reqs } = await anonClient.from('brand_requests').select('id');
  check('anonimo no lee sugerencias de marca', (reqs || []).length === 0);
}

const team = await login(TEAM_EMAIL);
// El id sale de la fila que el equipo ya puede leer (la vista publica no lo expone).
const { data: ownOrg } = await team.from('organizations').select('id').eq('slug', ORG_SLUG).single();
const ORG_ID = ownOrg?.id;
if (!ORG_ID) throw new Error(`${TEAM_EMAIL} no ve la organizacion ${ORG_SLUG}`);

// El equipo ya no cambia la marca directo, ni sube a las carpetas del logo aplicado.
{
  const upd = await team.from('organizations').update({ color_accent: org?.color_accent || '#33CA75' }).eq('id', ORG_ID).select();
  check('el equipo NO guarda la marca directo (la administra EventPlus)', (upd.data || []).length === 0, upd.error?.message);
  const ownLogo = await team.storage.from('org-logos').upload(`${ORG_ID}/logo/${tag}.svg`, svg());
  check('el equipo NO sube a la carpeta del logo aplicado', !!ownLogo.error);
}

// Archivos de una sugerencia: solo en <su org>/sugerencias/.
const suggestPath = `${ORG_ID}/sugerencias/${tag}.svg`;
{
  const own = await team.storage.from('org-logos').upload(suggestPath, svg());
  check('el equipo sube un archivo a la carpeta de sugerencias de su organizacion', !own.error, own.error?.message);
  const foreign = await team.storage.from('org-logos').upload(`${FOREIGN_ID}/sugerencias/${tag}.svg`, svg());
  check('el equipo no sube nada a la carpeta de otra organizacion', !!foreign.error);
  // 0018: el bucket solo acepta imagenes de hasta 5 MB.
  const htmlPath = `${ORG_ID}/sugerencias/${tag}.html`;
  const html = await team.storage.from('org-logos').upload(htmlPath, new Blob(['<html>hola</html>'], { type: 'text/html' }));
  check('el bucket de logos no acepta archivos que no son imagenes', !!html.error);
  const bigPath = `${ORG_ID}/sugerencias/${tag}-grande.png`;
  const big = await team.storage.from('org-logos').upload(bigPath, new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/png' }));
  check('el bucket de logos no acepta imagenes de mas de 5 MB', !!big.error);
  const leaked = [!html.error && htmlPath, !big.error && bigPath].filter(Boolean);
  if (leaked.length) await team.storage.from('org-logos').remove(leaked);
}

// Validacion de la sugerencia (la RPC no confia en lo que manda el cliente).
{
  const badFont = await team.rpc('request_brand_change', { p_changes: { font_family: 'comic-sans' }, p_note: tag });
  check('una fuente fuera de la lista se rechaza', /SUGERENCIA_INVALIDA/.test(badFont.error?.message || ''), badFont.error?.message);
  const badPath = await team.rpc('request_brand_change', { p_changes: { logo_path: `${FOREIGN_ID}/sugerencias/x.svg` }, p_note: tag });
  check('un archivo de otra organizacion se rechaza', /SUGERENCIA_INVALIDA/.test(badPath.error?.message || ''), badPath.error?.message);
  // 0018: la ruta tiene que ser <org>/sugerencias/<archivo>, sin "." ni "..".
  const dotPath = await team.rpc('request_brand_change', { p_changes: { logo_path: `${ORG_ID}/sugerencias/../../${FOREIGN_ID}/logo/x.svg` }, p_note: tag });
  check('una ruta con ".." se rechaza', /SUGERENCIA_INVALIDA/.test(dotPath.error?.message || ''), dotPath.error?.message);
  // 0020: la opacidad es un numero entero entre 10 y 100.
  const lowOpacity = await team.rpc('request_brand_change', { p_changes: { color_opacity: 5 }, p_note: tag });
  check('una opacidad menor a 10 se rechaza', /SUGERENCIA_INVALIDA/.test(lowOpacity.error?.message || ''), lowOpacity.error?.message);
  const textOpacity = await team.rpc('request_brand_change', { p_changes: { color_opacity: '20' }, p_note: tag });
  check('una opacidad como texto se rechaza', /SUGERENCIA_INVALIDA/.test(textOpacity.error?.message || ''), textOpacity.error?.message);
  const badKey = await team.rpc('request_brand_change', { p_changes: { name: 'hackeado' }, p_note: tag });
  check('un campo que no es de marca se rechaza', /SUGERENCIA_INVALIDA/.test(badKey.error?.message || ''), badKey.error?.message);
  const empty = await team.rpc('request_brand_change', { p_changes: {}, p_note: tag });
  check('una sugerencia vacia se rechaza', /SUGERENCIA_VACIA/.test(empty.error?.message || ''), empty.error?.message);
}

// Sugerir y retirar. Si la organizacion ya tiene una pendiente real, no se toca.
const sameColor = org?.color_accent || '#33CA75';
// La misma opacidad que ya tiene: aprobarla no le cambia la marca.
const sameOpacity = Number.isInteger(org?.color_opacity) ? org.color_opacity : 20;
let created = null;
{
  const { data: pendingReal } = await team.from('brand_requests').select('id, note').eq('status', 'pendiente');
  if ((pendingReal || []).length) {
    console.log('SALTEADO sugerir/retirar: la organizacion ya tiene una sugerencia pendiente real');
  } else {
    const req = await team.rpc('request_brand_change', { p_changes: { color_accent: sameColor, logo_path: suggestPath, font_size: 17, color_opacity: 40 }, p_note: tag });
    created = req.data;
    check('el equipo manda una sugerencia de marca', !req.error && created?.status === 'pendiente', req.error?.message);
    check('la sugerencia queda en su organizacion (derivada en la base)', created?.organization_id === ORG_ID);
    const twice = await team.rpc('request_brand_change', { p_changes: { font_size: 15 }, p_note: tag });
    check('no se puede mandar una segunda mientras hay una pendiente', /YA_HAY_SUGERENCIA/.test(twice.error?.message || ''), twice.error?.message);
    const selfReview = await team.rpc('review_brand_change', { p_request: created?.id, p_decision: 'aprobada' });
    check('el equipo no puede aprobar su propia sugerencia', /NO_AUTORIZADO|permission/i.test(selfReview.error?.message || ''), selfReview.error?.message);
    const direct = await team.from('brand_requests').update({ status: 'aprobada' }).eq('id', created?.id).select();
    check('el equipo no cambia el estado escribiendo directo en la tabla', (direct.data || []).length === 0);
    // 0017: el archivo de una sugerencia pendiente (o de la marca aplicada) no se borra.
    const inUse = await team.storage.from('org-logos').remove([suggestPath]);
    check('el equipo no borra el archivo de su sugerencia pendiente', (inUse.data || []).length === 0, inUse.error?.message);
  }
}

// Otra organizacion no ve ni toca esto.
{
  let orgB;
  try { orgB = await login(OTHER_TEAM_EMAIL); } catch { orgB = null; }
  if (!orgB) {
    console.log('SALTEADO chequeo cruzado con Org B (correr primero: node scripts/create-org.mjs)');
  } else {
    const cross = await orgB.from('organizations').update({ name: 'hackeado' }).eq('id', ORG_ID).select();
    check('otra organizacion no puede tocar esta marca', (cross.data || []).length === 0);
    const { data: seen } = await orgB.from('brand_requests').select('id').eq('organization_id', ORG_ID);
    check('otra organizacion no ve estas sugerencias', (seen || []).length === 0, `${seen?.length}`);
    if (created) {
      const w = await orgB.rpc('withdraw_brand_change', { p_request: created.id });
      check('otra organizacion no puede retirar esta sugerencia', !!w.error, w.error?.message);
    }
  }
}

// Un contacto de patrocinador no ve ni sugiere cambios de marca.
{
  const bc = await login(SPONSOR_EMAIL);
  const asSponsor = await bc.from('organizations').update({ color_accent: '#000000' }).eq('id', ORG_ID).select();
  check('un patrocinador no puede cambiar la marca', (asSponsor.data || []).length === 0);
  const { data: seen } = await bc.from('brand_requests').select('id');
  check('un patrocinador no ve las sugerencias de marca', (seen || []).length === 0);
  const req = await bc.rpc('request_brand_change', { p_changes: { font_size: 15 }, p_note: tag });
  check('un patrocinador no puede sugerir cambios de marca', /NO_AUTORIZADO|permission/i.test(req.error?.message || ''), req.error?.message);
}

if (created) {
  const w = await team.rpc('withdraw_brand_change', { p_request: created.id });
  check('el equipo retira su sugerencia', !w.error && w.data?.status === 'retirada', w.error?.message);
}

// El equipo borra el archivo de una sugerencia que ya no va (asi tampoco queda basura).
{
  const { data: removed, error } = await team.storage.from('org-logos').remove([suggestPath]);
  check('el equipo borra un archivo de su carpeta de sugerencias', !error && (removed || []).length === 1, error?.message);
}

// Admin de plataforma: aprueba (se aplica a organizations) y rechaza.
if (!adminEmail || !adminPassword) {
  console.log('SALTEADO aprobar/rechazar (faltan PLATFORM_ADMIN_EMAIL y PLATFORM_ADMIN_PASSWORD)');
} else {
  const admin = await login(adminEmail, adminPassword);
  const { data: pendingReal } = await team.from('brand_requests').select('id').eq('status', 'pendiente');
  if ((pendingReal || []).length) {
    console.log('SALTEADO aprobar/rechazar: la organizacion tiene una sugerencia pendiente real');
  } else {
    const r1 = await team.rpc('request_brand_change', { p_changes: { color_accent: sameColor, color_opacity: sameOpacity }, p_note: tag });
    const { data: adminSees } = await admin.from('brand_requests').select('id').eq('id', r1.data?.id);
    check('el admin de plataforma ve la sugerencia', (adminSees || []).length === 1);
    const ok = await admin.rpc('review_brand_change', { p_request: r1.data?.id, p_decision: 'aprobada', p_note: tag });
    check('el admin aprueba la sugerencia', !ok.error && ok.data?.status === 'aprobada', ok.error?.message);
    const again = await admin.rpc('review_brand_change', { p_request: r1.data?.id, p_decision: 'rechazada' });
    check('una sugerencia ya revisada no se vuelve a revisar', /NO_ESTA_PENDIENTE/.test(again.error?.message || ''), again.error?.message);
    const { data: after } = await client().from('organizations_public').select('color_accent, color_opacity').eq('slug', ORG_SLUG).maybeSingle();
    check('al aprobar, el cambio se aplica a la organizacion', after?.color_accent?.toLowerCase() === sameColor.toLowerCase() && after?.color_opacity === sameOpacity, `${after?.color_accent} ${after?.color_opacity}`);

    const r2 = await team.rpc('request_brand_change', { p_changes: { font_family: 'lora' }, p_note: tag });
    const no = await admin.rpc('review_brand_change', { p_request: r2.data?.id, p_decision: 'rechazada', p_note: `${tag} no por ahora` });
    check('el admin rechaza con una nota', !no.error && no.data?.status === 'rechazada' && /no por ahora/.test(no.data?.review_note || ''), no.error?.message);
    const { data: still } = await client().from('organizations_public').select('font_family').eq('slug', ORG_SLUG).maybeSingle();
    check('al rechazar, la marca no cambia', still?.font_family !== 'lora', still?.font_family);
    const { data: teamSees } = await team.from('brand_requests').select('review_note').eq('id', r2.data?.id).maybeSingle();
    check('el equipo ve la nota del rechazo', /no por ahora/.test(teamSees?.review_note || ''));
  }
}

console.log(failed ? `\n${failed} pruebas fallaron` : '\nTodas las pruebas pasaron');
process.exit(failed ? 1 : 0);
