import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LogOut, AlertCircle, CheckCircle2, Pencil, LogIn, Check, X, ChevronDown } from 'lucide-react';
import { supabase, SUPABASE_URL, ORG_LOGOS_BUCKET } from '../lib/supabase.js';
import { humanEdgeError, humanError, invokeEdge, leaveOrg, fmtDate } from '../lib/store.jsx';
import { DEFAULT_COLORS, DEFAULT_OPACITY, orgSlug, orgLink, accentWash } from '../lib/tenant.jsx';
import { useTheme } from '../lib/theme.js';
import { Card, Button, Input, FileButton, IconButton, useBusy, CredentialsModal, ColorField, EventplusLogo, ThemeToggle, Pill, Textarea, CopyRow, Spinner } from '../ui.jsx';
import { DEFAULT_FONT, DEFAULT_FONT_SIZE } from '../lib/fonts.js';
import { BrandChangeList, FontSelect, FontSizeSelect, FontSample, OpacitySelect, OPACITY_HELP } from './brand.jsx';
import { isHex } from '../lib/color.js';
import ChangePasswordCard from './ChangePassword.jsx';

// Panel del admin de plataforma: no pertenece a ninguna organizacion (no tiene fila en
// profiles), asi que vive fuera de StoreProvider/Gate. Las dos acciones (crear organizacion,
// sumar otro admin) pegan a la Edge Function admin-console -- nunca directo a auth.users,
// porque eso necesita la service_role key, que no puede llegar al navegador.

function Banner({ banner }) {
  if (!banner) return null;
  const err = banner.kind === 'error';
  return (
    <div className={`px-4 py-3 rounded-xl text-sm flex items-start gap-2.5 ${err ? 'border danger-surface text-stone-900' : 'tone-ok'}`}>
      {err ? <AlertCircle size={16} className="mt-0.5 flex-shrink-0" /> : <CheckCircle2 size={16} className="mt-0.5 flex-shrink-0" />}
      <div className="whitespace-pre-line">{banner.text}</div>
    </div>
  );
}

// Sin logo, la inicial sobre el acento de esa organizacion lavado a su opacidad, como se ve
// en su panel (accentWash: no son las variables de la marca actual, que es la de EventPlus).
function OrgLogo({ org, opacity }) {
  const mode = useTheme();
  const accent = isHex(org.color_accent) ? org.color_accent : DEFAULT_COLORS.colorAccent;
  if (org.logo_path) return <img src={`${SUPABASE_URL}/storage/v1/object/public/${ORG_LOGOS_BUCKET}/${org.logo_path}`} alt={org.name} className="w-10 h-10 rounded-lg object-contain border cream-border bg-[#fff] flex-shrink-0" />;
  const wash = accentWash(accent, opacity ?? org.color_opacity ?? DEFAULT_OPACITY, mode);
  return (
    <div className="w-10 h-10 rounded-lg flex items-center justify-center font-display flex-shrink-0" style={{ background: wash.bg, color: wash.fg }}>
      {org.name[0]}
    </div>
  );
}

// El link de la organizacion abre su login con su marca. Sale del nombre (orgSlug), no se
// edita: aca solo se muestra listo para copiar. Si al editar cambia el nombre, cambia el link
// y los que ya se mandaron dejan de mostrar la marca.
function OrgLink({ slug, previous, note }) {
  if (!slug) return <p className="text-xs text-stone-500">El link de la organización se arma con su nombre.</p>;
  return (
    <div>
      <CopyRow label="Link de la organización" value={orgLink(slug)} />
      {note
        ? <p className={`text-xs mt-1 leading-snug ${note.kind === 'error' ? 'danger-text' : 'warn-text'}`}>{note.text}</p>
        : previous && previous !== slug && (
          <p className="text-xs warn-text mt-1 leading-snug">Al cambiar el nombre cambia el link: el anterior ({orgLink(previous)}) va a dejar de mostrar la marca.</p>
        )}
    </div>
  );
}
const NAME_CLASH = { kind: 'error', text: 'Ya hay otra organización con ese link. Usa otro nombre.' };

const fileToBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1]);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

