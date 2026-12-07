import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { supabase, BUCKET } from './supabase.js';
import { ticketCapacity, startupCapacity, commitmentsForTier } from './catalog.js';
import { useApplyOrg, slugFromPath } from './tenant.jsx';

const Ctx = createContext(null);
export const useStore = () => useContext(Ctx);

const DAY = 86400000;
export const daysSince = (ts) => (ts ? Math.max(0, Math.floor((Date.now() - new Date(ts).getTime()) / DAY)) : 0);
export const daysUntil = (date) => {
  if (!date) return null;
  const [y, m, d] = String(date).slice(0, 10).split('-').map(Number);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d).getTime() - today.getTime()) / DAY);
};
export const fmtDate = (ts, opts = { day: '2-digit', month: 'short' }) => {
  if (!ts) return '';
  const s = String(ts);
  const d = s.length === 10 ? new Date(`${s}T12:00:00`) : new Date(s);
  return d.toLocaleDateString('es-CO', opts).replace('.', '');
};
export const fmtTime = (ts) => new Date(ts).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false });
export const fmtSize = (n) => (!n ? '' : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const relDay = (ts) => {
  const n = daysSince(ts);
  if (n === 0) return 'Hoy';
  if (n === 1) return 'Ayer';
  return fmtDate(ts, { weekday: 'long', day: 'numeric', month: 'long' });
};
export const ago = (ts) => {
  const mins = Math.floor((Date.now() - new Date(ts).getTime()) / 60000);
  if (mins < 1) return 'hace un momento';
  if (mins < 60) return `hace ${mins} min`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'ayer' : `hace ${d} días`;
};

// Traduce los errores de Postgres/PostgREST a mensajes para la persona.
export function humanError(err) {
  const m = `${err?.message || ''} ${err?.details || ''}`;
  if (m.includes('CUPOS_LLENOS')) return 'Ya están usados todos los cupos del paquete.';
  if (m.includes('APADRINAMIENTOS_LLENOS')) return 'El paquete no incluye más apadrinamientos.';
  if (m.includes('FALTA_NOTA')) return 'Para pedir cambios, cuenta qué hay que cambiar.';
  if (m.includes('NO_ESTA_PENDIENTE')) return 'Esto ya fue revisado. Recarga para ver el estado actual.';
  if (m.includes('VERSION_VIEJA')) return 'Solo se puede revisar la última versión de la propuesta.';
  if (m.includes('YA_HAY_SUGERENCIA')) return 'Ya hay una solicitud de cambio de marca esperando revisión. Retírala para mandar otra.';
  if (m.includes('SUGERENCIA_VACIA')) return 'Cambia al menos una cosa de la marca para mandar la solicitud.';
  if (m.includes('SUGERENCIA_INVALIDA')) return 'Algún valor de la solicitud no es válido. Revisa los colores, la opacidad, la fuente y el tamaño.';
  if (m.includes('DECISION_INVALIDA')) return 'Elige aprobar o rechazar.';
  if (err?.code === '23505' && m.includes('attendees')) return 'Esa persona ya está inscrita (mismo email).';
  if (err?.code === '23505') return 'Ya existe un registro igual.';
  if (err?.code === '23514' && m.includes('email')) return 'El email no tiene un formato válido.';
  if (err?.code === '23514') return 'Algún dato no es válido. Revisa el formulario.';
  if (err?.code === '42501' || /row-level security|NO_AUTORIZADO|Unauthorized|not allowed/i.test(m)) return 'No tienes permiso para esta acción.';
  if (/payload too large|exceeded the maximum allowed size/i.test(m)) return 'El archivo pesa más de 25 MB.';
  if (/brand_requests|request_brand_change|review_brand_change|withdraw_brand_change/i.test(m) && /does not exist|not find|schema cache/i.test(m)) return 'Las solicitudes de cambio de marca todavía no están activadas en el servidor.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Sin conexión con el servidor. Intenta de nuevo.';
  return 'No se pudo guardar. Intenta de nuevo.';
}

// Traduce los codigos de error que devuelven admin-console/org-console (Edge Functions).
export function humanEdgeError(code) {
  const map = {
    ese_email_ya_es_admin_de_plataforma: 'Ese email ya es admin de plataforma, no puede ser parte de una organización también.',
    ese_email_ya_pertenece_a_otra_organizacion: 'Ese email ya pertenece a otra organización.',
    ese_email_ya_pertenece_a_una_organizacion: 'Ese email ya pertenece a una organización, no puede ser admin de plataforma también.',
    sponsor_no_existe: 'No encontramos ese patrocinador.',
    ya_existe_una_organizacion_con_ese_nombre: 'Ya hay una organización con ese nombre (o con uno que arma el mismo link). Usa otro nombre.',
    nombre_invalido: 'El nombre tiene que tener al menos una letra o un número.',
    organizacion_no_existe: 'No encontramos esa organización. Recarga la página.',
    fuente_invalida: 'Esa fuente no está en la lista.',
    tamano_invalido: 'El tamaño de letra tiene que estar entre 14 y 18 px.',
    color_invalido: 'Los colores tienen que ser hexadecimales (por ejemplo #33CA75).',
    opacidad_invalida: 'La opacidad de los colores tiene que estar entre 10 % y 100 %.',
    faltan_datos: 'Faltan datos para completar esto.',
    no_autorizado: 'No tienes permiso para esta acción.',
  };
  return map[code] || code || 'No se pudo completar la acción. Intenta de nuevo.';
}

// supabase.functions.invoke() envuelve cualquier respuesta no-2xx en un FunctionsHttpError
// generico ("Edge Function returned a non-2xx status code") y deja el cuerpo real
// ({error: "codigo"}) adentro de error.context, un Response que hay que leer aparte -- si no,
// el error real de la Edge Function (ej. "ese email ya pertenece a otra organizacion") nunca
// se ve, y en su lugar sale ese mensaje generico que no dice nada.
export async function invokeEdge(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let code = error.message;
    try {
      const parsed = await error.context?.json?.();
      if (parsed?.error) code = parsed.error;
    } catch { /* el cuerpo no era JSON legible, nos quedamos con error.message */ }
    return { data: null, error: code };
  }
  if (data?.error) return { data: null, error: data.error };
  return { data, error: null };
}

