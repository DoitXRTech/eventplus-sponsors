import { createClient } from '@supabase/supabase-js';

// Solo la llave publica (publishable/anon) llega al navegador. Los permisos los ponen las
// politicas RLS de supabase/migrations; la llave secreta nunca se usa en el cliente.
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const configured = Boolean(url && key);
// PKCE: al volver de Google la sesion llega como ?code= (supabase-js la canjea y la borra de
// la URL). Con el flujo implicito llegaria en el #, que es donde esta app guarda la vista.
export const supabase = configured ? createClient(url, key, { auth: { flowType: 'pkce' } }) : null;

// Proveedores de login activos en Supabase Auth ({ google: true, ... }). El boton de Google
// aparece solo si Google esta activado, asi que este codigo puede salir antes de configurarlo.
let providers;
export function authProviders() {
  providers ||= fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } })
    .then((r) => (r.ok ? r.json() : {}))
    .then((s) => s.external || {})
    .catch(() => { providers = undefined; return {}; });
  return providers;
}
export const SUPABASE_URL = url;
export const BUCKET = 'sponsor-files';
export const ORG_LOGOS_BUCKET = 'org-logos';
