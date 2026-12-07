import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Undo2, Send } from 'lucide-react';
import { useStore, humanEdgeError, humanError, invokeEdge, fmtDate } from '../lib/store.jsx';
import { supabase, ORG_LOGOS_BUCKET } from '../lib/supabase.js';
import { orgAssetUrl } from '../lib/tenant.jsx';
import { isHex } from '../lib/color.js';
import { Card, Input, Button, Avatar, Pill, FileButton, useBusy, CredentialsModal, ColorField, Textarea } from '../ui.jsx';
import { BRAND_FIELDS, BrandValue, BrandChangeList, brandValue, FontSelect, FontSizeSelect, FontSample, OpacitySelect, OPACITY_HELP, REQUEST_STATUS } from './brand.jsx';
import ChangePasswordCard from './ChangePassword.jsx';

function TeamCard() {
  const { data, reload } = useStore();
  const team = data.profiles.filter((p) => p.kind === 'team');
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ email: '', full_name: '' });
  const [busy, wrap] = useBusy();
  const [msg, setMsg] = useState(null);
  const [creds, setCreds] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = wrap(async () => {
    setMsg(null);
    if (!f.email.trim()) { setMsg({ kind: 'error', text: 'Escribe un email.' }); return; }
    const { data: res, error } = await invokeEdge('org-console', { action: 'add_team_member', email: f.email.trim(), full_name: f.full_name.trim() });
    if (error) { setMsg({ kind: 'error', text: `No se pudo agregar: ${humanEdgeError(error)}` }); return; }
    setMsg({ kind: 'ok', text: `${res.email} ya es parte del equipo.` });
    setCreds({ email: res.email, password: res.password });
    setF({ email: '', full_name: '' });
    reload();
  });

  return (
    <Card className="p-5 sm:p-6 space-y-3">
      <div className="font-display text-lg ink">Equipo</div>
      {creds && <CredentialsModal email={creds.email} password={creds.password} onClose={() => setCreds(null)} />}
      <div className="space-y-3">
        {team.map((p) => (
          <div key={p.id} className="flex items-center gap-3">
            <Avatar name={p.full_name} brand="accent" />
            <div className="min-w-0"><div className="text-sm ink truncate">{p.full_name}</div><div className="text-xs text-stone-500 truncate">{p.title}</div></div>
          </div>
        ))}
      </div>
      {msg && (
        <div className={`text-xs flex items-start gap-1.5 whitespace-pre-line ${msg.kind === 'error' ? 'danger-text' : 'ok-text'}`}>
          {msg.kind === 'error' ? <AlertCircle size={13} className="mt-0.5 flex-shrink-0" /> : <CheckCircle2 size={13} className="mt-0.5 flex-shrink-0" />} {msg.text}
        </div>
      )}
      {adding ? (
        <div className="space-y-2.5 pt-2 border-t cream-border">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Input label="Email" type="email" value={f.email} onChange={set('email')} autoFocus />
            <Input label="Nombre" value={f.full_name} onChange={set('full_name')} />
          </div>
          <div className="flex gap-2">
            <Button kind="primary" size="sm" busy={busy} onClick={submit}>Agregar</Button>
            <Button size="sm" onClick={() => { setAdding(false); setMsg(null); }}>Cancelar</Button>
          </div>
        </div>
      ) : (
        <Button size="sm" onClick={() => setAdding(true)}>+ Agregar persona</Button>
      )}
    </Card>
  );
}

const safeName = (name) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);

