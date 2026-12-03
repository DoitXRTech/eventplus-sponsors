import React from 'react';
import { createRoot } from 'react-dom/client';
// Inter (la fuente de EventPlus y la de por defecto), servida desde la app (OFL). Las demas
// fuentes que puede elegir una organizacion se cargan solo si las usa: src/lib/fonts.js.
import '@fontsource-variable/inter';
import './index.css';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(<App />);