function FaviconPreview({ url, name }) {
  if (url) return <img src={url} alt={`Favicon de ${name}`} className="w-6 h-6 rounded border cream-border bg-[#fff] flex-shrink-0" />;
  return <div className="w-6 h-6 rounded border cream-border bg-stone-100 flex-shrink-0" />;
}

function OrgEditForm({ org, orgs, onCancel, onSaved }) {
  const [f, setF] = useState({
    name: org.name, color_primary: org.color_primary || DEFAULT_COLORS.colorPrimary, color_accent: org.color_accent || DEFAULT_COLORS.colorAccent,
    font_family: org.font_family || DEFAULT_FONT, font_size: org.font_size || DEFAULT_FONT_SIZE,
    color_opacity: org.color_opacity ?? DEFAULT_OPACITY,
    show_eventplus_login: org.show_eventplus_login !== false, show_eventplus_portal: org.show_eventplus_portal !== false,
    show_org_logo: org.show_org_logo !== false, show_org_name: org.show_org_name !== false, show_app_name: org.show_app_name !== false,
  });
  const [logoPath, setLogoPath] = useState(org.logo_path);
  const [faviconPath, setFaviconPath] = useState(org.favicon_path);
  const [busy, wrap] = useBusy();
  const [logoBusy, wrapLogo] = useBusy();
  const [faviconBusy, wrapFavicon] = useBusy();
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : k === 'font_size' || k === 'color_opacity' ? Number(e.target.value) : e.target.value });

  // Mismo criterio que admin-console: el link solo cambia si cambia el nombre.
  const name = f.name.trim();
  const slug = name === org.name ? org.slug : orgSlug(name);
  const clash = slug !== org.slug && orgs.some((o) => o.id !== org.id && o.slug === slug);

  const save = wrap(async () => {
    setError('');
    if (!name) { setError('El nombre no puede quedar vacío.'); return; }
    if (!slug) { setError('El nombre tiene que tener al menos una letra o un número.'); return; }
    if (clash) { setError(NAME_CLASH.text); return; }
    if (!isHex(f.color_primary) || !isHex(f.color_accent)) { setError('Los colores tienen que ser hexadecimales (por ejemplo #33CA75).'); return; }
    // admin-console arma el slug por su cuenta; se manda igual para que el panel siga andando
    // con la version anterior de la funcion, que todavia lo pedia.
    const { error: err } = await invokeEdge('admin-console', { action: 'update_org', id: org.id, ...f, name, slug });
    if (err) { setError(humanEdgeError(err)); return; }
    onSaved();
  });

  const uploadAsset = (action, onPath) => async (file) => {
    setError('');
    // org-logos solo acepta imagenes de hasta 5 MB (0018): se avisa antes de subir.
    if (!file.type.startsWith('image/')) { setError('Sube una imagen (PNG, SVG, JPG o ICO).'); return; }
    if (file.size > 5 * 1024 * 1024) { setError('El archivo pesa más de 5 MB.'); return; }
    const dataBase64 = await fileToBase64(file);
    const { data, error: err } = await invokeEdge('admin-console', { action, id: org.id, filename: file.name, contentType: file.type, dataBase64 });
    if (err) { setError(humanEdgeError(err)); return; }
    onPath(action === 'upload_org_logo' ? data.organization.logo_path : data.organization.favicon_path);
  };
  const uploadLogo = wrapLogo(uploadAsset('upload_org_logo', setLogoPath));
  const uploadFavicon = wrapFavicon(uploadAsset('upload_org_favicon', setFaviconPath));

  const logoUrl = logoPath ? `${SUPABASE_URL}/storage/v1/object/public/${ORG_LOGOS_BUCKET}/${logoPath}` : null;
  const faviconUrl = faviconPath ? `${SUPABASE_URL}/storage/v1/object/public/${ORG_LOGOS_BUCKET}/${faviconPath}` : null;

  return (
    <div className="py-3 space-y-3 border-b cream-border">
      <div className="flex items-center gap-2.5">
        <OrgLogo org={{ ...org, logo_path: logoPath, color_accent: f.color_accent }} opacity={f.color_opacity} />
        <div className="text-sm ink">Editando <b>{org.name}</b></div>
      </div>
      {error && <div className="text-xs danger-text flex items-center gap-1.5"><AlertCircle size={12} /> {error}</div>}
      <div className="flex flex-wrap gap-4">
        <div>
          <span className="block text-xs font-medium text-stone-600 mb-1">Logo</span>
          <FileButton accept="image/*" busy={logoBusy} size="sm" onFile={uploadLogo}>{logoUrl ? 'Cambiar logo' : 'Subir logo'}</FileButton>
        </div>
        <div>
          <span className="block text-xs font-medium text-stone-600 mb-1">Favicon</span>
          <div className="flex items-center gap-2">
            <FaviconPreview url={faviconUrl} name={org.name} />
            <FileButton accept="image/*" busy={faviconBusy} size="sm" onFile={uploadFavicon}>{faviconUrl ? 'Cambiar' : 'Subir'}</FileButton>
          </div>
        </div>
      </div>
      <div className="space-y-2.5 max-w-xl">
        <Input label="Nombre" value={f.name} onChange={set('name')} />
        <OrgLink slug={slug} previous={org.slug} note={clash ? NAME_CLASH : null} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {[['color_primary', 'Color principal', 'ink'], ['color_accent', 'Color de acento', 'accent']].map(([k, label, tone]) => (
          <div key={k}>
            <span className="block text-xs font-medium text-stone-600 mb-1">{label}</span>
            <ColorField name={label} value={f[k]} onChange={(v) => setF((x) => ({ ...x, [k]: v }))} opacity={f.color_opacity} tone={tone} />
          </div>
        ))}
      </div>
      <div className="max-w-xl">
        <OpacitySelect value={f.color_opacity} onChange={set('color_opacity')} />
        <p className="mt-1 text-xs text-stone-500 leading-snug">{OPACITY_HELP}</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <FontSelect value={f.font_family} onChange={set('font_family')} />
        <FontSizeSelect value={f.font_size} onChange={set('font_size')} />
      </div>
      <FontSample fontKey={f.font_family} size={f.font_size} />
      <fieldset className="space-y-2">
        <legend className="text-xs font-medium text-stone-600 mb-1">Logos y textos</legend>
        <label className="flex items-start gap-2 text-sm text-stone-800 min-h-[32px]">
          <input type="checkbox" checked={f.show_org_logo} onChange={set('show_org_logo')} className="mt-1 w-4 h-4" />
          <span>Mostrar el logo de {org.name} en el login, el panel y el portal (si lo ocultas, queda guardado)</span>
        </label>
        <label className="flex items-start gap-2 text-sm text-stone-800 min-h-[32px]">
          <input type="checkbox" checked={f.show_org_name} onChange={set('show_org_name')} className="mt-1 w-4 h-4" />
          <span>Mostrar el nombre al lado del logo (ocúltalo si el logo ya trae el nombre escrito)</span>
        </label>
        <label className="flex items-start gap-2 text-sm text-stone-800 min-h-[32px]">
          <input type="checkbox" checked={f.show_app_name} onChange={set('show_app_name')} className="mt-1 w-4 h-4" />
          <span>Mostrar la palabra &quot;Patrocinios&quot; al lado del logo (sin el nombre, va en su lugar)</span>
        </label>
        {!f.show_org_logo && !f.show_org_name && (
          <p className="text-xs warn-text leading-snug">{f.show_app_name
            ? 'Sin logo ni nombre, se ve solo "Patrocinios" y nada dice de qué organización es.'
            : 'Sin logo, nombre ni "Patrocinios", en el login, el panel y el portal no se ve nada de la organización.'}</p>
        )}
        <label className="flex items-start gap-2 text-sm text-stone-800 min-h-[32px]">
          <input type="checkbox" checked={f.show_eventplus_login} onChange={set('show_eventplus_login')} className="mt-1 w-4 h-4" />
          <span>Mostrar &quot;by EventPlus&quot; en el login</span>
        </label>
        <label className="flex items-start gap-2 text-sm text-stone-800 min-h-[32px]">
          <input type="checkbox" checked={f.show_eventplus_portal} onChange={set('show_eventplus_portal')} className="mt-1 w-4 h-4" />
          <span>Mostrar el logo de EventPlus en el panel del equipo y en el portal del patrocinador (arriba a la izquierda; el de la organización pasa abajo)</span>
        </label>
      </fieldset>
      <div className="flex gap-2">
        <Button kind="primary" size="sm" busy={busy} onClick={save}>Guardar</Button>
        <Button size="sm" onClick={onCancel}>Cancelar</Button>
      </div>
    </div>
  );
}

