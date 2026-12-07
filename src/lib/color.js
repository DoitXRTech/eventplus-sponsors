// Contraste de colores de marca (formula de WCAG 2). Cada organizacion elige sus colores
// libremente; de aca salen las variantes que se pueden leer: que texto va encima de cada
// color (blanco u oscuro) y que version del color se usa como texto sobre fondos claros.

export const DARK = '#080808';
export const LIGHT = '#FFFFFF';
// Fondos de la app en cada modo (mismos valores que index.css y tailwind.config.js): la
// pagina y las tarjetas. Los colores de marca se ajustan para leerse sobre estos.
export const PAGE = { light: '#F6F8F7', dark: '#080808' };
export const CARD = { light: '#FFFFFF', dark: '#222326' };
const SURFACE = PAGE.light;

export const isHex = (v) => typeof v === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim());

const rgb = (hex) => {
  let h = hex.trim().slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const linear = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const luminance = (color) => {
  const [r, g, b] = rgb(color).map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

// Color en CIELAB (D65), para medir cuanto se distinguen dos colores a la vista: el contraste
// de WCAG solo mira la luminancia, y un rojo o un azul sobre la tarjeta oscura se ven por su
// tono aunque tengan casi la misma luminancia.
const lab = (color) => {
  const [r, g, b] = rgb(color).map(linear);
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
};
// Diferencia de color (CIE76): ~2 apenas se nota, 6 o mas se ve sin buscarla.
export const deltaE = (a, b) => { const [p, q] = [lab(a), lab(b)]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// a mezclado con b en proporcion w (0 = a, 1 = b).
export const mix = (a, b, w) => { const [x, y] = [rgb(a), rgb(b)]; return hex(x.map((v, i) => v + (y[i] - v) * w)); };

// Texto que va encima de un fondo de este color: el que mas contraste tenga.
export const onColor = (bg) => (contrast(bg, LIGHT) >= contrast(bg, DARK) ? LIGHT : DARK);
export const isLight = (bg) => onColor(bg) === DARK;

// El color usado como texto sobre fondos claros: se oscurece (hacia DARK) solo lo necesario
// para llegar a 4.5:1, asi conserva el tono de la marca; uno muy claro termina casi negro.
export function readableText(color, bg = SURFACE, min = 4.5) {
  for (let i = 0; i <= 20; i++) {
    const c = mix(color, DARK, i / 20);
    if (contrast(c, bg) >= min) return c;
  }
  return DARK;
}

// Igual que readableText, pero sobre cualquier fondo: sobre uno oscuro el color se aclara
// (hacia blanco) en vez de oscurecerse. Lo usa el modo oscuro.
export function readableOn(color, bg, min = 4.5) {
  const target = isLight(bg) ? DARK : LIGHT;
  for (let i = 0; i <= 20; i++) {
    const c = mix(color, target, i / 20);
    if (contrast(c, bg) >= min) return c;
  }
  return target;
}

// El color al 20% sobre un fondo: el "lavado" de los botones y estados de EventPlus.
export const wash = (color, alpha = 0.2) => { const [r, g, b] = rgb(color); return `rgba(${r}, ${g}, ${b}, ${alpha})`; };
export const washOver = (bg, color, alpha = 0.2) => mix(bg, color, alpha);

// Diferencia minima (deltaE) entre un lavado y los fondos sobre los que va. Con un color casi
// igual al fondo (negro en modo oscuro, gris o celeste muy claro en modo claro) el globito, la
// inicial o la tarjeta destacada desaparecian: el negro al 20 % sobre la tarjeta oscura da 2.6.
const MIN_SEPARATION = 6;
// also: otros fondos de los que se tiene que distinguir, ademas de base (ej. el color principal
// se mezcla sobre la pagina pero tambien va adentro de tarjetas, en los mensajes del chat).
function separated(base, color, alpha, also = []) {
  const apart = (b) => [base, ...also].every((x) => deltaE(b, x) >= MIN_SEPARATION);
  // Primero se sube la opacidad lo justo para que se vea (conserva el tono de la marca)...
  for (let a = alpha; a < 1; a += 0.05) {
    const b = mix(base, color, a);
    if (apart(b)) return b;
  }
  if (apart(color)) return mix(base, color, 1);
  // ...y si ni el color lleno alcanza (blanco sobre blanco), el fondo se corre hacia el otro
  // extremo: queda gris, como una pastilla neutra.
  const away = isLight(base) ? DARK : LIGHT;
  for (let i = 1; i <= 20; i++) {
    const b = mix(base, away, i / 40);
    if (apart(b)) return b;
  }
  return mix(base, away, 0.5);
}

// Un color de marca "lavado" como fondo, opaco: el color sobre base (la tarjeta del modo) a esa
// opacidad (0 a 1), reforzada si hace falta para que se distinga de la tarjeta. En tonos medios
// ni el texto blanco ni el oscuro llegan a 4.5:1 (por ejemplo, un verde al 60 % en modo oscuro
// da 4.49); ahi el fondo se corre apenas hacia el lado contrario del texto hasta que llegue.
export function washBg(base, color, alpha, also = []) {
  const bg = separated(base, color, alpha, also);
  const fg = onColor(bg);
  const away = fg === LIGHT ? DARK : LIGHT;
  for (let i = 0; i <= 10; i++) {
    const b = mix(bg, away, i / 40);
    if (contrast(fg, b) >= 4.5) return b;
  }
  return mix(bg, away, 0.25);
}

// Fondo apenas distinto del color de marca (item activo o con hover en la sidebar) que no
// le baje el contraste al texto de encima: se corre hacia el color del texto, y si eso lo
// deja por debajo de 4.5:1 (marca de tono medio), hacia el lado contrario.
export function shadeOn(bg, w) {
  const fg = onColor(bg);
  const toward = mix(bg, fg, w);
  return contrast(toward, fg) >= 4.5 ? toward : mix(bg, fg === DARK ? LIGHT : DARK, w);
}

// Texto secundario sobre un fondo de marca: el texto principal atenuado hacia el fondo,
// sin bajar de 4.5:1.
export function mutedOn(bg) {
  const fg = onColor(bg);
  for (let i = 8; i >= 0; i--) {
    const c = mix(fg, bg, i / 20);
    if (contrast(c, bg) >= 4.5) return c;
  }
  return fg;
}
