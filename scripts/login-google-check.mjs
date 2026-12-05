// Revisa la configuracion del login con Google sin entrar con una cuenta real:
//   - que Google este activado en Supabase Auth (si no, la app no muestra el boton);
//   - que el registro abierto este apagado (las cuentas se crean desde la app; con el registro
//     abierto, quien entra con Google sin cuenta queda con un usuario sin acceso);
//   - que Supabase mande a Google y que despues vuelva a la URL de la app.
//
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... APP_URL=https://<dominio>/ node scripts/login-google-check.mjs
//
// APP_URL es opcional (por defecto http://localhost:5173/) y tiene que estar en Authentication
// → URL Configuration → Redirect URLs de Supabase (por ejemplo https://<dominio>/**). No crea
// ni modifica nada.

const url = process.env.SUPABASE_URL;
const anon = process.env.SUPABASE_ANON_KEY;
const appUrl = process.env.APP_URL || 'http://localhost:5173/';
if (!url || !anon) {
  console.error('Faltan SUPABASE_URL y SUPABASE_ANON_KEY');
  process.exit(1);
}

let failed = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failed++;
};

const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: anon } });
const settings = res.ok ? await res.json() : {};
check('se leen los ajustes de Supabase Auth', res.ok, res.ok ? undefined : `HTTP ${res.status}`);
const google = settings.external?.google === true;
check('Google esta activado', google, google ? undefined : 'Authentication → Sign In / Providers → Google');
check('el registro abierto esta apagado', settings.disable_signup === true,
  settings.disable_signup ? undefined : 'Authentication → Sign In / Providers → apagar "Allow new users to sign up"');

if (google) {
  const auth = await fetch(`${url}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(appUrl)}`, {
    headers: { apikey: anon },
    redirect: 'manual',
  });
  const location = auth.headers.get('location') || '';
  check('Supabase manda a Google', auth.status >= 300 && auth.status < 400 && location.startsWith('https://accounts.google.com/'), `HTTP ${auth.status}`);
  const target = location ? new URL(location) : null;
  const callback = target?.searchParams.get('redirect_uri') || '';
  check('Google vuelve al callback de Supabase', callback === `${url}/auth/v1/callback`,
    callback === `${url}/auth/v1/callback` ? undefined : `${callback || 'sin redirect_uri'}: en Google Cloud, el cliente OAuth tiene que tener ${url}/auth/v1/callback`);
  // A donde se vuelve despues de Google. Antes el state era un JWT con la URL ya validada
  // (referrer): si APP_URL no estaba en Redirect URLs, Supabase la cambiaba por el Site URL.
  // Ahora el state es un id opaco y Supabase valida la URL recien en el callback, despues de
  // Google: sin entrar con una cuenta real no hay como comprobarla.
  const state = target?.searchParams.get('state') || '';
  let referrer = null;
  try {
    referrer = JSON.parse(Buffer.from(state.split('.')[1], 'base64url').toString()).referrer || '';
  } catch { /* state opaco */ }
  if (referrer === null) {
    console.log(`SALTEADO despues de Google vuelve a ${appUrl}: Supabase lo valida recien al volver de Google. Revisa que ${new URL(appUrl).origin}/** este en Authentication → URL Configuration → Redirect URLs y pruebalo entrando con una cuenta.`);
  } else {
    check(`despues de Google vuelve a ${appUrl}`, referrer === appUrl,
      referrer === appUrl ? undefined : `vuelve a ${referrer || 'otra URL'}: agrega ${new URL(appUrl).origin}/** en Authentication → URL Configuration → Redirect URLs`);
  }
}

console.log(failed ? `\n${failed} ${failed === 1 ? 'fallo' : 'fallaron'}` : '\nTodas las pruebas pasaron');
// exitCode y no process.exit(): en Windows, salir con fetch abiertos hace fallar a Node.
process.exitCode = failed ? 1 : 0;