const goToOrg = (org) => window.location.assign(`/${org.slug}/`);

// Entrar a una organizacion le da a la cuenta del admin UN perfil de equipo temporal
// (start_impersonation hace upsert por id, asi que si estaba en otra pasa a esta). Abrir este
// panel lo saca de la organizacion (AdminConsole): estar en el panel = no estar en ninguna.
// Una pestaña que siguiera en la organizacion anterior muestra un aviso (Gate en App.jsx).
function OrgsList({ orgs, loading, onChanged }) {
  const [editing, setEditing] = useState(null);
  const [impersonating, setImpersonating] = useState(null);
  const [impError, setImpError] = useState(null);

  const impersonate = async (org) => {
    setImpError(null);
    const ok = window.confirm(
      `Vas a entrar a "${org.name}" como parte de su equipo, con tu misma cuenta de admin.\nSe abre en esta pestaña. Para volver a este panel, usa "Salir y volver al panel" arriba de todo.\n\n¿Continuar?`,
    );
    if (!ok) return;
    setImpersonating(org.id);
    const { error } = await invokeEdge('admin-console', { action: 'start_impersonation', organization_id: org.id });
    if (error) { setImpersonating(null); setImpError({ id: org.id, text: humanEdgeError(error) }); return; }
    goToOrg(org);
  };

  return (
    <Card className="p-5">
      <div className="font-display text-lg ink mb-3">Organizaciones</div>
      {loading && <Spinner label="Cargando organizaciones" />}
      {!loading && orgs.length === 0 && <div className="text-sm text-stone-500">Todavía no hay ninguna.</div>}
      {!loading && orgs.length > 0 && (
        <div>
          {orgs.map((o) => (
            editing === o.id ? (
              <OrgEditForm key={o.id} org={o} orgs={orgs} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }} />
            ) : (
              <div key={o.id} className="py-2.5 border-b cream-border last:border-0">
                <div className="flex items-center gap-3">
                  <OrgLogo org={o} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm ink truncate">{o.name}</div>
                    <div className="text-xs text-stone-500 font-mono truncate">/{o.slug}</div>
                    {o.team.length > 0
                      ? <div className="text-xs text-stone-500 truncate mt-0.5">{o.team.map((t) => t.email).join(', ')}</div>
                      : <div className="text-xs text-stone-400 italic mt-0.5">Sin usuarios de equipo</div>}
                  </div>
                  <IconButton Icon={LogIn} label={`Entrar a ${o.name}`} disabled={Boolean(impersonating)} onClick={() => impersonate(o)} />
                  <button onClick={() => setEditing(o.id)} aria-label={`Editar ${o.name}`} title="Editar"
                    className="w-8 h-8 rounded-md hover:bg-stone-100 inline-flex items-center justify-center flex-shrink-0"><Pencil size={14} className="text-stone-600" /></button>
                </div>
                {impError?.id === o.id && (
                  <div className="text-xs danger-text flex items-center gap-1.5 mt-1.5"><AlertCircle size={12} /> {impError.text}</div>
                )}
              </div>
            )
          ))}
        </div>
      )}
    </Card>
  );
}

