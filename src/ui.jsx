import React, { useEffect, useRef, useState } from 'react';
import { X, Download, Loader2, AlertCircle, CheckCircle2, Copy } from 'lucide-react';
import { tierCat, STAGES, initialsOf } from './lib/catalog.js';
import { useStore, useSignedUrl, signedUrl, hasFile } from './lib/store.jsx';
import { isHex, isLight, onColor } from './lib/color.js';
import { useTheme, setTheme } from './lib/theme.js';
import wordmarkOnDark from './assets/eventplus/wordmark-on-dark.svg';
import wordmarkOnLight from './assets/eventplus/wordmark-on-light.svg';
import isotypeOnDark from './assets/eventplus/isotype-on-dark.svg';
import { useTenant, inkWash, accentWash } from './lib/tenant.jsx';

// Estados con el estilo de EventPlus (color + su lavado), que cambian con el modo claro u
// oscuro: neutral, ok (verde), warn (amarillo) y danger (rojo). Ver .tone-* en index.css.
// Los colores fijos de antes (bg/color en hex) se traducen a su tono.
const TONE_BY_BG = { '#F1ECDF': 'neutral', '#E4E0D7': 'neutral', '#D4E5DB': 'ok', '#FFE4D6': 'warn', '#FDE2E2': 'danger' };
export const Pill = ({ children, tone, color, bg, className = '' }) => {
  const t = tone || TONE_BY_BG[bg] || (bg ? null : 'neutral');
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ${t ? `tone-${t}` : ''} ${className}`}
      style={t ? undefined : { color, background: bg }}>{children}</span>
  );
};

// Pantalla de carga (cuando carga una pantalla entera, no una tarjeta): el logo de EventPlus
// tenue con una franja de luz que lo recorre mostrando sus colores. Sigue el modo claro u
// oscuro. Con "reducir movimiento" el logo queda quieto y entero (ver .ep-loader en index.css).
export function LoadingScreen({ label = 'Cargando…' }) {
  const src = useTheme() === 'dark' ? wordmarkOnDark : wordmarkOnLight;
  return (
    <div className="min-h-dvh app-bg flex items-center justify-center p-6" role="status" aria-live="polite">
      <div className="ep-loader">
        <img src={src} alt="" className="ep-loader-base" />
        <img src={src} alt="" className="ep-loader-shine" />
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}

// Carga dentro de una tarjeta o seccion: un spinner, nunca el texto "Cargando". El texto
// queda solo para lectores de pantalla.
export function Spinner({ label = 'Cargando', className = '' }) {
  return (
    <div className={`flex justify-center py-4 text-stone-500 ${className}`} role="status" aria-live="polite">
      <Loader2 size={20} className="animate-spin" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

// Logo de EventPlus. onDark: true/false segun el fondo donde va; sin pasarlo, sigue el modo
// claro u oscuro de la app.
export function EventplusLogo({ onDark, className = 'h-5' }) {
  const dark = useTheme() === 'dark';
  const src = (onDark ?? dark) ? wordmarkOnDark : wordmarkOnLight;
  return <img src={src} alt="EventPlus" className={`w-auto flex-shrink-0 ${className}`} />;
}

// Logo de la organizacion (fondo blanco de verdad: los logos suelen venir pensados para
// blanco), o su inicial sobre el acento lavado (.accent-wash) si no subio logo. Sin organizacion, el
// isotipo de EventPlus. Si el admin oculto el logo de la organizacion (0019), no se muestra
// nada; el nombre y "Patrocinios" de al lado se ocultan aparte (0021 y 0022, useBrandText en tenant.jsx).
export function BrandMark({ size = 36 }) {
  const { name, logoUrl, showOrgLogo } = useTenant();
  if (name && !showOrgLogo) return null;
  const box = { width: size, height: size };
  if (logoUrl) return <img src={logoUrl} alt={name || 'Logo'} style={box} className="rounded-md object-contain flex-shrink-0 bg-[#fff] p-0.5" />;
  if (name) return <div style={box} className="accent-wash rounded-md flex items-center justify-center flex-shrink-0 font-display" aria-hidden="true">{name[0].toUpperCase()}</div>;
  // #080808 fijo a proposito: es el fondo de marca de EventPlus para el isotipo claro, igual
  // en modo claro y oscuro (como el blanco de verdad detras de un logo).
  return (
    <div style={box} className="rounded-md flex items-center justify-center flex-shrink-0 bg-[#080808]" aria-hidden="true">
      <img src={isotypeOnDark} alt="" className="w-[62%] h-auto" />
    </div>
  );
}

// Switch de modo claro / oscuro. onInk: va sobre el color de la sidebar.
// Es el de EventPlus: pista gris y una perilla oscura con la luna o blanca con el sol (colores
// fijos, iguales para todas las organizaciones). Todo en rem, para que escale junto con el
// tamaño de letra de la organizacion: antes la pista iba en rem y la perilla en px, y con
// letra chica la luna quedaba afuera de la pista.
const SwitchMoon = () => (
  <svg viewBox="0 0 16 16" className="w-4 h-4" aria-hidden="true">
    <path fill="#fff" d="M4.64646 0.0594232C5.09719 -0.163651 5.55321 0.295018 5.44801 0.786805C5.33056 1.33585 5.26855 1.90544 5.26855 2.4895C5.26873 6.97528 8.90484 10.6114 13.3906 10.6116C13.9751 10.6116 14.5451 10.5493 15.0944 10.4315C15.5862 10.3261 16.0449 10.782 15.8219 11.2327C14.4595 13.9865 11.6223 15.8801 8.3418 15.8801C3.73471 15.8799 0 12.1455 0 7.53833C0 4.25841 1.89338 1.42197 4.64646 0.0594232Z" />
  </svg>
);
const SwitchSun = () => (
  <svg viewBox="0 0 16 16" className="w-4 h-4" aria-hidden="true">
    <g fill="#FCDD59">
      <circle cx="8" cy="8" r="4" />
      <rect x="7.333" width="1.333" height="2.667" rx=".667" />
      <rect x="7.333" y="13.333" width="1.333" height="2.667" rx=".667" />
      <rect x="16" y="7.333" width="1.333" height="2.667" rx=".667" transform="rotate(90 16 7.333)" />
      <rect x="2.667" y="7.333" width="1.333" height="2.667" rx=".667" transform="rotate(90 2.667 7.333)" />
      <rect x="13.885" y="1.333" width="1.333" height="2.667" rx=".667" transform="rotate(45 13.885 1.333)" />
      <rect x="3.219" y="12" width="1.333" height="2.667" rx=".667" transform="rotate(45 3.219 12)" />
      <rect x="2" y="2.276" width="1.333" height="2.667" rx=".667" transform="rotate(-45 2 2.276)" />
      <rect x="12" y="12.943" width="1.333" height="2.667" rx=".667" transform="rotate(-45 12 12.943)" />
    </g>
  </svg>
);
export function ThemeToggle({ onInk = false, className = '' }) {
  const dark = useTheme() === 'dark';
  return (
    <button type="button" role="switch" aria-checked={dark} onClick={() => setTheme(dark ? 'light' : 'dark')}
      title={dark ? 'Pasar a modo claro' : 'Pasar a modo oscuro'} aria-label="Modo oscuro"
      className={`relative w-16 h-8 rounded-full flex-shrink-0 ${className}`}>
      <span aria-hidden="true" className={`absolute inset-0 rounded-full border transition-colors ${onInk ? 'on-ink-line on-ink-overlay' : 'switch-track'}`} />
      <span aria-hidden="true" className={`absolute top-1 left-1 w-6 h-6 rounded-full flex items-center justify-center transition-transform shadow-[0_2px_8px_rgba(0,0,0,0.13)]
        ${dark ? 'translate-x-8 bg-[#181818]' : 'translate-x-0 bg-[#fff]'}`}>
        {dark ? <SwitchMoon /> : <SwitchSun />}
      </span>
    </button>
  );
}

// Paquete como EventPlus pinta los accesos: el color al 20 %, el texto en el mismo tono y
// radio de 4 px.
export const TierPill = ({ tier, size = 'sm' }) => {
  const sz = size === 'lg' ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-xs';
  return (
    <span className={`inline-flex items-center gap-1 rounded font-medium whitespace-nowrap cat-tag ${tierCat(tier)} ${sz}`}>{tier}</span>
  );
};

export const StageDot = ({ stage }) => {
  const s = STAGES.find((x) => x.key === stage);
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`w-1.5 h-1.5 rounded-full cat-dot ${s?.cat || 'cat-neutral'}`} />
      <span className="text-xs text-stone-600">{s?.label}</span>
    </span>
  );
};

export const Card = ({ children, className = '', ...rest }) => (
  <div className={`bg-white rounded-3xl border cream-border min-w-0 ${className}`} {...rest}>{children}</div>
);

export const IconButton = ({ Icon, onClick, label, disabled }) => (
  <button type="button" onClick={onClick} title={label} aria-label={label} disabled={disabled}
    className="w-8 h-8 rounded-md hover:bg-stone-200 inline-flex items-center justify-center transition-colors flex-shrink-0 disabled:opacity-40 disabled:hover:bg-transparent">
    <Icon size={16} className="text-stone-700" />
  </button>
);

// Botones de EventPlus: el principal es el verde de EventPlus "lavado" (al 20%) con borde y
// texto verdes, nunca un relleno solido, y no cambia con la marca de la organizacion (un
// acento oscuro lo dejaba invisible); el secundario, una superficie con borde.
const BTN = {
  primary: 'ep-wash max-sm:min-h-[44px]',
  ghost: 'btn-secondary',
  danger: 'ep-danger',
};
export const Button = ({ kind = 'ghost', size = 'md', Icon, children, className = '', busy, disabled, ...rest }) => (
  <button type="button" disabled={disabled || busy}
    className={`rounded-md font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed
      ${size === 'sm' ? 'min-h-[32px] px-3 py-1 text-xs' : 'min-h-[36px] px-3.5 py-1.5 text-sm'} ${BTN[kind]} ${className}`} {...rest}>
    {busy ? <Loader2 size={size === 'sm' ? 12 : 14} className="animate-spin" /> : Icon && <Icon size={size === 'sm' ? 12 : 14} />}
    {children}
  </button>
);

export const Label = ({ children }) => (
  <div className="text-[0.8125rem] text-stone-500">{children}</div>
);

export const Field = ({ label, value, mono }) => (
  <div className="min-w-0">
    <div className="text-[0.8125rem] text-stone-500 mb-1">{label}</div>
    <div className={`text-sm ink break-words ${mono ? 'font-mono' : ''}`}>{value || <span className="text-stone-500">Sin dato</span>}</div>
  </div>
);

export const Stat = ({ label, value }) => (
  <div className="flex items-center justify-between gap-3">
    <span className="text-stone-600">{label}</span>
    <span className="font-medium ink text-right">{value}</span>
  </div>
);

export const Input = ({ label, className = '', ...rest }) => (
  <label className={`block ${className}`}>
    {label && <span className="block text-xs font-medium text-stone-600 mb-1">{label}</span>}
    <input className="field w-full min-h-[36px] px-3 py-1.5 rounded-md text-sm outline-none" {...rest} />
  </label>
);

export const Select = ({ label, options, className = '', ...rest }) => (
  <label className={`block ${className}`}>
    {label && <span className="block text-xs font-medium text-stone-600 mb-1">{label}</span>}
    <select className="field w-full min-h-[36px] px-3 py-1.5 rounded-md text-sm outline-none" {...rest}>
      {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
    </select>
  </label>
);

// Selector de un color de marca: muestra cuadrada (abre el selector del navegador), el valor
// en hexadecimal para escribirlo o pegarlo, y una muestra de como se lee el texto encima. Si
// el color es claro, avisa que la app ajusta los textos a oscuro (brandVars en tenant.jsx).
// name va en las etiquetas para lectores de pantalla; el texto visible lo pone quien lo usa.
// Con opacity, la muestra va lavada como en la app (en el modo actual): tone 'ink' es el
// color principal (texto blanco u oscuro) y 'accent' el acento (texto en su tono).
const hex6 = (c) => (/^#[0-9a-f]{3}$/i.test(c) ? `#${c.slice(1).split('').map((x) => x + x).join('')}` : c);
export function ColorField({ name, value, onChange, opacity, tone = 'ink' }) {
  const mode = useTheme();
  const valid = isHex(value);
  const sample = !valid ? null
    : opacity == null ? { bg: value, fg: onColor(value) }
      : (tone === 'accent' ? accentWash : inkWash)(value, opacity, mode);
  return (
    <div>
      <div className="flex items-center gap-2">
        <input type="color" aria-label={`Elegir ${name.toLowerCase()}`} value={valid ? hex6(value).toLowerCase() : '#000000'}
          onChange={(e) => onChange(e.target.value)} className="color-swatch w-9 h-9 rounded-md border cream-border bg-white flex-shrink-0" />
        <input aria-label={`${name} en hexadecimal`} value={value} maxLength={7} spellCheck={false}
          onChange={(e) => onChange(e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`)}
          className={`field w-28 min-h-[36px] px-2.5 py-1.5 rounded-md text-sm font-mono outline-none ${valid ? '' : '!border-[color:var(--ep-danger)]'}`} />
        {valid && (
          <span title="Así se lee un texto encima de este color" className="px-2 min-h-[28px] inline-flex items-center rounded text-xs font-semibold border cream-border flex-shrink-0"
            style={{ background: sample.bg, color: sample.fg }}>Texto</span>
        )}
      </div>
      {!valid && <p className="mt-1 text-xs danger-text">Escribe un color como #33CA75.</p>}
      {valid && isLight(value) && <p className="mt-1 text-xs text-stone-500 leading-snug">Color claro: los textos encima y los títulos se muestran oscuros para que se lean.</p>}
    </div>
  );
}

export const Textarea = ({ label, className = '', ...rest }) => (
  <label className={`block ${className}`}>
    {label && <span className="block text-xs font-medium text-stone-600 mb-1">{label}</span>}
    <textarea className="field w-full px-3 py-2 rounded-md text-sm outline-none resize-y" rows={3} {...rest} />
  </label>
);

export function Modal({ title, onClose, children, footer }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="bg-white border cream-border w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92dvh] flex flex-col">
        <div className="px-5 py-4 border-b cream-border flex items-center gap-3">
          <div className="font-display text-lg ink flex-1">{title}</div>
          <IconButton Icon={X} label="Cerrar" onClick={onClose} />
        </div>
        <div className="px-5 py-4 overflow-y-auto space-y-3">{children}</div>
        {footer && <div className="px-5 py-3 border-t cream-border flex flex-wrap justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

export function CopyRow({ label, value }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard no disponible, la persona puede seleccionar el texto a mano */ }
  };
  return (
    <div>
      <span className="block text-xs font-medium text-stone-600 mb-1">{label}</span>
      <div className="flex items-center gap-2">
        <div className="flex-1 px-3 py-2 bg-stone-50 border cream-border rounded-md text-sm font-mono truncate select-all">{value}</div>
        <IconButton Icon={copied ? CheckCircle2 : Copy} label={`Copiar ${label.toLowerCase()}`} onClick={copy} />
      </div>
    </div>
  );
}

// Modal que se muestra cada vez que se crea un usuario nuevo (admin, equipo o contacto de
// patrocinador): el mensaje inline se podia perder facil (recarga, scroll, toast que se cierra
// solo) y la clave nunca se vuelve a mostrar, asi que necesita algo que la persona tenga que
// cerrar a proposito.
export function CredentialsModal({ email, password, onClose, title = 'Usuario creado' }) {
  return (
    <Modal title={title} onClose={onClose} footer={<Button kind="primary" onClick={onClose}>Listo, ya la guardé</Button>}>
      <p className="text-sm text-stone-600">Pasale estos datos a la persona para que entre. La clave no se vuelve a mostrar después de cerrar esto.</p>
      <CopyRow label="Email" value={email} />
      <CopyRow label="Clave" value={password} />
    </Modal>
  );
}

export function Toast() {
  const { toast } = useStore();
  if (!toast) return null;
  const err = toast.kind === 'error';
  // El de error es rojo solido con texto blanco en los dos modos: bg-red-700 cambia con .dark
  // (en oscuro es el rojo para leer como texto, claro) y el blanco encima dejaba de leerse.
  return (
    <div role="status" aria-live="polite" className="fixed z-[60] bottom-4 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md">
      <div className={`px-4 py-3 rounded-xl shadow-2xl text-sm flex items-start gap-2.5 ${err ? 'bg-[#B42318] text-[#fff]' : 'ink-bg border on-ink-line'}`}>
        {err ? <AlertCircle size={16} className="mt-0.5 flex-shrink-0" /> : <CheckCircle2 size={16} className="mt-0.5 flex-shrink-0" style={{ color: 'var(--tenant-accent-on-ink)' }} />}
        <span>{toast.text}</span>
      </div>
    </div>
  );
}

const AV = { 7: 'w-7 h-7', 8: 'w-8 h-8', 9: 'w-9 h-9', 10: 'w-10 h-10' };
// brand: 'ink' | 'accent' pinta con el color de la organizacion lavado a su opacidad (.ink-bg,
// .accent-wash), con el texto que contrasta.
const AV_BRAND = { ink: 'ink-bg', accent: 'accent-wash' };
export const Avatar = ({ name, size = 8, color, brand, className = '' }) => (
  <div className={`${AV[size]} rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0 ${brand ? AV_BRAND[brand] : color ? 'text-[#fff]' : 'bg-stone-200 text-stone-700'} ${className}`}
    style={color ? { background: color } : {}}>{initialsOf(name)}</div>
);

// Logo del patrocinador: el archivo real si lo hay, si no las iniciales con el color de su
// paquete (lavado, como la etiqueta del paquete).
export function SponsorLogo({ sponsor, size = 'md' }) {
  const url = useSignedUrl(sponsor.logo_path);
  const dims = { sm: 'w-7 h-7 text-xs rounded-md', md: 'w-9 h-9 text-xs rounded-md', lg: 'w-12 h-12 text-sm rounded-lg', xl: 'w-16 h-16 text-lg rounded-xl' }[size];
  // Fondo blanco de verdad (no el de la tarjeta): los logos suelen venir pensados para blanco.
  if (url) return <img src={url} alt={`Logo de ${sponsor.name}`} className={`${dims} object-contain bg-[#fff] border cream-border flex-shrink-0`} />;
  return (
    <div className={`${dims} font-semibold flex items-center justify-center flex-shrink-0 cat-tag ${tierCat(sponsor.tier)}`}>{sponsor.initials}</div>
  );
}

// Boton que abre el selector de archivos y entrega el archivo elegido.
export function FileButton({ onFile, accept, children, ...rest }) {
  const ref = useRef(null);
  return (
    <>
      <input ref={ref} type="file" accept={accept} className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
      <Button {...rest} onClick={() => ref.current?.click()}>{children}</Button>
    </>
  );
}

// Descarga por URL firmada (10 min). Sin archivo real (datos de ejemplo) queda deshabilitado.
export function DownloadButton({ path, label = 'Descargar' }) {
  const { notify } = useStore();
  const ok = hasFile(path);
  const open = async () => {
    const w = window.open('', '_blank');
    try {
      const u = await signedUrl(path);
      if (w) w.location.href = u; else window.location.href = u;
    } catch {
      if (w) w.close();
      notify('No se pudo abrir el archivo.', 'error');
    }
  };
  return <IconButton Icon={Download} label={ok ? label : 'Archivo de ejemplo, sin descarga'} onClick={open} disabled={!ok} />;
}

export function useBusy() {
  const [busy, setBusy] = useState(false);
  const wrap = (fn) => async (...args) => {
    if (busy) return;
    setBusy(true);
    try { return await fn(...args); } finally { setBusy(false); }
  };
  return [busy, wrap];
}

export const Empty = ({ children }) => (
  <div className="text-sm text-stone-500 text-center py-10 px-4 border border-dashed cream-border rounded-2xl">{children}</div>
);
