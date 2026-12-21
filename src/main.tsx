import { installDynamicImportRecovery } from '@/services/pwa/chunkRecovery';
import '@/services/pwa/installPrompt';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './styles/althea-brand.css';
import './styles/althea-components.css';
import './styles/althea-fonts.css';
import './styles/althea-mobile-stitch.css';
import './styles/althea-tokens.css';

// Recupera sesiones que quedaron abiertas durante un deploy: si Vite no puede
// descargar un chunk viejo, recarga una sola vez para obtener el HTML vigente.
// La marca vive en sessionStorage y evita bucles si el recurso sigue fallando.
installDynamicImportRecovery(window);

// Arranque en paralelo (spec 029 · M2/M3): dispara la cadena de Firebase y el
// chunk de Inicio mientras el gate renderiza. App.tsx importa los mismos
// módulos (mismo specifier → dedupe ESM); fire-and-forget, sin cambios de
// semántica del gate. (Spec 030 probó además modulepreload de HTML para
// adelantar la descarga: medido, el gate es restore-bound y no de red — sin
// ganancia —, se descartó.)
import('@/services/firebase/config').catch(() => {});
import('@/pages/Inicio').catch(() => {});
// Migración legacy -> modelo oficial (una vez, idempotente, sin borrar datos).
import('@/services/training/migrate')
  .then(async ({ migrateLegacyTrainingData, wasMigratedV5 }) => {
    try {
      if (!wasMigratedV5()) {
        await migrateLegacyTrainingData();
      }
    } catch {
      /* noop */
    }
  })
  .catch(() => {});
// Registro manual del SW (injectRegister: false): un SW nuevo espera y solo
// se activa al presionar el botón ⟳ del encabezado. Sin recargas automáticas.
// `/sw.js` solo existe en el build (vite-plugin-pwa); en `vite dev` no hay SW
// y `/sw.js` cae al fallback SPA (`index.html` `text/html` → error MIME).
// Registrar solo en producción; no afecta sesión/datos (registro ya `.catch`).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      // Apps ya instaladas: forzar revisión del SW + manifest; si hay build
      // nuevo, `applyUpdate` (⟳) activa el SW en espera y recarga. No es
      // despliegue; solo revisa actualizaciones de la app. Silencia errores.
      .then(reg => {
        void reg.update().catch(() => {});
      })
      .catch(() => {});
  });
}
// Pide almacenamiento durable: protege los datos locales (IndexedDB) de ser
// evictados por presión de espacio. Best-effort; browsers sin soporte lo ignoran.
// R3: persist() es una promesa — un rechazo (denegado/sin soporte) no debe
// quedar como unhandled rejection ni bloquear el arranque. Pedir ≠ tener.
void navigator.storage?.persist?.()?.catch(() => {});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
