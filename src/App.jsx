import React, { useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard, Users, ClipboardCheck, ExternalLink, Settings, Search, Plus, Layers, LogOut, Menu, X, Loader2, AlertCircle, ArrowLeft,
} from 'lucide-react';
import { supabase, configured, authProviders } from './lib/supabase.js';
import { StoreProvider, useStore, leaveOrg } from './lib/store.jsx';
import { TenantProvider, useTenant, useBrandText } from './lib/tenant.jsx';
import { stripDiacritics } from './lib/catalog.js';
import { Button, Input, SponsorLogo, Toast, EventplusLogo, ThemeToggle, BrandMark, LoadingScreen } from './ui.jsx';
import Dashboard from './views/Dashboard.jsx';
import PipelineKanban from './views/Pipeline.jsx';
import SponsorsList from './views/SponsorsList.jsx';
import SponsorDetail from './views/SponsorDetail.jsx';
import ApprovalsView from './views/Approvals.jsx';
import ClientPortal from './views/Portal.jsx';
import SettingsView from './views/Settings.jsx';
import NewSponsorModal from './views/NewSponsor.jsx';
import AdminConsole from './views/Admin.jsx';

/* ---------- Navegacion por hash (#/sponsor/<id>) para que recargar no pierda la vista ---------- */
const parseHash = () => {
  const [name = 'dashboard', id, tab] = window.location.hash.replace(/^#\/?/, '').split('/');
  return { name: name || 'dashboard', id, tab };
};
function useHashView() {
  const [view, setViewState] = useState(parseHash);
  useEffect(() => {
    const on = () => setViewState(parseHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const setView = (v, { keepScroll = false } = {}) => {
    window.location.hash = `/${v.name}${v.id ? `/${v.id}` : ''}${v.id && v.tab ? `/${v.tab}` : ''}`;
    if (!keepScroll) window.scrollTo(0, 0);
  };
  return [view, setView];
}

/* ---------- Login ---------- */
// Error con el que vuelve Google (?error_code=...&error_description=..., repetido en el #).
// Login lo lee al montarse y despues lo limpia de la URL, para que no quede ni se tome como
// una vista. Cuando el Login se muestra, supabase-js ya termino de leer la URL.
const oauthParam = (k) => new URLSearchParams(window.location.search).get(k)
  || new URLSearchParams(window.location.hash.replace(/^#\/?/, '')).get(k);
const hasOauthError = () => ['error', 'error_code', 'error_description'].some((k) => oauthParam(k));
// '' sin error, 'sin_cuenta' si no hay cuenta con ese email (registro abierto apagado: las
// cuentas se crean desde la app) y 'google' para cualquier otro error.
function oauthErrorFromUrl() {
  if (!hasOauthError()) return '';
  if (oauthParam('error_code') === 'signup_disabled' || /signups? not allowed/i.test(oauthParam('error_description') || '')) return 'sin_cuenta';
  return 'google';
}

// Logo "G" de Google: sus reglas de marca piden los colores originales, por eso van fijos.
const GoogleLogo = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

// Con organizacion: su logo y nombre arriba y, si el admin lo deja activado, "by EventPlus"
// abajo. Sin organizacion (raiz, admin de plataforma): la marca es EventPlus.
function Login() {
  const { name, showEventplusLogin } = useTenant();
  const brand = useBrandText();
  const contact = name ? `tu contacto en ${name}` : 'quien te dio la cuenta';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // El mensaje se arma al mostrarlo: el nombre de la organizacion puede llegar despues.
  const [oauthError, setOauthError] = useState(oauthErrorFromUrl);
  const shownError = error || {
    sin_cuenta: `No hay una cuenta con ese email de Google. Pídele a ${contact} que te dé acceso con ese email, o entra con otra cuenta.`,
    google: 'No se pudo entrar con Google. Intenta de nuevo.',
  }[oauthError] || '';
  const [hasGoogle, setHasGoogle] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  useEffect(() => {
    if (hasOauthError()) window.history.replaceState(null, '', window.location.pathname);
    let alive = true;
    authProviders().then((p) => { if (alive) setHasGoogle(Boolean(p.google)); });
    return () => { alive = false; };
  }, []);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(''); setOauthError('');
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (err) setError(/invalid/i.test(err.message) ? 'Email o clave incorrectos.' : 'No se pudo entrar. Intenta de nuevo.');
  };
  // Entra solo si ya hay una cuenta con ese email (Supabase la vincula a Google). Vuelve a la
  // misma organizacion (el path), sin la vista del #. select_account deja elegir la cuenta de
  // Google cada vez, por si la persona tiene varias.
  const google = async () => {
    setGoogleBusy(true); setError(''); setOauthError('');
    const { error: err } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}${window.location.pathname}`, queryParams: { prompt: 'select_account' } },
    });
    if (err) { setGoogleBusy(false); setError('No se pudo abrir Google. Intenta de nuevo.'); }
  };
  return (
    <div className="min-h-dvh flex flex-col items-center justify-center gap-5 p-4 font-body app-bg relative">
      <div className="absolute top-4 right-4"><ThemeToggle /></div>
      <form onSubmit={submit} className="w-full max-w-sm bg-white rounded-3xl border cream-border p-6 sm:p-8 space-y-4">
        {name ? (
          <div className="flex items-center gap-2.5">
            <BrandMark size={40} />
            <div className="min-w-0">
              {brand.title && <div className="font-display text-xl leading-tight ink truncate">{brand.title}</div>}
              {brand.subtitle && <div className="text-[0.8125rem] text-stone-500">{brand.subtitle}</div>}
              {brand.srLabel && <span className="sr-only">{brand.srLabel}</span>}
            </div>
          </div>
        ) : (
          <div className="flex items-end gap-2">
            <EventplusLogo className="h-6" />
            <span className="text-[0.8125rem] text-stone-500 leading-none pb-0.5">Patrocinios</span>
          </div>
        )}
        <div>
          <h1 className="font-display text-2xl ink">Inicia sesión</h1>
          <p className="text-sm text-stone-600 mt-1">
            {hasGoogle ? 'Entra con Google o con el email y la clave' : 'Usa el email y la clave'} que te dio {name || 'tu compañía'}.
          </p>
        </div>
        {hasGoogle && (
          <>
            <button type="button" onClick={google} disabled={googleBusy}
              className="w-full btn-secondary rounded-md min-h-[40px] max-sm:min-h-[44px] text-sm font-semibold inline-flex items-center justify-center gap-2.5 disabled:opacity-60">
              {googleBusy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <GoogleLogo />} Continuar con Google
            </button>
            <div className="flex items-center gap-3 text-xs text-stone-500">
              <span className="h-px flex-1 bg-current opacity-30" aria-hidden="true" /> o con tu email <span className="h-px flex-1 bg-current opacity-30" aria-hidden="true" />
            </div>
          </>
        )}
        <Input label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input label="Clave" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        {shownError && <div role="alert" className="text-sm danger-text flex items-start gap-1.5"><AlertCircle size={14} className="shrink-0 mt-0.5" aria-hidden="true" /> {shownError}</div>}
        <button type="submit" disabled={busy} className="w-full ep-wash rounded-md min-h-[40px] max-sm:min-h-[44px] text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
          {busy && <Loader2 size={14} className="animate-spin" />} Entrar
        </button>
        <p className="text-xs text-stone-500">¿No tienes acceso? Escríbele a {contact}.</p>
      </form>
      {name && showEventplusLogin && <ByEventplus />}
    </div>
  );
}

// "by EventPlus" con el logo: este es un modulo de EventPlus.
const ByEventplus = ({ className = '' }) => (
  <a href="https://www.eventplus.app/" target="_blank" rel="noreferrer" className={`inline-flex items-center gap-2 text-xs text-stone-500 hover:text-stone-700 rounded-md px-1 ${className}`}>
    by <EventplusLogo className="h-4" />
  </a>
);

const Centered = ({ children }) => (
  <div className="min-h-dvh flex items-center justify-center p-6 font-body text-center app-bg">
    <div className="max-w-md space-y-3">{children}</div>
  </div>
);

// Nombre de la organizacion con su logo (o la inicial sobre su color de acento) y "Patrocinios".
// Lo que el admin oculto no se ve (useBrandText); si no queda nada a la vista, el nombre va
// solo para lectores de pantalla.
function OrgBlock({ size = 32, muted = 'text-stone-500' }) {
  const { showOrgLogo } = useTenant();
  const brand = useBrandText();
  if (!showOrgLogo && !brand.title) return brand.srLabel ? <span className="sr-only">{brand.srLabel}</span> : null;
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <BrandMark size={size} />
      <div className="flex-1 min-w-0">
        {brand.title && <div className="font-display text-[0.9375rem] leading-tight truncate">{brand.title}</div>}
        {brand.subtitle && <div className={`text-xs ${muted}`}>{brand.subtitle}</div>}
        {brand.srLabel && <span className="sr-only">{brand.srLabel}</span>}
      </div>
    </div>
  );
}

/* ---------- Sidebar (fijo en escritorio, cajon en movil) ---------- */
// Como EventPlus: la sidebar sigue el modo claro u oscuro (no el color de la organizacion, que
// con un color claro dejaba mal el logo de EventPlus), con un panel interior. Arriba el logo
// de EventPlus y, abajo (sobre la persona), el de la organizacion. Si el admin apago el logo
// de EventPlus para esta organizacion, arriba va directo el de la organizacion.
function Sidebar({ view, setView, open, onClose }) {
  const { data, me } = useStore();
  const { showEventplusPortal } = useTenant();
  const pending = data.sponsors.reduce((n, s) => n + s.pendingApprovals, 0);
  const items = [
    { key: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
    { key: 'pipeline', label: 'Pipeline', Icon: Layers },
    { key: 'sponsors', label: 'Patrocinadores', Icon: Users },
    { key: 'approvals', label: 'Aprobaciones', Icon: ClipboardCheck, badge: pending || null },
    { key: 'portal', label: 'Portal del cliente', Icon: ExternalLink },
  ];
  const go = (name) => { setView({ name }); onClose(); };
  return (
    <>
      {open && <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={onClose} />}
      <aside className={`w-64 lg:w-60 app-bg flex flex-col h-dvh fixed lg:sticky top-0 left-0 z-50 lg:z-auto transition-transform p-2.5
        ${open ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0`}>
        <div className="flex-1 flex flex-col min-h-0 rounded-xl bg-white border cream-border text-stone-900 overflow-hidden">
          <div className="px-4 pt-5 pb-4 flex items-center gap-2 min-h-[64px]">
            <div className="flex-1 min-w-0">
              {showEventplusPortal
                ? <EventplusLogo className="h-[22px]" />
                : <OrgBlock size={32} />}
            </div>
            <button className="lg:hidden side-item rounded-md p-1" onClick={onClose} aria-label="Cerrar menú"><X size={18} /></button>
          </div>
          <nav className="flex-1 px-2.5 pb-4 space-y-1 overflow-y-auto scrollbar-thin">
            {items.map(({ key, label, Icon, badge }) => (
              <button key={key} onClick={() => go(key)}
                className={`w-full flex items-center gap-2.5 px-3 min-h-[36px] rounded-md text-[0.8125rem] transition-colors
                  ${view.name === key || (key === 'sponsors' && view.name === 'sponsor') ? 'side-active font-medium' : 'side-item'}`}>
                <Icon size={15} strokeWidth={1.9} />
                <span className="flex-1 text-left">{label}</span>
                {badge && <span className="text-xs accent-wash px-1.5 rounded font-semibold min-w-[20px] text-center">{badge}</span>}
              </button>
            ))}
            <div className="h-px my-3 mx-1 cream-border border-t" />
            <button onClick={() => go('settings')}
              className={`w-full flex items-center gap-2.5 px-3 min-h-[36px] rounded-md text-[0.8125rem] ${view.name === 'settings' ? 'side-active font-medium' : 'side-item'}`}>
              <Settings size={15} strokeWidth={1.9} /><span>Configuración</span>
            </button>
          </nav>
          {showEventplusPortal && <div className="px-4 pb-3"><OrgBlock size={32} /></div>}
          <div className="border-t cream-border p-2.5">
            <div className="flex items-center gap-2.5 px-1.5 py-1">
              <div className="w-8 h-8 rounded-full accent-wash flex items-center justify-center text-xs font-semibold flex-shrink-0">
                {me.full_name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[0.8125rem] font-medium truncate">{me.full_name}</div>
                <div className="text-xs text-stone-500 truncate">{me.title}</div>
              </div>
              <button onClick={() => supabase.auth.signOut()} title="Salir" aria-label="Salir"
                className="w-8 h-8 rounded-md side-item inline-flex items-center justify-center flex-shrink-0"><LogOut size={16} /></button>
            </div>
            <div className="flex items-center justify-between gap-2 px-1.5 pt-2">
              <span className="text-xs text-stone-500">Modo oscuro</span>
              <ThemeToggle />
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}

/* ---------- Topbar con busqueda real de patrocinadores ---------- */
function Topbar({ title, subtitle, actions, setView, onMenu }) {
  const { data } = useStore();
  const [q, setQ] = useState('');
  const results = useMemo(() => {
    const n = stripDiacritics(q.trim());
    if (!n) return [];
    return data.sponsors.filter((s) => [s.name, s.contact_name, s.sector, s.tier].some((f) => stripDiacritics(f).includes(n))).slice(0, 6);
  }, [q, data.sponsors]);
  return (
    <header className="topbar backdrop-blur sticky top-0 z-30 border-b cream-border">
      <div className="px-4 sm:px-8 py-4 sm:py-5 flex flex-wrap items-center gap-3 sm:gap-6">
        <button className="lg:hidden -ml-1 p-1.5 rounded-md hover:bg-stone-100" onClick={onMenu} aria-label="Abrir menú"><Menu size={20} /></button>
        <div className="flex-1 min-w-0">
          <h1 className="font-display text-xl sm:text-2xl ink leading-tight">{title}</h1>
          {subtitle && <div className="text-sm text-stone-600 mt-1">{subtitle}</div>}
        </div>
        <div className="flex items-center gap-3 w-full md:w-auto">
          <div className="relative flex-1 md:flex-none">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar patrocinador, contacto…" aria-label="Buscar"
              onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) { setView({ name: 'sponsor', id: results[0].id }); setQ(''); } if (e.key === 'Escape') setQ(''); }}
              className="field pl-9 pr-4 min-h-[36px] py-1.5 rounded-md text-sm w-full md:w-72 outline-none transition-colors" />
            {q.trim() && (
              <div className="absolute right-0 left-0 mt-2 bg-white border cream-border rounded-md shadow-2xl overflow-hidden z-40">
                {results.length === 0 && <div className="px-4 py-3 text-sm text-stone-500">Sin resultados</div>}
                {results.map((s) => (
                  <button key={s.id} onClick={() => { setView({ name: 'sponsor', id: s.id }); setQ(''); }}
                    className="w-full text-left px-3 py-2 hover:bg-stone-50 flex items-center gap-2.5">
                    <SponsorLogo sponsor={s} size="sm" />
                    <div className="min-w-0">
                      <div className="text-sm ink truncate">{s.name}</div>
                      <div className="text-xs text-stone-500 truncate">{s.contact_name} · {s.tier}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
          {actions}
        </div>
      </div>
    </header>
  );
}

/* ---------- Cartel para el admin de plataforma que esta "viendo como equipo" ---------- */
// Solo lo ve el admin de plataforma que entro desde el panel de organizaciones. Un admin
// esta dentro de UNA organizacion a la vez y en la misma pestaña: para abrir otra, sale por
// aca y vuelve al panel (en la raiz, sin organizacion en el path).
function ImpersonationBanner() {
  const { me, notify } = useStore();
  const { name } = useTenant();
  const [busy, setBusy] = useState(false);
  const exit = async () => {
    setBusy(true);
    const error = await leaveOrg(me.id);
    if (error) { setBusy(false); notify('No se pudo salir de la organización. Intenta de nuevo.', 'error'); return; }
    window.location.assign('/');
  };
  return (
    <div className="warn-surface text-stone-900 border-b px-4 sm:px-8 py-2 text-xs flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
      <span>Estás dentro de <b>{name || 'esta organización'}</b> como admin de plataforma. Lo que hagas queda a nombre de &quot;Admin de plataforma&quot;.</span>
      <button onClick={exit} disabled={busy} className="inline-flex items-center gap-1.5 font-medium underline flex-shrink-0 disabled:opacity-60">
        {busy ? <Loader2 size={12} className="animate-spin" /> : <ArrowLeft size={12} />} Salir y volver al panel
      </button>
    </div>
  );
}

/* ---------- Shell del equipo ---------- */
function TeamApp() {
  const { data, impersonating } = useStore();
  const { name } = useTenant();
  const [view, setView] = useHashView();
  const [menu, setMenu] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const ev = data.event;

  if (view.name === 'portal') {
    const id = view.id && data.byId[view.id] ? view.id : data.sponsors[0]?.id;
    return <>{impersonating && <ImpersonationBanner />}<ClientPortal id={id} preview setView={setView} /></>;
  }
  const fmtRange = ev ? `${new Date(`${ev.start_date}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric' })} y ${new Date(`${ev.end_date}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }).replace('.', '')} · ${ev.city}` : '';
  const titles = {
    dashboard: { title: 'Dashboard', sub: `${ev?.name || 'Evento'} · ${data.sponsors.length} patrocinadores confirmados · ${fmtRange}` },
    pipeline: { title: 'Pipeline', sub: 'En qué etapa va cada patrocinador confirmado' },
    sponsors: { title: 'Patrocinadores', sub: 'Todos los patrocinadores y su estado actual' },
    approvals: { title: 'Aprobaciones', sub: 'Piezas esperando la aprobación del cliente y cambios pedidos' },
    settings: { title: 'Configuración', sub: 'Evento, equipo, marca y tu clave' },
  };
  const t = titles[view.name];
  const newBtn = ['sponsors', 'pipeline'].includes(view.name) && (
    <Button kind="primary" size="sm" Icon={Plus} onClick={() => setNewOpen(true)} className="flex-shrink-0">Nuevo patrocinador</Button>
  );
  return (
    <div className="flex min-h-dvh font-body app-bg">
      <Sidebar view={view} setView={setView} open={menu} onClose={() => setMenu(false)} />
      <div className="flex-1 min-w-0">
        {impersonating && <ImpersonationBanner />}
        {t
          ? <Topbar title={t.title} subtitle={t.sub} actions={newBtn} setView={setView} onMenu={() => setMenu(true)} />
          : (
            <div className="lg:hidden topbar backdrop-blur border-b cream-border px-4 py-3 flex items-center gap-2 sticky top-0 z-30">
              <button className="p-1.5 -ml-1 rounded-md hover:bg-stone-100" onClick={() => setMenu(true)} aria-label="Abrir menú"><Menu size={20} /></button>
              <span className="font-display ink">{name ? `${name} Patrocinios` : 'Patrocinios'}</span>
            </div>
          )}
        {view.name === 'dashboard' && <Dashboard setView={setView} />}
        {view.name === 'pipeline' && <PipelineKanban setView={setView} />}
        {view.name === 'sponsors' && <SponsorsList setView={setView} />}
        {view.name === 'sponsor' && <SponsorDetail key={view.id} id={view.id} tab={view.tab} setView={setView} />}
        {view.name === 'approvals' && <ApprovalsView setView={setView} />}
        {view.name === 'settings' && <SettingsView />}
        {!t && view.name !== 'sponsor' && <Dashboard setView={setView} />}
      </div>
      {newOpen && <NewSponsorModal onClose={() => setNewOpen(false)} onCreated={(id) => { setNewOpen(false); setView({ name: 'sponsor', id }); }} />}
    </div>
  );
}

function Gate({ email }) {
  const { loading, error, data, me, isTeam, reload, platformAdmin, otherOrg } = useStore();
  const { name } = useTenant();
  const contact = name ? `tu contacto en ${name}` : 'quien te dio la cuenta';
  const toPanel = () => window.location.assign('/');
  if (loading) return <LoadingScreen />;
  if (error) return (
    <Centered>
      <h1 className="font-display text-2xl ink">No se pudieron cargar los datos</h1>
      <p className="text-sm text-stone-600">Revisa tu conexión a internet e intenta de nuevo.</p>
      <div className="flex justify-center gap-2"><Button kind="primary" onClick={reload}>Reintentar</Button><Button onClick={() => supabase.auth.signOut()}>Salir</Button></div>
    </Centered>
  );
  // Admin de plataforma en una pestaña de organizacion que ya no corresponde: salio (abrir el
  // panel lo saca, quizas desde otra pestaña) o despues entro a otra. Nunca se mezclan datos.
  if (platformAdmin && !me) return (
    <Centered>
      <h1 className="font-display text-2xl ink">Ya no estás dentro de esta organización</h1>
      <p className="text-sm text-stone-600">Saliste de la organización: abrir el panel de admin, también en otra pestaña, te saca de la organización en la que estabas. Para volver a entrar, hazlo desde el panel.</p>
      <Button kind="primary" Icon={ArrowLeft} onClick={toPanel}>Ir al panel de organizaciones</Button>
    </Centered>
  );
  if (otherOrg) return (
    <Centered>
      <h1 className="font-display text-2xl ink">Esta pestaña quedó desactualizada</h1>
      <p className="text-sm text-stone-600">Ahora estás dentro de <b>{otherOrg.name}</b>. Como admin de plataforma puedes estar dentro de una sola organización a la vez.</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button kind="primary" onClick={() => window.location.assign(`/${otherOrg.slug}/`)}>Ir a {otherOrg.name}</Button>
        <Button Icon={ArrowLeft} onClick={toPanel}>Ir al panel</Button>
      </div>
    </Centered>
  );
  if (!me) return (
    <Centered>
      <h1 className="font-display text-2xl ink">Tu cuenta todavía no tiene acceso</h1>
      {/* Muestra el email: con Google es facil entrar con otra cuenta que la que tiene acceso. */}
      <p className="text-sm text-stone-600">Entraste como <b className="break-all">{email}</b> y esa cuenta todavía no tiene acceso. Escríbele a {contact} para activarla, o sal y entra con otra cuenta.</p>
      <Button onClick={() => supabase.auth.signOut()}>Salir</Button>
    </Centered>
  );
  if (isTeam) return <TeamApp />;
  const sponsor = data.byId[me.sponsor_id];
  if (!sponsor) return (
    <Centered>
      <h1 className="font-display text-2xl ink">No encontramos tu patrocinio</h1>
      <p className="text-sm text-stone-600">Escríbele a {contact} para revisarlo.</p>
      <Button onClick={() => supabase.auth.signOut()}>Salir</Button>
    </Centered>
  );
  return <ClientPortal id={sponsor.id} />;
}

export default function App() {
  const [session, setSession] = useState(undefined);
  // undefined: todavía no se sabe. 'admin': panel de admin de plataforma. 'app': equipo,
  // patrocinador, o un admin "viendo como equipo" una organización puntual.
  //
  // Esto se decide por la URL de ESTA pestaña, no por la cuenta: un admin de plataforma
  // que entra a /acme/... siempre ve el equipo de Acme ahí, y a / siempre ve su panel de
  // admin -- aunque las dos pestañas compartan el mismo login y recarguen. Si dependiera
  // solo de si la cuenta "tiene o no perfil" (algo compartido entre todas sus pestañas), la
  // pestaña de admin se volvía equipo apenas el admin entraba a cualquier organización.
  const [mode, setMode] = useState(undefined);
  useEffect(() => {
    if (!configured) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) { setMode(undefined); return; }
    const hasOrgInPath = window.location.pathname.split('/').filter(Boolean).length > 0;
    if (hasOrgInPath) { setMode('app'); return; }
    let alive = true;
    supabase.rpc('is_platform_admin').then(({ data: isAdmin }) => { if (alive) setMode(isAdmin ? 'admin' : 'app'); });
    return () => { alive = false; };
  }, [session]);

  if (!configured) return (
    <Centered>
      <h1 className="font-display text-2xl ink">Falta configurar Supabase</h1>
      <p className="text-sm text-stone-600">Define VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY (ver README) y vuelve a compilar.</p>
    </Centered>
  );
  return (
    <TenantProvider>
      {(() => {
        if (session === undefined) return <LoadingScreen />;
        if (!session) return <Login />;
        if (mode === undefined) return <LoadingScreen />;
        if (mode === 'admin') return <AdminConsole email={session.user.email} userId={session.user.id} />;
        return (
          <StoreProvider key={session.user.id} session={session}>
            <Gate email={session.user.email} />
            <Toast />
          </StoreProvider>
        );
      })()}
    </TenantProvider>
  );
}