// Saca al admin de plataforma de la organizacion en la que esta: borra su perfil temporal
// (lo crea start_impersonation en admin-console). Devuelve el error, o null.
export async function leaveOrg(userId) {
  const { error } = await supabase.from('profiles').delete().eq('id', userId);
  return error;
}

async function fetchAll(table, build = (q) => q) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(supabase.from(table).select('*')).range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

const safeName = (name) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);

export async function uploadFile(sponsorId, folder, file) {
  if (file.size > 25 * 1024 * 1024) throw new Error('payload too large');
  const path = `${sponsorId}/${folder}/${Date.now()}-${safeName(file.name)}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined });
  if (error) throw error;
  return path;
}

// Borra el archivo despues de borrar su fila. Si falla queda huerfano en el bucket, pero
// ninguna pantalla lo referencia: no vale la pena frenar al usuario por eso.
export async function removeFile(path) {
  if (!hasFile(path)) return;
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) console.warn('No se pudo borrar el archivo', path, error.message);
}

// Los datos de ejemplo traen nombres de archivo pero no archivos: esas rutas no se piden.
export const hasFile = (path) => Boolean(path) && !path.endsWith('/seed-logo');

const urlCache = new Map();
export async function signedUrl(path) {
  const hit = urlCache.get(path);
  if (hit && hit.exp > Date.now()) return hit.url;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600);
  if (error) throw error;
  urlCache.set(path, { url: data.signedUrl, exp: Date.now() + 540000 });
  return data.signedUrl;
}

export function useSignedUrl(path) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (hasFile(path)) signedUrl(path).then((u) => alive && setUrl(u)).catch(() => {});
    return () => { alive = false; };
  }, [path]);
  return url;
}

function shape(raw) {
  const by = (rows) => rows.reduce((m, r) => ((m[r.sponsor_id] ||= []).push(r), m), {});
  const assets = by(raw.assets), startups = by(raw.startups), attendees = by(raw.attendees);
  const comments = by(raw.comments), documents = by(raw.documents), proposals = by(raw.proposals);
  const commitments = by(raw.commitments), activity = by(raw.activity);
  const sponsors = raw.sponsors.map((s) => {
    const sAssets = (assets[s.id] || []).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const sProposals = (proposals[s.id] || []).sort((a, b) => b.version - a.version);
    const sAttendees = (attendees[s.id] || []).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return {
      ...s,
      assets: sAssets,
      startups: (startups[s.id] || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
      attendees: sAttendees,
      comments: (comments[s.id] || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
      documents: (documents[s.id] || []).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)),
      proposals: sProposals,
      proposal: sProposals[0] || null,
      done: Object.fromEntries((commitments[s.id] || []).filter((c) => c.done).map((c) => [c.commitment_key, c.done_at])),
      activity: (activity[s.id] || []).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)),
      inscritos: sAttendees.length,
      ticketCap: ticketCapacity(s.tier),
      startupCap: startupCapacity(s.tier),
      pending: sAssets.filter((a) => a.status === 'pendiente'),
      pendingApprovals: sAssets.filter((a) => a.status === 'pendiente').length,
      daysInStage: daysSince(s.stage_changed_at),
      commitmentList: commitmentsForTier(s.tier),
    };
  }).sort((a, b) => b.value_cop - a.value_cop || a.name.localeCompare(b.name));
  return { ...raw, sponsors, byId: Object.fromEntries(sponsors.map((s) => [s.id, s])) };
}

// platformAdmin: la cuenta es admin de plataforma. impersonating: ademas esta dentro de una
// organizacion (tiene perfil temporal). otherOrg: ese perfil es de otra organizacion que la
// de la URL de esta pestaña (no se cargan datos).
const EMPTY = { loading: false, error: null, data: null, me: null, platformAdmin: false, impersonating: false, otherOrg: null };

export function StoreProvider({ session, children }) {
  const [state, setState] = useState({ ...EMPTY, loading: true });
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  const userId = session.user.id;
  const applyOrg = useApplyOrg();

  const notify = useCallback((text, kind = 'ok') => {
    clearTimeout(timer.current);
    setToast({ text, kind, id: Date.now() });
    timer.current = setTimeout(() => setToast(null), kind === 'error' ? 6000 : 3500);
  }, []);

  const load = useCallback(async () => {
    try {
      // Un admin de plataforma "viendo como equipo" tiene un perfil real y temporal -- esto
      // es lo unico que distingue esa sesion de un miembro de equipo de verdad, para poder
      // mostrarle un cartel con la opcion de salir.
      const [{ data: me, error: meErr }, { data: isAdmin }] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabase.rpc('is_platform_admin'),
      ]);
      if (meErr) throw meErr;
      const platformAdmin = Boolean(isAdmin);
      if (!me) { setState({ ...EMPTY, loading: false, platformAdmin }); return; }
      const team = me.kind === 'team';
      const [events, sponsors, profiles, assets, startups, attendees, comments, documents, proposals, commitments, activity, prospects, org] = await Promise.all([
        fetchAll('events'), fetchAll('sponsors'), fetchAll('profiles'), fetchAll('assets'), fetchAll('sponsored_startups'),
        fetchAll('attendees'), fetchAll('comments'), fetchAll('documents'), fetchAll('proposals'), fetchAll('commitment_status'),
        fetchAll('activity', (q) => q.order('created_at', { ascending: false })),
        team ? fetchAll('prospects') : Promise.resolve([]),
        // La marca sale de la organizacion del usuario, no de la URL por la que entro.
        // select('*'): trae tambien fuente, tamaño y logo de EventPlus (0016) sin romper si la
        // base todavia no tiene esas columnas.
        supabase.from('organizations').select('*')
          .eq('id', me.organization_id).maybeSingle().then(({ data: row }) => row),
      ]);
      // El admin de plataforma tiene UN solo perfil temporal: si desde otra pestaña entro a
      // otra organizacion, esta pestaña (abierta para la anterior) cargaria los datos de la
      // nueva bajo la URL y la marca viejas. En vez de eso, Gate le muestra un aviso.
      const urlSlug = slugFromPath();
      if (platformAdmin && org && urlSlug && urlSlug !== org.slug) {
        setState({ ...EMPTY, loading: false, me, platformAdmin, impersonating: true, otherOrg: org });
        return;
      }
      const data = shape({ events, sponsors, profiles, assets, startups, attendees, comments, documents, proposals, commitments, activity, prospects });
      data.event = events[0] || null;
      // Mismo tick que setState: la primera pantalla con datos ya sale con la marca correcta.
      applyOrg(org);
      setState({ ...EMPTY, loading: false, data, me, platformAdmin, impersonating: platformAdmin });
    } catch (error) {
      console.error(error);
      setState((s) => ({ ...s, loading: false, error }));
    }
  }, [userId, applyOrg]);

  useEffect(() => { load(); }, [load]);

  // Sin tiempo real en el demo: se recarga al volver a la pestana y cada 20 s si esta visible.
  useEffect(() => {
    const onFocus = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('focus', onFocus);
    const iv = setInterval(onFocus, 20000);
    return () => { document.removeEventListener('visibilitychange', onFocus); window.removeEventListener('focus', onFocus); clearInterval(iv); };
  }, [load]);

  // Ejecuta una accion, muestra el resultado y recarga. Devuelve true si salio bien.
  const run = useCallback(async (fn, okText) => {
    try {
      const res = await fn();
      if (res && res.error) throw res.error;
      if (okText) notify(okText);
      await load();
      return res?.data ?? true;
    } catch (err) {
      console.error(err);
      notify(humanError(err), 'error');
      return false;
    }
  }, [load, notify]);

  const value = useMemo(() => ({ ...state, isTeam: state.me?.kind === 'team', reload: load, run, notify, toast }), [state, load, run, notify, toast]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