// Formulario de sugerencia: arranca con la marca actual y manda solo lo que cambio. Los
// archivos se suben a <org>/sugerencias/ (lo unico que el equipo puede escribir en
// org-logos); si la sugerencia no se manda, se borran para no dejar archivos sin fila.
function SuggestForm({ org, onDone, onCancel }) {
  const { notify } = useStore();
  const [f, setF] = useState(() => Object.fromEntries(BRAND_FIELDS.map(([k]) => [k, brandValue(org, k)])));
  const [note, setNote] = useState('');
  const [uploaded, setUploaded] = useState([]);
  const [busy, wrap] = useBusy();
  const [upBusy, wrapUp] = useBusy();
  // Tamaño y opacidad van como numero: request_brand_change rechaza "17" como texto.
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: k === 'font_size' || k === 'color_opacity' ? Number(e.target.value) : e.target.value }));
  const setVal = (k) => (v) => setF((x) => ({ ...x, [k]: v }));

  const discardUploads = async (paths) => {
    if (!paths.length) return;
    const { error } = await supabase.storage.from(ORG_LOGOS_BUCKET).remove(paths);
    if (error) console.warn('No se pudieron borrar los archivos de la sugerencia', error.message);
  };

  const upload = (key, label) => wrapUp(async (file) => {
    if (!file.type.startsWith('image/')) { notify('Sube una imagen (PNG, SVG, JPG o ICO).', 'error'); return; }
    if (file.size > 5 * 1024 * 1024) { notify('El archivo pesa más de 5 MB.', 'error'); return; }
    const path = `${org.id}/sugerencias/${Date.now()}-${safeName(file.name)}`;
    const { error } = await supabase.storage.from(ORG_LOGOS_BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined });
    if (error) { notify(`No se pudo subir el ${label}. Intenta de nuevo.`, 'error'); return; }
    setUploaded((u) => [...u, path]);
    setF((x) => ({ ...x, [key]: path }));
  });

  // Los colores se comparan sin mayusculas: el selector devuelve #c93d0c aunque la base diga #C93D0C.
  const same = (a, b) => (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : a === b);
  const changes = Object.fromEntries(BRAND_FIELDS.map(([k]) => [k, f[k]]).filter(([k, v]) => !same(v, brandValue(org, k))));
  const count = Object.keys(changes).length;

  const submit = wrap(async () => {
    if (!count) { notify('Cambia al menos una cosa de la marca para mandar la solicitud.', 'error'); return; }
    if ((changes.color_primary && !isHex(changes.color_primary)) || (changes.color_accent && !isHex(changes.color_accent))) {
      notify('Los colores tienen que ser hexadecimales.', 'error'); return;
    }
    const { error } = await supabase.rpc('request_brand_change', { p_changes: changes, p_note: note.trim() || null });
    if (error) { notify(humanError(error), 'error'); return; }
    // Los archivos que se subieron y al final no se usaron (cambio de idea) se borran.
    await discardUploads(uploaded.filter((p) => p !== changes.logo_path && p !== changes.favicon_path));
    notify('Solicitud enviada. EventPlus la va a revisar.');
    onDone();
  });

  const cancel = async () => { await discardUploads(uploaded); onCancel(); };
  const changed = (k) => Object.prototype.hasOwnProperty.call(changes, k);
  const undo = (k) => () => setF((x) => ({ ...x, [k]: brandValue(org, k) }));
  const field = (k, label, control) => (
    <SuggestField label={label} changed={changed(k)} before={brandValue(org, k)} field={k} onUndo={undo(k)}>{control}</SuggestField>
  );

  return (
    <div className="ep-draft rounded-2xl p-4 sm:p-5 space-y-4">
      <div>
        <div className="font-display text-base ink">Tu solicitud</div>
        <p className="text-xs text-stone-500 mt-0.5">Cambia solo lo que quieras: lo que no toques queda como está. EventPlus la revisa antes de aplicarla.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-4">
        {field('logo_path', 'Logo', (
          <div className="flex items-center gap-3">
            <BrandValue field="logo_path" value={f.logo_path} />
            <FileButton accept="image/*" size="sm" busy={upBusy} onFile={upload('logo_path', 'logo')}>{f.logo_path ? 'Subir otro' : 'Subir logo'}</FileButton>
          </div>
        ))}
        {field('favicon_path', 'Favicon (ícono de la pestaña)', (
          <div className="flex items-center gap-3">
            <BrandValue field="favicon_path" value={f.favicon_path} />
            <FileButton accept="image/*" size="sm" busy={upBusy} onFile={upload('favicon_path', 'favicon')}>{f.favicon_path ? 'Subir otro' : 'Subir favicon'}</FileButton>
          </div>
        ))}
        {field('color_primary', 'Color principal', <ColorField name="Color principal" value={f.color_primary} onChange={setVal('color_primary')} opacity={f.color_opacity} tone="ink" />)}
        {field('color_accent', 'Color de acento', <ColorField name="Color de acento" value={f.color_accent} onChange={setVal('color_accent')} opacity={f.color_opacity} tone="accent" />)}
        {field('color_opacity', 'Opacidad de los colores', (
          <>
            <OpacitySelect label={null} aria-label="Opacidad de los colores" value={f.color_opacity} onChange={set('color_opacity')} />
            <p className="mt-1 text-xs text-stone-500 leading-snug">{OPACITY_HELP}</p>
          </>
        ))}
        {field('font_family', 'Fuente', <FontSelect label={null} aria-label="Fuente" value={f.font_family} onChange={set('font_family')} />)}
        {field('font_size', 'Tamaño de letra', <FontSizeSelect label={null} aria-label="Tamaño de letra" value={f.font_size} onChange={set('font_size')} />)}
      </div>
      <FontSample fontKey={f.font_family} size={f.font_size} />
      <Textarea label="Nota para EventPlus (opcional)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: es el logo nuevo de la marca, el de antes ya no se usa." />
      <div className="flex flex-wrap items-center gap-2">
        <Button kind="primary" Icon={Send} busy={busy} disabled={upBusy || !count} onClick={submit}>{count ? `Mandar solicitud (${count} ${count === 1 ? 'cambio' : 'cambios'})` : 'Mandar solicitud'}</Button>
        <Button onClick={cancel} disabled={busy}>Cancelar</Button>
        {!count && <span className="text-xs text-stone-500">Cambia algo de la marca para poder mandarla.</span>}
      </div>
    </div>
  );
}

