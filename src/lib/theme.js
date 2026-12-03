import { useSyncExternalStore } from 'react';

// Modo claro u oscuro. Por defecto oscuro (como EventPlus). La eleccion es de cada persona en
// su navegador (localStorage), no de la organizacion. index.html pone la clase .dark antes de
// que cargue React, para que la pagina no parpadee en claro al abrir.
const KEY = 'ep-theme';
const listeners = new Set();

export const getTheme = () => (document.documentElement.classList.contains('dark') ? 'dark' : 'light');

export function setTheme(theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  try { localStorage.setItem(KEY, theme); } catch { /* navegador sin almacenamiento: dura hasta recargar */ }
  listeners.forEach((fn) => fn());
}

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const useTheme = () => useSyncExternalStore(subscribe, getTheme);
