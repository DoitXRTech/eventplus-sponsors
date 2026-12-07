import React, { useEffect } from 'react';
import { ArrowRight } from 'lucide-react';
import { orgAssetUrl, DEFAULT_COLORS, DEFAULT_OPACITY, OPACITIES, opacityOf } from '../lib/tenant.jsx';
import { FONTS, FONT_SIZES, fontLabel, fontSizeLabel, fontByKey, fontStack, DEFAULT_FONT, DEFAULT_FONT_SIZE } from '../lib/fonts.js';
import { Select } from '../ui.jsx';

// Piezas compartidas entre Configuracion (el equipo ve su marca y sugiere cambios) y el
// panel del admin de plataforma (edita la marca y revisa las sugerencias).

export const BRAND_FIELDS = [
  ['logo_path', 'Logo'],
  ['favicon_path', 'Favicon'],
  ['color_primary', 'Color principal'],
  ['color_accent', 'Color de acento'],
  ['color_opacity', 'Opacidad de los colores'],
  ['font_family', 'Fuente'],
  ['font_size', 'Tamaño de letra'],
];

// Valor efectivo de cada campo (null en la base = el de por defecto de la app).
export const brandValue = (org, key) => {
  const v = org?.[key];
  if (key === 'color_primary') return v || DEFAULT_COLORS.colorPrimary;
  if (key === 'color_accent') return v || DEFAULT_COLORS.colorAccent;
  if (key === 'font_family') return v || DEFAULT_FONT;
  if (key === 'font_size') return v || DEFAULT_FONT_SIZE;
  if (key === 'color_opacity') return opacityOf(v ?? DEFAULT_OPACITY);
  return v || null;
};

// Opacidad de los colores (0020): 20 % es la de EventPlus y 100 % el color lleno.
export const opacityLabel = (v) => {
  const n = opacityOf(v);
  if (n === DEFAULT_OPACITY) return `${n} % (como EventPlus)`;
  if (n === 100) return '100 % (color lleno)';
  return `${n} %`;
};

// La lista fija mas el valor actual, si es otro (admin-console acepta cualquiera de 10 a 100).
export const OpacitySelect = ({ value, onChange, label = 'Opacidad de los colores', ...rest }) => {
  const options = [...new Set([...OPACITIES, opacityOf(value)])].sort((a, b) => a - b);
  return <Select label={label} value={String(opacityOf(value))} onChange={onChange} {...rest} options={options.map((o) => ({ value: String(o), label: opacityLabel(o) }))} />;
};

export const OPACITY_HELP = 'Los dos colores se usan como fondo con esta opacidad: la tarjeta destacada del inicio y del portal, los avisos, los mensajes propios en la conversación, los globitos con números y la inicial. 20 % es como los botones de EventPlus; 100 % es el color lleno.';

// Carga la fuente solo para una muestra (no cambia la de la app). El navegador la aplica
// solo cuando termina de bajar: no hace falta estado.
export function useFontPreview(key) {
  useEffect(() => { fontByKey(key).load().catch(() => {}); }, [key]);
}

export function FontSample({ fontKey, size, className = '' }) {
  useFontPreview(fontKey);
  return (
    <div className={`rounded-md border cream-border bg-stone-50 px-3 py-2 ${className}`}
      style={{ fontFamily: fontStack(fontKey), fontSize: `${size || DEFAULT_FONT_SIZE}px` }}>
      <div className="font-semibold leading-tight">Patrocinios del evento</div>
      <div className="text-stone-600 leading-snug" style={{ fontSize: '0.875em' }}>Así se leen los textos con esta fuente y este tamaño.</div>
    </div>
  );
}

export const FontSelect = ({ value, onChange, label = 'Fuente', ...rest }) => (
  <Select label={label} value={value} onChange={onChange} {...rest} options={FONTS.map((f) => ({ value: f.key, label: f.key === DEFAULT_FONT ? `${f.label} (por defecto)` : f.label }))} />
);

export const FontSizeSelect = ({ value, onChange, label = 'Tamaño de letra', ...rest }) => (
  <Select label={label} value={String(value)} onChange={onChange} {...rest} options={FONT_SIZES.map((s) => ({ value: String(s.value), label: s.label }))} />
);

const Swatch = ({ color }) => (
  <span className="inline-flex items-center gap-1.5 text-xs font-mono">
    <span className="w-5 h-5 rounded border cream-border flex-shrink-0" style={{ background: color }} />{color}
  </span>
);

const Img = ({ path, alt, small }) => (path
  ? <img src={orgAssetUrl(path)} alt={alt} className={`${small ? 'w-6 h-6' : 'w-10 h-10'} rounded object-contain bg-[#fff] border cream-border flex-shrink-0`} />
  : <span className="text-xs text-stone-500">Sin {alt.toLowerCase()}</span>);

// Como se muestra el valor de un campo de marca. small: version chica ("Antes: ...").
export function BrandValue({ field, value, small }) {
  if (field === 'logo_path') return <Img path={value} alt="Logo" small={small} />;
  if (field === 'favicon_path') return <Img path={value} alt="Favicon" small />;
  if (field === 'color_primary' || field === 'color_accent') return <Swatch color={value} />;
  if (field === 'font_family') return <span className="text-sm" style={{ fontFamily: fontStack(value) }}>{fontLabel(value)}</span>;
  if (field === 'font_size') return <span className="text-sm">{fontSizeLabel(value)}</span>;
  if (field === 'color_opacity') return <span className="text-sm">{opacityLabel(value)}</span>;
  return <span className="text-sm">{String(value ?? '')}</span>;
}

// Lista de lo que cambia una sugerencia: valor actual -> valor propuesto.
export function BrandChangeList({ changes, current }) {
  const keys = BRAND_FIELDS.filter(([k]) => Object.prototype.hasOwnProperty.call(changes || {}, k));
  if (!keys.length) return <div className="text-sm text-stone-500">Sin cambios.</div>;
  return (
    <div className="divide-y divide-stone-100">
      {keys.map(([k, label]) => (
        <div key={k} className="py-2 grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-1.5 sm:gap-3 items-center">
          <div className="text-xs text-stone-500">{label}</div>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {current && <><BrandValue field={k} value={brandValue(current, k)} /><ArrowRight size={14} className="text-stone-400 flex-shrink-0" aria-label="pasa a" /></>}
            <BrandValue field={k} value={changes[k]} />
          </div>
        </div>
      ))}
    </div>
  );
}

export const REQUEST_STATUS = {
  pendiente: { label: 'Esperando revisión', tone: 'warn' },
  aprobada: { label: 'Aprobada', tone: 'ok' },
  rechazada: { label: 'Rechazada', tone: 'danger' },
  retirada: { label: 'Retirada', tone: 'neutral' },
};
