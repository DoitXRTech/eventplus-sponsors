import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase, configured, SUPABASE_URL, ORG_LOGOS_BUCKET } from './supabase.js';
import { isHex, isLight, onColor, readableText, readableOn, mutedOn, shadeOn, washOver, washBg, PAGE, CARD } from './color.js';
import { applyFont, DEFAULT_FONT, DEFAULT_FONT_SIZE } from './fonts.js';
import eventplusFavicon from '../assets/eventplus/favicon.svg';

// Identidad visual por organizacion. Antes de loguearse se resuelve por el primer segmento
// del path (ej. /acme-eventos/#/dashboard -> slug "acme-eventos"); despues del login manda
// la organizacion real del usuario (StoreProvider llama a applyOrg con su fila), aunque la
// URL diga otra cosa. Nunca decide permisos -- eso lo sigue haciendo RLS.
//
// Sin prefijo, o con un slug que no existe, no hay organizacion: name queda en null, la UI
// usa textos genericos ("tu compañía") y se ve como EventPlus (colores, fuente y logo).
// Ninguna organizacion es la de por defecto.
//
// La marca la cambia solo el admin de plataforma (panel de admin); el equipo la ve y sugiere
// cambios (Configuracion), ver supabase/migrations/0016_brand_admin_only.sql.
export const DEFAULT_COLORS = { colorPrimary: '#080808', colorAccent: '#33CA75' };

// Opacidad con la que se usan los dos colores de la organizacion como fondo (migracion 0020).
// 20 es la de EventPlus: sus botones y etiquetas llevan el color al 20 % con el texto en el
// mismo tono. 100 es el color lleno. La base acepta de 10 a 100; las pantallas ofrecen esta
// lista (mas el valor actual, si es otro).
export const DEFAULT_OPACITY = 20;
export const OPACITIES = [10, 15, 20, 30, 40, 50, 60, 80, 100];
export const opacityOf = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 10 && n <= 100 ? n : DEFAULT_OPACITY;
};

// El color principal como fondo (tarjeta destacada, avisos, tus mensajes del chat): mezclado
// con el fondo de la pagina del modo ('light' o 'dark') a esa opacidad, igual que el item
// activo de la sidebar (el verde de EventPlus al 20 % sobre la pagina). Asi una organizacion
// cuyo color es el verde de EventPlus lo ve igual en los dos lugares; sobre la tarjeta (mas
// clara en modo oscuro) quedaba otro verde. Tiene que distinguirse de la pagina y tambien de
// la tarjeta, porque los mensajes del chat van adentro de una. Es un color opaco y no un rgba
// a proposito: los avisos flotan sobre cualquier cosa y un fondo transparente dejaria ver lo
// de abajo. El texto encima es blanco u oscuro, el que mas contraste tenga con la mezcla.
export const inkWash = (ink, opacity, mode) => {
  const bg = washBg(PAGE[mode], ink, opacityOf(opacity) / 100, [CARD[mode]]);
  return { bg, fg: onColor(bg) };
};
// El acento como fondo (globitos con numeros, inicial): mezclado con la tarjeta, que es donde
// van, con el texto en el tono del acento, como las etiquetas de EventPlus, ajustado hasta que
// se lea (4.5:1).
export const accentWash = (accent, opacity, mode) => {
  const bg = washBg(CARD[mode], accent, opacityOf(opacity) / 100);
  return { bg, fg: readableOn(accent, bg) };
};

const DEFAULT = {
  name: null, slug: null, logoUrl: null, faviconUrl: null, ...DEFAULT_COLORS, colorOpacity: DEFAULT_OPACITY,
  fontFamily: DEFAULT_FONT, fontSize: DEFAULT_FONT_SIZE, showEventplusLogin: true, showEventplusPortal: true, showOrgLogo: true,
  showOrgName: true, showAppName: true,
};
const accentFavicon = (color) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="14" fill="${color}"/></svg>`)}`;