const EMPTY_ORG = { name: '', eventName: '', city: '', venue: '', start: '', end: '', teamEmail: '', teamName: '' };

function NewOrgForm({ orgs, onDone }) {
  const [f, setF] = useState(EMPTY_ORG);
  const [busy, wrap] = useBusy();
  const [banner, setBanner] = useState(null);
  const [creds, setCreds] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  // Mismo criterio que admin-console: con el mismo link solo se puede completar una
  // organizacion que quedo a medio crear (sin nadie de equipo); si ya tiene equipo, choca.
  const name = f.name.trim();
  const slug = orgSlug(name);
  const existing = slug ? orgs.find((o) => o.slug === slug) : null;
  const clash = Boolean(existing && existing.team.length > 0);
  const linkNote = clash ? NAME_CLASH
    : existing ? { kind: 'warn', text: `Ya hay una organización con este nombre que quedó sin usuarios de equipo: se completa esa (con su evento) en vez de crear otra.` }
    : null;

  const submit = wrap(async () => {
    setBanner(null);
    if (!name || !f.eventName.trim() || !f.start || !f.end || !f.teamEmail.trim()) {
      setBanner({ kind: 'error', text: 'Completa nombre, evento, fechas y el email del primer usuario de equipo.' });
      return;
    }
    if (!slug) { setBanner({ kind: 'error', text: 'El nombre tiene que tener al menos una letra o un número.' }); return; }
    if (clash) { setBanner({ kind: 'error', text: NAME_CLASH.text }); return; }
    const { data, error } = await invokeEdge('admin-console', {
      action: 'create_org',
      name,
      // admin-console arma el slug por su cuenta; se manda igual para la version anterior de la funcion.
      slug,
      event: { name: f.eventName.trim(), city: f.city.trim(), venue: f.venue.trim(), start: f.start, end: f.end },
      team: { email: f.teamEmail.trim(), name: f.teamName.trim() },
    });
    if (error) {
      setBanner({ kind: 'error', text: `No se pudo crear: ${humanEdgeError(error)}` });
      return;
    }
    setBanner({ kind: 'ok', text: `Organización "${data.organization.name}" creada.` });
    setCreds({ email: data.team.email, password: data.team.password });
    setF(EMPTY_ORG);
    onDone();
  });

  return (
    <Card className="p-5 space-y-3">
      <div className="font-display text-lg ink">Nueva organización</div>
      {creds && <CredentialsModal email={creds.email} password={creds.password} onClose={() => setCreds(null)} />}
      <Banner banner={banner} />
      <div className="space-y-2.5 max-w-xl">
        <Input label="Nombre de la organización" value={f.name} onChange={set('name')} placeholder="Acme Eventos" />
        <OrgLink slug={slug} note={linkNote} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Input label="Nombre del evento" value={f.eventName} onChange={set('eventName')} placeholder="Evento 2027" />
        <Input label="Ciudad" value={f.city} onChange={set('city')} />
        <Input label="Lugar" value={f.venue} onChange={set('venue')} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input label="Fecha de inicio" type="date" value={f.start} onChange={set('start')} />
        <Input label="Fecha de fin" type="date" value={f.end} onChange={set('end')} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input label="Email del primer usuario de equipo" type="email" value={f.teamEmail} onChange={set('teamEmail')} placeholder="nombre@organizacion.com" />
        <Input label="Nombre de esa persona" value={f.teamName} onChange={set('teamName')} />
      </div>
      <Button kind="primary" busy={busy} onClick={submit}>Crear organización</Button>
    </Card>
  );
}