// Un campo de la sugerencia: si cambio, lo marca, muestra como estaba y deja deshacerlo.
// Cada control lleva su propio aria-label (el texto de arriba no es un <label> suyo).
function SuggestField({ label, changed, before, field, onUndo, children }) {
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1.5 min-h-[22px]">
        <span className="text-xs font-medium text-stone-600">{label}</span>
        {changed && (
          <>
            <Pill tone="ok">Cambia</Pill>
            <button type="button" onClick={onUndo} className="text-xs text-stone-500 underline hover:text-stone-800 rounded">Deshacer</button>
          </>
        )}
      </div>
      {children}
      {changed && <div className="mt-1.5 text-xs text-stone-500 flex items-center gap-1.5">Antes: <BrandValue field={field} value={before} small /></div>}
    </div>
  );
}

// La marca la administra EventPlus (admin de plataforma). El equipo la ve, sugiere cambios
// y puede retirar su sugerencia mientras siga pendiente. El admin dentro de la organizacion
// ve y usa exactamente lo mismo (sirve para probar el flujo); como igual puede cambiar la
// marca directo, aprobar su propia sugerencia no le da nada que no tenga.
function BrandCard() {
  const { me, notify, reload } = useStore();
  const [org, setOrg] = useState(null);
  const [requests, setRequests] = useState([]);
  const [suggesting, setSuggesting] = useState(false);
  const [busy, wrap] = useBusy();

  const load = useCallback(async () => {
    const [{ data: row }, { data: reqs }] = await Promise.all([
      supabase.from('organizations').select('*').eq('id', me.organization_id).single(),
      // Filtro explicito: al admin de plataforma (dentro de una organizacion) RLS le deja ver
      // las sugerencias de todas, y aca solo van las de esta.
      supabase.from('brand_requests').select('*').eq('organization_id', me.organization_id)
        .order('created_at', { ascending: false }).limit(5),
    ]);
    setOrg(row);
    setRequests(reqs || []);
  }, [me.organization_id]);
  useEffect(() => { load(); }, [load]);
  if (!org) return null;

  const pending = requests.find((r) => r.status === 'pendiente');
  const last = requests.find((r) => r.status === 'aprobada' || r.status === 'rechazada');
  const withdraw = wrap(async () => {
    const { error } = await supabase.rpc('withdraw_brand_change', { p_request: pending.id });
    if (error) { notify(humanError(error), 'error'); return; }
    notify('Retiraste la solicitud.');
    load();
  });

  return (
    <Card className="p-5 sm:p-6 space-y-4 lg:col-span-2">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[220px]">
          <div className="font-display text-lg ink">Marca</div>
          <div className="text-xs text-stone-500">La marca de {org.name} en el login, el panel y el portal la administra EventPlus. Si quieres cambiar algo, mándale una solicitud.</div>
        </div>
        {!pending && !suggesting && <Button size="sm" Icon={Send} onClick={() => setSuggesting(true)}>Pedir cambios</Button>}
      </div>
      <div className="text-sm font-medium ink -mb-1">Marca actual</div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3">
        {BRAND_FIELDS.map(([k, label]) => (
          <div key={k} className="min-w-0">
            <div className="text-xs text-stone-500 mb-1">{label}</div>
            <BrandValue field={k} value={brandValue(org, k)} />
          </div>
        ))}
      </div>
      {org.logo_path && <a href={orgAssetUrl(org.logo_path)} target="_blank" rel="noreferrer" className="text-xs accent-text underline">Ver el logo en tamaño completo</a>}
      {org.show_org_logo === false && <p className="text-xs text-stone-500">EventPlus ocultó el logo: en el login, el panel y el portal no se ve el logo de {org.name}.</p>}
      {org.show_org_name === false && <p className="text-xs text-stone-500">EventPlus ocultó el nombre al lado del logo: en el login, el panel y el portal no se ve {org.name}{org.show_app_name === false ? '' : ' y en su lugar dice "Patrocinios"'}.</p>}
      {org.show_app_name === false && <p className="text-xs text-stone-500">EventPlus ocultó la palabra &quot;Patrocinios&quot; al lado del logo en el login, el panel y el portal.</p>}

      {pending && (
        <div className="rounded-2xl border cream-border bg-stone-50 p-4 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Clock size={14} className="text-stone-500" />
            <span className="text-sm ink font-medium flex-1 min-w-[160px]">Solicitud enviada el {fmtDate(pending.created_at, { day: 'numeric', month: 'long' })}{pending.requested_by_name ? ` por ${pending.requested_by_name}` : ''}</span>
            <Pill tone="warn">Esperando revisión</Pill>
          </div>
          <BrandChangeList changes={pending.changes} current={org} />
          {pending.note && <p className="text-xs text-stone-600">Nota: {pending.note}</p>}
          <Button size="sm" Icon={Undo2} busy={busy} onClick={withdraw}>Retirar solicitud</Button>
        </div>
      )}

      {!pending && last && (
        <div className="text-xs text-stone-600 flex flex-wrap items-center gap-2">
          <Pill tone={REQUEST_STATUS[last.status].tone}>{REQUEST_STATUS[last.status].label}</Pill>
          <span>Tu última solicitud, revisada el {fmtDate(last.reviewed_at || last.created_at, { day: 'numeric', month: 'long' })}.</span>
          {last.review_note && <span className="w-full">Nota de EventPlus: {last.review_note}</span>}
        </div>
      )}

      {!pending && suggesting && (
        <SuggestForm org={org} onCancel={() => setSuggesting(false)} onDone={() => { setSuggesting(false); load(); reload(); }} />
      )}
    </Card>
  );
}

