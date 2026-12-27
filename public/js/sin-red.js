// Registra el service worker (sw.js): guarda la app y lo último que se leyó de la base para que
// abra aunque se vaya el internet. Lo cargan todas las páginas (por ui.js y live.js).
// Solo en https (en la computadora de desarrollo estorbaría: siempre se quiere lo más nuevo).
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});

export function olvidarDatosGuardados() {
  try { navigator.serviceWorker?.controller?.postMessage('olvidar-datos'); } catch {}
}