function NewAdminForm() {
  const [f, setF] = useState({ email: '', name: '' });
  const [busy, wrap] = useBusy();
  const [banner, setBanner] = useState(null);
  const [creds, setCreds] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = wrap(async () => {
    setBanner(null);
    if (!f.email.trim()) { setBanner({ kind: 'error', text: 'Escribe un email.' }); return; }
    const { data, error } = await invokeEdge('admin-console', { action: 'add_platform_admin', email: f.email.trim(), full_name: f.name.trim() });
    if (error) {
      setBanner({ kind: 'error', text: `No se pudo sumar: ${humanEdgeError(error)}` });
      return;
    }
    setBanner({ kind: 'ok', text: `${data.email} ya es admin de plataforma.` });
    setCreds({ email: data.email, password: data.password });
    setF({ email: '', name: '' });
  });

  return (
    <Card className="p-5 space-y-3">
      <div className="font-display text-lg ink">Sumar admin de plataforma</div>
      <p className="text-xs text-stone-500">Ve y crea organizaciones, no pertenece a ninguna. Dale este acceso solo a quien de verdad lo necesite.</p>
      {creds && <CredentialsModal email={creds.email} password={creds.password} onClose={() => setCreds(null)} />}
      <Banner banner={banner} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input label="Email" type="email" value={f.email} onChange={set('email')} />
        <Input label="Nombre" value={f.name} onChange={set('name')} />
      </div>
      <Button kind="primary" busy={busy} onClick={submit}>Sumar admin</Button>
    </Card>
  );
}

