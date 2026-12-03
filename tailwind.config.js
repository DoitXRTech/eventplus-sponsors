import colors from 'tailwindcss/colors';
import plugin from 'tailwindcss/plugin';

// Modo claro y oscuro sin reescribir cada pantalla: las clases de color que usa la app
// (white, stone, red, emerald, amber, orange) apuntan a variables CSS, y la clase .dark en
// <html> cambia sus valores. Asi bg-white es "la tarjeta" y text-stone-500 "el texto
// secundario" en los dos modos. Para un blanco de verdad (logos, texto sobre un color fijo)
// se usa #fff literal (bg-[#fff], text-[#fff]).
//
// Neutros con el tono de EventPlus (grises apenas verdosos, ver admin-eventplus/DESIGN.md).
// En oscuro la escala se invierte: 50 es el relleno mas sutil sobre la tarjeta y 900 el
// texto principal. 500 es el texto secundario y pasa AA (4.5:1) sobre fondo y tarjeta.
const NEUTRAL_LIGHT = {
  50: '#F3F6F4', 100: '#ECF0ED', 200: '#E0E6E2', 300: '#D0D7D3', 400: '#99A09C',
  500: '#5C635F', 600: '#4A504C', 700: '#373C39', 800: '#232624', 900: '#131514', 950: '#080808',
};
const NEUTRAL_DARK = {
  50: '#2A2B2E', 100: '#303236', 200: '#3B3D42', 300: '#4B4E54', 400: '#73777D',
  500: '#9EA2A7', 600: '#B6BABE', 700: '#CDD0D3', 800: '#E2E4E6', 900: '#F1F2F3', 950: '#FAFAFA',
};
// Superficie de tarjetas y campos (la clase "white"). En oscuro, el gris de las tarjetas de
// EventPlus (blanco al 12% sobre #080808).
const SURFACE = { light: '#FFFFFF', dark: '#222326' };
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const TINTED = ['red', 'emerald', 'amber', 'orange'];

const channels = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
};
const ref = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;
const scale = (name) => Object.fromEntries(SHADES.map((s) => [s, ref(`${name}-${s}`)]));

function vars(mode) {
  const out = { '--c-white': channels(SURFACE[mode]) };
  const neutral = mode === 'light' ? NEUTRAL_LIGHT : NEUTRAL_DARK;
  SHADES.forEach((s) => { out[`--c-stone-${s}`] = channels(neutral[s]); });
  // Colores de estado: en oscuro, la escala de Tailwind al reves (50 <-> 950), asi un
  // fondo red-50 queda oscuro y un texto red-700 queda claro.
  TINTED.forEach((c) => SHADES.forEach((s, i) => {
    const from = mode === 'light' ? s : SHADES[SHADES.length - 1 - i];
    out[`--c-${c}-${s}`] = channels(colors[c][from]);
  }));
  return out;
}

export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        white: ref('white'),
        black: '#000000',
        stone: scale('stone'),
        ...Object.fromEntries(TINTED.map((c) => [c, scale(c)])),
      },
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      addBase({ ':root': vars('light'), 'html.dark': vars('dark') });
    }),
  ],
};
