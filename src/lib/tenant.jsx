import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase, configured, SUPABASE_URL, ORG_LOGOS_BUCKET } from './supabase.js';
import { isHex, isLight, onColor, readableText, readableOn, mutedOn, shadeOn, washOver, PAGE, CARD } from './color.js';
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
const DEFAULT = {
  name: null, slug: null, logoUrl: null, faviconUrl: null, ...DEFAULT_COLORS,
  fontFamily: DEFAULT_FONT, fontSize: DEFAULT_FONT_SIZE, showEventplusLogin: true, showEventplusPortal: true, showOrgLogo: true,
};
const accentFavicon = (color) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="14" fill="${color}"/></svg>`)}`;

const Ctx = createContext(DEFAULT);
const ApplyCtx = createContext(() => {});
export const useTenant = () => useContext(Ctx);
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
  fontFamily: row.font_family || DEFAULT_FONT,
  fontSize: row.font_size || DEFAULT_FONT_SIZE,
  // Si la columna todavia no existe (base sin la migracion 0016), se muestra EventPlus.
  showEventplusLogin: row.show_eventplus_login !== false,
  showEventplusPortal: row.show_eventplus_portal !== false,
  // Sin la columna (base sin 0019) se muestra, como hasta ahora.
  showOrgLogo: row.show_org_logo !== false,
});

// Variables CSS de marca (las usa src/index.css). Los colores elegidos se usan tal cual como
// fondo; el texto encima y la version "para leer" se calculan por contraste, para que un
// color claro (ej. celeste) no deje textos ilegibles. Las versiones para leer van de a dos
// (-l sobre fondo claro, -d sobre fondo oscuro): el modo claro u oscuro elige en CSS.
export function brandVars(ink, accent) {
  const inkLight = isLight(ink);
  return {
    '--tenant-ink': ink,
    // 7:1 y no 4.5: es el color de titulos y nombres en toda la app. En oscuro van casi
    // blancos, como en EventPlus: un color de marca aclarado hasta 7:1 queda pastel y lavado.
    '--tenant-ink-text-l': readableText(ink, PAGE.light, 7),
    '--tenant-ink-text-d': '#F4F6F5',
    '--tenant-on-ink': onColor(ink),
    '--tenant-on-ink-muted': mutedOn(ink),
    '--tenant-on-ink-line': inkLight ? 'rgba(8,8,8,.10)' : 'rgba(255,255,255,.10)',
    '--tenant-on-ink-overlay': shadeOn(ink, 0.14),
    '--tenant-accent': accent,
    '--tenant-on-accent': onColor(accent),
    // El texto de acento se mide sobre el lavado encima de la tarjeta: el caso mas dificil.
    '--tenant-accent-text-l': readableOn(accent, washOver(CARD.light, accent)),
    '--tenant-accent-text-d': readableOn(accent, washOver(CARD.dark, accent)),
    // Acento sobre el color principal (el icono del aviso, que va sobre .ink-bg).
    '--tenant-accent-on-ink': readableOn(accent, ink),
  };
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
    const vars = brandVars(tenant.colorPrimary, tenant.colorAccent);
    Object.entries(vars).forEach(([k, v]) => document.documentElement.style.setProperty(k, v));
  }, [tenant.colorPrimary, tenant.colorAccent]);

  useEffect(() => { applyFont(tenant.fontFamily, tenant.fontSize); }, [tenant.fontFamily, tenant.fontSize]);

  // Favicon: el de la organizacion; si no tiene, el de EventPlus, salvo que la organizacion
  // vaya sin marca de EventPlus (entonces un cuadrado de su color de acento).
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
