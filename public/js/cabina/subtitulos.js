// Subtítulos en la transmisión: lo que dice el expositor, en vivo, abajo de la pantalla (desde el micrófono o el Oído).
import { $, toast, withDemo } from '../ui.js';
import { cab, g, room, state } from './nucleo.js';

// ---------- Subtítulos en la transmisión ----------
// Lo que se escucha (con Escuchar o con el Oído) sale como subtítulo en OBS. Se manda seguido pero
// sin saturar: como mucho unas 3 veces por segundo, y se borra solo tras unos segundos de silencio.
let subFinales = [], subTimer = null, subBorrar = null, subUltimo = '';
const SUB_MAX = 120;
function recorta(t) {
  t = t.replace(/\s+/g, ' ').trim();
  if (t.length <= SUB_MAX) return t;
  t = t.slice(-SUB_MAX);
  const i = t.indexOf(' ');
  return i > 0 && i < 30 ? t.slice(i + 1) : t;
}
export function subtitulo(texto, final) {
  if (!state.subtitulos?.on || cab.soloVer) return;
  if (final) { subFinales.push(texto); subFinales = subFinales.slice(-3); }
  const t = recorta([...subFinales, final ? '' : texto].join(' '));
  if (t === subUltimo) return;
  subUltimo = t;
  $('subtitulosTexto').textContent = t || 'Esperando voz…';
  clearTimeout(subBorrar);
  subBorrar = setTimeout(() => { subFinales = []; subUltimo = ''; mandarSub(''); $('subtitulosTexto').textContent = 'Esperando voz…'; }, 4500);
  if (subTimer) return;
  subTimer = setTimeout(() => { subTimer = null; mandarSub(subUltimo); }, 320);
}
function mandarSub(texto) {
  if (!state.subtitulos?.on || state.subtitulos.texto === texto) return;
  state.subtitulos = { ...state.subtitulos, texto };
  g.publicar(); // sin volver a dibujar la cabina
}
export function pintaSubtitulos() {
  const on = !!state.subtitulos?.on;
  $('btnSubtitulos').setAttribute('aria-checked', String(on));
  $('btnSubtitulos').textContent = on ? 'Apagar los subtítulos' : 'Subtítulos en la transmisión';
  $('subtitulosBox').hidden = !on;
}
function ponerSubtitulos(on) {
  if (cab.soloVer) return g.commit();
  clearTimeout(subBorrar); subFinales = []; subUltimo = '';
  state.subtitulos = { on, texto: '' };
  $('subtitulosTexto').textContent = cab.listening || cab.oidoVisto ? 'Esperando voz…' : 'Salen en OBS mientras se escucha: presiona Escuchar (o usa el Oído en otra laptop).';
  g.commit();
  if (on) toast('Subtítulos encendidos: lo que se escuche sale en la transmisión.', 'ok');
}
$('btnSubtitulos').onclick = () => ponerSubtitulos(!state.subtitulos?.on);
$('subtitulosDiseno').href = withDemo('/diseno', { sala: room, editar: 'subtitulos' });
$('subtitulosApagar').onclick = () => ponerSubtitulos(false);
for (const b of document.querySelectorAll('dialog [data-cerrar]')) b.onclick = () => b.closest('dialog').close();