// Una sugerencia de marca pendiente: lo que cambia (actual -> propuesto), quien la mando y
// para que, y aprobar (se aplica todo junto) o rechazar con una nota que el equipo ve.
function BrandRequestRow({ req, org, onReviewed }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const review = async (decision) => {
    if (decision === 'rechazada' && !note.trim() && !window.confirm('¿Rechazar sin dejar una nota? El equipo no va a saber por qué.')) return;
    setBusy(decision); setError('');
    const { error: err } = await supabase.rpc('review_brand_change', { p_request: req.id, p_decision: decision, p_note: note.trim() || null });
    setBusy(null);
    if (err) { setError(humanError(err)); return; }
    onReviewed(decision);
  };
  return (
    <div className="py-4 border-b cream-border last:border-0 space-y-3">
      <div className="flex items-center gap-3">
        {org ? <OrgLogo org={org} /> : <div className="w-10 h-10 rounded-lg bg-stone-100 flex-shrink-0" />}
        <div className="min-w-0 flex-1">
          <div className="text-sm ink font-medium truncate">{org?.name || 'Organización'}</div>
          <div className="text-xs text-stone-500">{fmtDate(req.created_at, { day: 'numeric', month: 'long' })}{req.requested_by_name ? ` · ${req.requested_by_name}` : ''}</div>
        </div>
        <Pill tone="warn">Pendiente</Pill>
      </div>
      <BrandChangeList changes={req.changes} current={org} />
      {req.note && <p className="text-sm text-stone-700 bg-stone-50 rounded-md px-3 py-2">“{req.note}”</p>}
      <Textarea label="Nota para el equipo (opcional)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <div className="text-xs danger-text flex items-center gap-1.5"><AlertCircle size={12} /> {error}</div>}
      <div className="flex flex-wrap gap-2">
        <Button kind="primary" size="sm" Icon={Check} busy={busy === 'aprobada'} disabled={Boolean(busy)} onClick={() => review('aprobada')}>Aprobar y aplicar</Button>
        <Button kind="danger" size="sm" Icon={X} busy={busy === 'rechazada'} disabled={Boolean(busy)} onClick={() => review('rechazada')}>Rechazar</Button>
      </div>
    </div>
  );
}

