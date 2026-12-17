// Solo en el origen legado (Netlify): al desplegar código nuevo, el SW anterior
// dejaría la app vieja en caché esperando que el usuario toque "⟳". Acá el SW
// nuevo toma control de inmediato y recarga las pestañas para que corra la app
// nueva (que migra los datos locales y redirige a pages.dev). En pages.dev no
// hace nada: allí el SW sigue en modo prompt.
if (self.location.hostname === 'altheafit.netlify.app') {
  self.addEventListener('install', () => {
    self.skipWaiting();
  });
  self.addEventListener('activate', event => {
    event.waitUntil(
      (async () => {
        await self.clients.claim();
        const windows = await self.clients.matchAll({ type: 'window' });
        await Promise.all(windows.map(w => w.navigate(w.url).catch(() => undefined)));
      })()
    );
  });
}
