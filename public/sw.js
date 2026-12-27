// Para que la cabina, los gráficos de OBS y las TVs abran aunque se vaya el internet.
// - La app (páginas, código, estilos, letras, Biblia): primero la red; sin red, la última copia guardada.
//   Así siempre se usa la versión nueva cuando hay internet.
// - Lo que se lee de Supabase (salas, cantos, diseño): igual, red primero y copia de respaldo.
//   Solo lecturas (GET) de la base; nunca inicios de sesión, archivos subidos ni escrituras.
const APP = 'cabina-app-v1', DATOS = 'cabina-datos-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (![APP, DATOS].includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));
// Al cerrar sesión se borra la copia de los datos de la base.
self.addEventListener('message', e => { if (e.data === 'olvidar-datos') e.waitUntil(caches.delete(DATOS)); });

async function redPrimero(req, cache, clave = req) {
  const c = await caches.open(cache);
  try {
    const res = await fetch(req);
    if (res.ok && res.type !== 'opaque') c.put(clave, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const guardada = await c.match(clave, { ignoreVary: true });
    if (guardada) return guardada;
    throw err;
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname === '/sw.js') return;
    // La página se guarda sin su ?sala=…, para que abra con cualquier sala.
    const clave = req.mode === 'navigate' ? new Request(url.origin + url.pathname) : req;
    e.respondWith(redPrimero(req, APP, clave));
  } else if (/\.supabase\.co$/.test(url.hostname) && url.pathname.startsWith('/rest/v1/')) {
    e.respondWith(redPrimero(req, DATOS));
  }
});
