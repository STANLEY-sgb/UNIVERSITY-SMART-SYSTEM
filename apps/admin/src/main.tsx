import '@kiu/ui/tokens.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { initTheme } from '@kiu/ui';
import { App } from './App';

// colour mode (warm cream unless this device chose another) and role colours, before the first paint
initTheme();

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);

// Installable and loads with no network (same pattern as the wallet and reader).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).then(() => navigator.serviceWorker.ready).then((reg) => {
      const urls = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.startsWith(location.origin));
      reg.active?.postMessage({ type: 'CACHE', urls: [...new Set([location.href, ...urls])] });
    });
  });
}