const Ctx = createContext(DEFAULT);
const ApplyCtx = createContext(() => {});
export const useTenant = () => useContext(Ctx);
// Lo que va escrito al lado del logo (login, panel y portal): el nombre de la organizacion
// arriba y "Patrocinios" abajo. El admin puede ocultar cada uno (0021 el nombre, para logos
// que ya lo traen escrito; 0022 "Patrocinios"): si falta el nombre, "Patrocinios" sube a la
// linea principal; si faltan los dos, no va nada. srLabel es el nombre para lectores de
// pantalla cuando no se ve. Ocultarlos no los saca de los textos ("tu contacto en ...") ni
// del titulo de la pestaña. Sin organizacion, dice "Patrocinios".
export const APP_NAME = 'Patrocinios';
export const useBrandText = () => {
  const { name, showOrgName, showAppName } = useContext(Ctx);
  const shownName = name && showOrgName ? name : null;
  const app = !name || showAppName ? APP_NAME : null;
  return { title: shownName || app, subtitle: shownName ? app : null, srLabel: shownName ? null : name };
};
export const useApplyOrg = () => useContext(ApplyCtx);

export const slugFromPath = () => window.location.pathname.split('/').filter(Boolean)[0] || null;

// El link de cada organizacion (/<slug>/) sale de su nombre: minusculas, sin tildes y con
// guiones en lugar de espacios y simbolos ("Café Norte" -> "cafe-norte"). No se elige a mano.
// Aca se usa para mostrar el link antes de guardar; el que decide es admin-console, que tiene
// la misma regla.
export const orgSlug = (name) => (name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-+|-+$/g, '');
export const orgLink = (slug) => `${window.location.origin}/${slug}/`;
export const orgAssetUrl = (path) => (path ? `${SUPABASE_URL}/storage/v1/object/public/${ORG_LOGOS_BUCKET}/${path}` : null);
const fromRow = (row) => ({
  name: row.name,
  slug: row.slug,
  logoUrl: orgAssetUrl(row.logo_path),
  faviconUrl: orgAssetUrl(row.favicon_path),
  colorPrimary: isHex(row.color_primary) ? row.color_primary.trim() : DEFAULT.colorPrimary,
  colorAccent: isHex(row.color_accent) ? row.color_accent.trim() : DEFAULT.colorAccent,
  // Sin la columna (base sin 0020) se usa la de EventPlus.
  colorOpacity: opacityOf(row.color_opacity ?? DEFAULT_OPACITY),
  fontFamily: row.font_family || DEFAULT_FONT,
  fontSize: row.font_size || DEFAULT_FONT_SIZE,
  // Si la columna todavia no existe (base sin la migracion 0016), se muestra EventPlus.
  showEventplusLogin: row.show_eventplus_login !== false,
  showEventplusPortal: row.show_eventplus_portal !== false,
  // Sin la columna (base sin 0019) se muestra, como hasta ahora.
  showOrgLogo: row.show_org_logo !== false,
  // Sin la columna (base sin 0021) se muestra, como hasta ahora.
  showOrgName: row.show_org_name !== false,
  // Sin la columna (base sin 0022) se muestra "Patrocinios", como hasta ahora.
  showAppName: row.show_app_name !== false,
});

// Variables CSS de marca (las usa src/index.css). Como fondo, los dos colores van mezclados
// (el principal con la pagina, el acento con la tarjeta) a la opacidad de la organizacion
// (inkWash / accentWash); el texto encima y la
// version "para leer" se calculan por contraste, para que un color claro (ej. celeste) no
// deje textos ilegibles. Como la mezcla depende del modo, casi todas van de a dos (-l en modo
// claro, -d en oscuro) y el modo elige en CSS. --tenant-accent queda lleno para los puntitos,
// que al 20 % casi no se verian (las barras de progreso van en los colores de EventPlus).
export function brandVars(ink, accent, opacity = DEFAULT_OPACITY) {
  const vars = {
    '--tenant-ink': ink,
    // 7:1 y no 4.5: es el color de titulos y nombres en toda la app. En oscuro van casi
    // blancos, como en EventPlus: un color de marca aclarado hasta 7:1 queda pastel y lavado.
    '--tenant-ink-text-l': readableText(ink, PAGE.light, 7),
    '--tenant-ink-text-d': '#F4F6F5',
    '--tenant-accent': accent,
    '--tenant-on-accent': onColor(accent),
    // El texto de acento (links e iconos sobre tarjetas) se mide sobre el lavado al 20 %
    // encima de la tarjeta: el caso mas dificil, y no depende de la opacidad elegida.
    '--tenant-accent-text-l': readableOn(accent, washOver(CARD.light, accent)),
    '--tenant-accent-text-d': readableOn(accent, washOver(CARD.dark, accent)),
  };
  for (const [m, mode] of [['l', 'light'], ['d', 'dark']]) {
    const inkBg = inkWash(ink, opacity, mode);
    vars[`--tenant-ink-bg-${m}`] = inkBg.bg;
    vars[`--tenant-on-ink-${m}`] = inkBg.fg;
    vars[`--tenant-on-ink-muted-${m}`] = mutedOn(inkBg.bg);
    vars[`--tenant-on-ink-line-${m}`] = isLight(inkBg.bg) ? 'rgba(8,8,8,.10)' : 'rgba(255,255,255,.10)';
    vars[`--tenant-on-ink-overlay-${m}`] = shadeOn(inkBg.bg, 0.14);
    // Acento sobre el color principal (el icono del aviso, que va sobre .ink-bg).
    vars[`--tenant-accent-on-ink-${m}`] = readableOn(accent, inkBg.bg);
    const accBg = accentWash(accent, opacity, mode);
    vars[`--tenant-accent-wash-${m}`] = accBg.bg;
    vars[`--tenant-on-accent-wash-${m}`] = accBg.fg;
  }
  return vars;
}
const same = (a, b) => Object.keys(DEFAULT).every((k) => a[k] === b[k]);

