// Fuentes que el admin de plataforma puede elegir para cada organizacion. Todas servidas
// desde la app (paquetes @fontsource, licencia OFL), sin pedirlas a Google. Inter, la de
// EventPlus y la de por defecto, se carga siempre (main.jsx); el resto se pide solo cuando
// una organizacion la usa (import dinamico: cada una es un archivo aparte en el build).
//
// La lista de claves es la misma que public.brand_font_ok() en
// supabase/migrations/0016_brand_admin_only.sql: si agrega una aca, agreguela alla.

export const DEFAULT_FONT = 'inter';
export const DEFAULT_FONT_SIZE = 16;

export const FONTS = [
  { key: 'inter', label: 'Inter', family: "'Inter Variable'", load: () => Promise.resolve() },
  { key: 'roboto', label: 'Roboto', family: "'Roboto Variable'", load: () => import('@fontsource-variable/roboto') },
  { key: 'open-sans', label: 'Open Sans', family: "'Open Sans Variable'", load: () => import('@fontsource-variable/open-sans') },
  { key: 'montserrat', label: 'Montserrat', family: "'Montserrat Variable'", load: () => import('@fontsource-variable/montserrat') },
  {
    key: 'poppins', label: 'Poppins', family: "'Poppins'",
    load: () => Promise.all([import('@fontsource/poppins/400.css'), import('@fontsource/poppins/500.css'), import('@fontsource/poppins/600.css'), import('@fontsource/poppins/700.css')]),
  },
  { key: 'lato', label: 'Lato', family: "'Lato'", load: () => Promise.all([import('@fontsource/lato/400.css'), import('@fontsource/lato/700.css')]) },
  { key: 'nunito', label: 'Nunito', family: "'Nunito Variable'", load: () => import('@fontsource-variable/nunito') },
  { key: 'dm-sans', label: 'DM Sans', family: "'DM Sans Variable'", load: () => import('@fontsource-variable/dm-sans') },
  { key: 'plus-jakarta-sans', label: 'Plus Jakarta Sans', family: "'Plus Jakarta Sans Variable'", load: () => import('@fontsource-variable/plus-jakarta-sans') },
  { key: 'raleway', label: 'Raleway', family: "'Raleway Variable'", load: () => import('@fontsource-variable/raleway') },
  { key: 'work-sans', label: 'Work Sans', family: "'Work Sans Variable'", load: () => import('@fontsource-variable/work-sans') },
  { key: 'lora', label: 'Lora (serif)', family: "'Lora Variable'", load: () => import('@fontsource-variable/lora') },
  { key: 'playfair-display', label: 'Playfair Display (serif)', family: "'Playfair Display Variable'", load: () => import('@fontsource-variable/playfair-display') },
];

// Tamaño base del texto, en px. Todo el texto de la app esta en rem, asi que crece o
// se achica en proporcion (igual que el espaciado, como un zoom).
export const FONT_SIZES = [
  { value: 14, label: 'Pequeño (14 px)' },
  { value: 15, label: 'Mediano (15 px)' },
  { value: 16, label: 'Normal (16 px)' },
  { value: 17, label: 'Grande (17 px)' },
  { value: 18, label: 'Muy grande (18 px)' },
];

export const fontByKey = (key) => FONTS.find((f) => f.key === key) || FONTS[0];
export const fontLabel = (key) => fontByKey(key || DEFAULT_FONT).label;
export const fontSizeLabel = (size) => (FONT_SIZES.find((s) => s.value === Number(size)) || FONT_SIZES[2]).label;
export const isFontSize = (v) => FONT_SIZES.some((s) => s.value === Number(v));
const FALLBACK = 'system-ui, -apple-system, "Segoe UI", sans-serif';
export const fontStack = (key) => `${fontByKey(key).family}, ${FALLBACK}`;

// Carga la fuente (si no estaba) y la deja como la de toda la app, con su tamaño base. Solo
// aplica la ultima que se pidio: si una fuente lenta termina de bajar despues de que llego
// otra organizacion (la de la URL y la del usuario pueden llegar casi juntas), no la pisa.
let lastFont = 0;
export async function applyFont(key, size) {
  const call = ++lastFont;
  const font = fontByKey(key || DEFAULT_FONT);
  try { await font.load(); } catch { /* sin conexion: queda la fuente de respaldo */ }
  if (call !== lastFont) return;
  const root = document.documentElement;
  root.style.setProperty('--font-body', fontStack(font.key));
  root.style.fontSize = `${isFontSize(size) ? Number(size) : DEFAULT_FONT_SIZE}px`;
}
