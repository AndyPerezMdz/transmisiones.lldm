// Reporte de errores: si algo truena en el navegador, se guarda en la tabla "errores" de Supabase
// (se ven en el panel de Supabase). Máximo 5 por página y sin repetir el mismo mensaje.
import { demo, supa } from './db.js';
import { paginaSinSecretos, sinSecretos as limpiar } from './secretos.js';

const vistos = new Set();
let enviados = 0;
async function reportar(mensaje, detalle = '') {
  mensaje = limpiar(mensaje || 'Error sin mensaje').slice(0, 1000);
  detalle = limpiar(detalle);
  if (demo || enviados >= 5 || vistos.has(mensaje)) return;
  if (/ResizeObserver loop|Script error\.?$|extension:\/\//i.test(mensaje + ' ' + detalle)) return;
  vistos.add(mensaje); enviados++;
  try {
    const sb = await supa();
    const { data: { session } } = await sb.auth.getSession();
    await sb.from('errores').insert({
      mensaje, detalle: detalle.slice(0, 4000),
      pagina: paginaSinSecretos(location).slice(0, 300),
      navegador: navigator.userAgent.slice(0, 300),
      user_id: session?.user?.id || null
    });
  } catch {} // si no hay internet, no hay nada que hacer
}
addEventListener('error', e => reportar(e.message, (e.filename || '') + ':' + (e.lineno || '') + '\n' + (e.error?.stack || '')));
addEventListener('unhandledrejection', e => reportar(e.reason?.message || String(e.reason), e.reason?.stack || ''));
export { reportar };
