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
  // El state es un JWT de Supabase que lleva la URL a la que se vuelve despues de Google
  // (referrer). Si APP_URL no esta en Redirect URLs, Supabase la cambia por el Site URL.
  let referrer = '';
  try {
    const payload = (target?.searchParams.get('state') || '').split('.')[1];
    referrer = JSON.parse(Buffer.from(payload, 'base64url').toString()).referrer || '';
  } catch { /* sin state legible */ }
  check(`despues de Google vuelve a ${appUrl}`, referrer === appUrl,
    referrer === appUrl ? undefined : `vuelve a ${referrer || '(no se pudo leer)'}: agrega ${new URL(appUrl).origin}/** en Authentication → URL Configuration → Redirect URLs`);
}

console.log(failed ? `\n${failed} ${failed === 1 ? 'fallo' : 'fallaron'}` : '\nTodas las pruebas pasaron');
// exitCode y no process.exit(): en Windows, salir con fetch abiertos hace fallar a Node.
process.exitCode = failed ? 1 : 0;