export default function SettingsView() {
  const { data, run, notify } = useStore();
  const ev = data.event;
  const [f, setF] = useState({ name: ev?.name || '', city: ev?.city || '', venue: ev?.venue || '', start_date: ev?.start_date || '', end_date: ev?.end_date || '' });
  const [busy, wrap] = useBusy();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = wrap(async () => {
    if (!f.name.trim() || !f.start_date || !f.end_date) { notify('El evento necesita nombre y fechas.', 'error'); return; }
    if (f.end_date < f.start_date) { notify('La fecha de cierre no puede ser antes del inicio.', 'error'); return; }
    await run(() => supabase.from('events').update({ ...f, name: f.name.trim(), city: f.city.trim(), venue: f.venue.trim() }).eq('id', ev.id), 'Evento actualizado');
  });
  return (
    <div className="px-4 sm:px-8 py-6 sm:py-8 grid grid-cols-1 lg:grid-cols-2 gap-4 max-w-5xl">
      <Card className="p-5 sm:p-6 space-y-3">
        <div className="font-display text-lg ink">Evento</div>
        <Input label="Nombre" value={f.name} onChange={set('name')} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input label="Ciudad" value={f.city} onChange={set('city')} />
          <Input label="Lugar" value={f.venue} onChange={set('venue')} />
          <Input label="Inicio" type="date" value={f.start_date} onChange={set('start_date')} />
          <Input label="Cierre" type="date" value={f.end_date} onChange={set('end_date')} />
        </div>
        <div className="pt-2"><Button kind="primary" busy={busy} onClick={save}>Guardar evento</Button></div>
      </Card>
      <TeamCard />
      <BrandCard />
      <ChangePasswordCard />
    </div>
  );
}