// Deja la URL apuntando a la organizacion del usuario (solo cambia el primer segmento,
// conserva hash y query) para que recargar o cerrar sesion muestre su marca y no la del
// link por el que entro.
function syncPathSlug(slug) {
  if (!slug || slugFromPath() === slug) return;
  const rest = window.location.pathname.split('/').filter(Boolean).slice(1);
  const path = `/${[slug, ...rest].join('/')}/`;
  window.history.replaceState(window.history.state, '', `${path}${window.location.search}${window.location.hash}`);
}

export function TenantProvider({ children }) {
  const [tenant, setTenant] = useState(DEFAULT);

  useEffect(() => {
    const slug = slugFromPath();
    if (!configured || !slug) return;
    let alive = true;
    supabase.from('organizations_public').select('*').eq('slug', slug).maybeSingle().then(({ data }) => {
      if (!alive || !data) return;
      setTenant((t) => (t.slug && t.slug !== slug ? t : fromRow(data)));
    });
    return () => { alive = false; };
  }, []);

  // La organizacion del usuario logueado pisa a la de la URL. Se llama en cada recarga
  // de datos: si nada cambio no re-renderiza; si cambio (otra org, o el admin aprobo una
  // sugerencia de marca) se actualiza sola.
  const applyOrg = useCallback((row) => {
    if (!row) return;
    const next = fromRow(row);
    setTenant((t) => (same(t, next) ? t : next));
    syncPathSlug(row.slug);
  }, []);

  useEffect(() => {
    const vars = brandVars(tenant.colorPrimary, tenant.colorAccent, tenant.colorOpacity);
    Object.entries(vars).forEach(([k, v]) => document.documentElement.style.setProperty(k, v));
  }, [tenant.colorPrimary, tenant.colorAccent, tenant.colorOpacity]);

  useEffect(() => { applyFont(tenant.fontFamily, tenant.fontSize); }, [tenant.fontFamily, tenant.fontSize]);

  // Favicon: el de la organizacion; si no tiene, el de EventPlus (el mismo del admin de
  // EventPlus, GreenAndWhiteIcon.svg), salvo que la organizacion vaya sin marca de EventPlus
  // (entonces un cuadrado de su color de acento).
  useEffect(() => {
    let link = document.querySelector("link[rel~='icon']");
    if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
    link.href = tenant.faviconUrl || (tenant.showEventplusPortal ? eventplusFavicon : accentFavicon(tenant.colorAccent));
  }, [tenant.faviconUrl, tenant.colorAccent, tenant.showEventplusPortal]);

  useEffect(() => {
    document.title = tenant.name ? `${tenant.name} Patrocinios` : 'Patrocinios · EventPlus';
  }, [tenant.name]);

  return (
    <ApplyCtx.Provider value={applyOrg}>
      <Ctx.Provider value={tenant}>{children}</Ctx.Provider>
    </ApplyCtx.Provider>
  );
}
