// Fila "Cámaras" de la cabina: los acomodos que se diseñan en la página Cámaras.
// Elegir uno lo pone en state.camaras; la fuente "Cámaras" de OBS mueve las cámaras y el overlay cambia marco y fondo.
import { mandaLaPrueba, normalizar as normalizarCamaras } from '../camaras.js';
import { demo } from '../db.js';
import { loadRoom } from '../live.js';
import { $, toast, withDemo } from '../ui.js';
import { cab, g, practica, room, state } from './nucleo.js';

// ---------- Cámaras: acomodos (se diseñan en la página Cámaras) ----------
// Elegir uno lo pone en state.camaras; la fuente "Cámaras" de OBS mueve las cámaras y el overlay cambia marco y fondo.
export async function cargarCamaras() {
  try { const r = await loadRoom(room); cab.camCfg = normalizarCamaras(r?.design?.camaras); pintaCamaras(); } catch {}
}
export function pintaCamaras() {
  const fila = $('camFila'); if (!fila) return;
  fila.hidden = !cab.camCfg.acomodos.length;
  $('camAjustar').href = withDemo('/camaras', { sala: room });
  const act = state.camaras?.acomodo;
  // La prueba de Diseño → Cámaras manda mientras nadie elija un acomodo aquí después de ella.
  const enPrueba = mandaLaPrueba(state, cab.camCfg);
  fila.hidden = !cab.camCfg.acomodos.length && !enPrueba;
  const firma = JSON.stringify([cab.camCfg.acomodos.map(a => [a.id, a.nombre]), act, cab.fuentesCam, enPrueba]);
  if (fila.dataset.firma === firma) return;
  fila.dataset.firma = firma;
  fila.classList.toggle('sin-obs', !cab.fuentesCam && !practica && !demo);
  fila.title = !cab.fuentesCam && !practica && !demo ? 'La fuente “Cámaras” no está abierta en OBS: el marco y el fondo cambian, pero las cámaras no se mueven solas.' : '';
  const boton = (texto, activo, onclick, title = '') => {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'radio'); b.textContent = texto; b.title = title;
    b.setAttribute('aria-checked', String(activo));
    b.onclick = onclick;
    return b;
  };
  $('camBotones').replaceChildren(
    // Sin acomodo: quita el marco y el fondo de la transmisión; las cámaras se quedan donde están.
    boton('Sin marco', !enPrueba && !act, () => ponerAcomodo(null), 'Quita el marco y el fondo de la transmisión. Las cámaras se quedan como están en OBS.'),
    ...(enPrueba ? [boton('Prueba de Diseño', true, () => {}, 'Es la prueba de Diseño → Cámaras (Probar en OBS). Elige “Sin marco” u otro acomodo para quitarla.')] : []),
    ...cab.camCfg.acomodos.map(a => { const b = boton(a.nombre, !enPrueba && a.id === act, () => ponerAcomodo(a)); b.dataset.acomodo = a.id; return b; }));
}
function ponerAcomodo(a) {
  // Siempre después de la prueba de Diseño (aunque el reloj de esta computadora vaya atrasado): así la quita.
  state.camaras = { acomodo: a ? a.id : null, at: Math.max(Date.now(), (cab.camCfg.prueba?.at || 0) + 1) };
  g.commit();
  if (!a) toast('Sin marco: se quitó el marco y el fondo de la transmisión. Las cámaras se quedan como están.', 'ok');
}
addEventListener('focus', cargarCamaras);
setInterval(cargarCamaras, 30000);
if ('BroadcastChannel' in window) new BroadcastChannel('cabina-en-vivo:' + room).addEventListener('message', e => {
  if (e.data?.type === 'design') { cab.camCfg = normalizarCamaras(e.data.design?.camaras); pintaCamaras(); }
});