function BrandRequestsCard({ orgs, onChanged }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState(null);
  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from('brand_requests').select('*').eq('status', 'pendiente').order('created_at');
    setError(err ? humanError(err) : '');
    setRows(data || []);
  }, []);
  useEffect(() => { load(); }, [load]);
  // Colapsada por defecto, para que no tape el resto del panel: el titulo con la cantidad de
  // pendientes a la derecha y la flecha para abrirla. Un error de carga se ve igual.
  const [open, setOpen] = useState(false);
  const byId = Object.fromEntries(orgs.map((o) => [o.id, o]));
  const n = rows?.length ?? 0;
  return (
    <Card className="p-5">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="brand-requests-body"
        className="w-full flex items-center gap-2 text-left rounded-md min-h-[44px] -my-2">
        <span className="font-display text-lg ink flex-1">Solicitudes de cambio de marca</span>
        {rows !== null && <Pill tone={n > 0 ? 'warn' : 'neutral'}>{n} {n === 1 ? 'pendiente' : 'pendientes'}</Pill>}
        <ChevronDown size={18} aria-hidden="true" className={`text-stone-500 flex-shrink-0 motion-safe:transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {error && <div className="text-sm danger-text mt-3">{error}</div>}
      {open && (
        <div id="brand-requests-body" className="mt-3">
          <p className="text-sm text-stone-500 leading-snug">
            Cuando el equipo de una organización quiere cambiar su logo, favicon, colores, fuente o tamaño de letra, te lo pide desde su Configuración.
            Acá ves qué tiene hoy y qué quiere poner, quién lo pidió y su nota. Si apruebas, el cambio se aplica enseguida en su login, su panel y el portal de sus patrocinadores.
            Si rechazas, no cambia nada y el equipo ve tu nota. Cada organización puede tener una sola solicitud pendiente a la vez.
          </p>
          <Banner banner={banner} />
          {rows === null && <Spinner label="Cargando solicitudes" className="mt-3" />}
          {rows?.length === 0 && !error && <div className="text-sm text-stone-500 mt-3">No hay solicitudes pendientes.</div>}
          {rows?.map((r) => (
            <BrandRequestRow key={r.id} req={r} org={byId[r.organization_id]}
              onReviewed={(d) => { setBanner({ kind: 'ok', text: d === 'aprobada' ? `Aplicaste la marca nueva de ${byId[r.organization_id]?.name || 'la organización'}.` : 'Rechazaste la solicitud. El equipo ve tu nota en Configuración.' }); load(); onChanged(); }} />
          ))}
        </div>
      )}
    </Card>
  );
}

export default function AdminConsole({ email, userId }) {
  const [orgs, setOrgs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [leftBanner, setLeftBanner] = useState(null);

  // Abrir el panel saca al admin de la organizacion en la que estaba (borra su perfil
  // temporal), y se lo avisa. Solo al abrir, no al volver a la pestaña: si no, tener el panel
  // abierto en otra pestaña lo sacaria de la organizacion cada vez que pasa por aca. El ref
  // evita salir dos veces (React en desarrollo corre los efectos dos veces).
  const leftOnOpen = useRef(false);
  useEffect(() => {
    if (leftOnOpen.current) return;
    leftOnOpen.current = true;
    (async () => {
      const { data: prof } = await supabase.from('profiles').select('organization_id').eq('id', userId).maybeSingle();
      if (!prof) return;
      const { data: org } = await supabase.from('organizations').select('name').eq('id', prof.organization_id).maybeSingle();
      const name = org?.name || 'la organización';
      const err = await leaveOrg(userId);
      setLeftBanner(err
        ? { kind: 'error', text: `No se pudo salir de ${name}. Recarga la página para intentar de nuevo.` }
        : { kind: 'ok', text: `Saliste de ${name} al volver al panel.` });
    })();
  }, [userId]);

  const loadOrgs = async () => {
    setLoading(true);
    setLoadError('');
    const { data, error } = await invokeEdge('admin-console', { action: 'list_orgs' });
    if (error) setLoadError(error);
    setOrgs(data?.organizations || []);
    setLoading(false);
  };
  useEffect(() => { loadOrgs(); }, []);

  return (
    <div className="min-h-dvh font-body app-bg">
      <header className="topbar backdrop-blur sticky top-0 z-30 border-b cream-border px-4 sm:px-8 py-4 flex items-center gap-3">
        <EventplusLogo className="h-[22px] hidden sm:block" />
        <span className="w-px h-7 bg-stone-300 hidden sm:block" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <div className="font-display text-base leading-tight ink">Admin de plataforma</div>
          <div className="text-[0.8125rem] text-stone-500 truncate">{email ? `Conectado como ${email}` : 'Alta de organizaciones'}</div>
        </div>
        <ThemeToggle />
        <Button Icon={LogOut} onClick={() => supabase.auth.signOut()}>Salir</Button>
      </header>
      <main className="max-w-3xl mx-auto p-4 sm:p-8 space-y-6">
        {loadError && <Banner banner={{ kind: 'error', text: `No se pudieron cargar las organizaciones: ${humanEdgeError(loadError)}` }} />}
        <Banner banner={leftBanner} />
        <BrandRequestsCard orgs={orgs} onChanged={loadOrgs} />
        <OrgsList orgs={orgs} loading={loading} onChanged={loadOrgs} />
        <NewOrgForm orgs={orgs} onDone={loadOrgs} />
        <NewAdminForm />
        <ChangePasswordCard />
      </main>
    </div>
  );
}
