// Orden del culto (lo arma quien prepara; se palomea solo al poner cada cosa), "Lo que sigue"
// y la vista previa: así saldría lo que sigue, sin tocar lo que está al aire.
import { icon } from '../icons.js';
import { esCompleto } from '../modo.js';
import { hoy } from '../registro.js';
import { $, toast, withDemo } from '../ui.js';
import { cab, el, g, room, state } from './nucleo.js';

// ---------- Orden del culto, lo que sigue y la vista previa ----------
// El orden vive en el estado de la sala (lo ven todas las cabinas); se va palomeando solo al poner cada cosa.
const ORDEN_KEY = 'cabina-orden:' + room;
const pasos = () => state.orden?.pasos || [];
const siguePaso = () => pasos().find(p => !p.hecho) || null;
export function palomear(key) { const p = pasos().find(x => !x.hecho && x.key && x.key === key); if (p) p.hecho = true; }
// Un renglón del orden: con número (Himno 25, Coro 7, Juan 3:16) se busca para poderlo poner; sin número solo marca el paso.
function interpretar(linea) {
  const texto = linea.trim().slice(0, 120);
  if (!texto) return null;
  let ref = null;
  if (/\d/.test(texto) && cab.catalog) {
    const r = cab.catalog.search(texto)[0];
    if (r) { ref = { ...r }; delete ref.slides; delete ref.banner; }
  }
  return { texto, label: ref ? ref.label : texto, ref, key: ref?.key || null, hecho: false };
}
// Lo que sigue: el siguiente paso del orden; si no hay orden, lo primero de Para después.
function loQueSigue() {
  const p = siguePaso();
  if (p) return { tipo: 'orden', paso: p, ref: p.ref, label: p.label };
  const c = (state.cola || [])[0];
  return c ? { tipo: 'cola', c, ref: c.ref, label: c.label } : null;
}
export function ponerLoQueSigue() {
  const s = loQueSigue(); if (!s) return;
  if (cab.soloVer) return g.commit();
  if (s.tipo === 'cola') { state.cola = state.cola.filter(x => x !== s.c); return g.actions.air(s.c.ref); }
  if (s.ref) { g.actions.air(s.ref); if (s.ref.kind !== 'theme' && !s.paso.hecho) { s.paso.hecho = true; g.commit(); } }
  else { s.paso.hecho = true; g.commit(); }
}
export function pintaOrden() {
  const ol = $('ordenPasos'); ol.replaceChildren();
  const sig = siguePaso(), ahora = state.item?.key;
  for (const p of pasos()) {
    const li = el('li', 'paso' + (p.hecho ? ' hecho' : '') + (p.saltado ? ' saltado' : '') + (p.key && p.key === ahora && !state.blank ? ' ahora' : '') + (p === sig ? ' sigue' : ''), p.label);
    li.title = p.ref ? (previoOn() ? 'Verlo en el Previo' : 'Ponerlo') : p.hecho ? 'Quitarle la palomita' : 'Marcarlo como hecho';
    li.onclick = () => clicPaso(p);
    ol.append(li);
  }
  if (!pasos().length) ol.append(el('li', 'orden-vacio', 'Todavía no hay orden. Ármalo para ir poniendo todo con "Poner lo que sigue".'));
  $('ordenEditar').textContent = pasos().length ? 'Editar' : 'Armar el orden';
  ol.querySelector('.sigue, .ahora')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  const s = loQueSigue();
  $('sigueFila').hidden = !s;
  if (s) {
    $('sigueDe').textContent = s.tipo === 'orden' ? 'Sigue · del orden del culto' : 'Sigue · de Para después';
    $('sigueTxt').textContent = s.label + (s.tipo === 'orden' && !s.ref ? ' (solo se marca)' : '');
    $('sigueSaltar').textContent = s.tipo === 'orden' ? 'Saltar' : 'Quitar';
    $('siguePoner').textContent = s.tipo === 'orden' && !s.ref ? 'Ya pasó' : 'Poner lo que sigue';
  }
  pintaPrevio();
}
function clicPaso(p) {
  if (cab.soloVer) return g.commit();
  if (p.ref) {
    if (previoOn()) { previoFijo = p.ref; pintaPrevio(); }
    else g.actions.air(p.ref);
  } else { p.hecho = !p.hecho; p.saltado = false; g.commit(); }
}
$('siguePoner').onclick = ponerLoQueSigue;
$('sigueSaltar').onclick = () => {
  const s = loQueSigue(); if (!s) return;
  if (s.tipo === 'cola') state.cola = state.cola.filter(x => x !== s.c);
  else { s.paso.hecho = true; s.paso.saltado = true; }
  g.commit();
};
// Editor del orden: un paso por renglón.
const ordenDlg = $('ordenDlg');
function vistaOrden() {
  const lineas = $('ordenTexto').value.split('\n').map(interpretar).filter(Boolean);
  $('ordenVista').replaceChildren(...lineas.map(p => el('li', p.ref ? 'con-ref' : 'marca', p.ref ? p.label : p.texto + ' · solo se marca')));
  let ant = null; try { ant = JSON.parse(localStorage.getItem(ORDEN_KEY) || 'null'); } catch {}
  $('ordenAnterior').hidden = !ant?.texto || ant.texto.trim() === $('ordenTexto').value.trim();
}
let vistaTimer;
$('ordenTexto').addEventListener('input', () => { clearTimeout(vistaTimer); vistaTimer = setTimeout(vistaOrden, 250); });
$('ordenEditar').onclick = () => {
  if (cab.soloVer) return g.commit();
  $('ordenTexto').value = pasos().map(p => p.texto || p.label).join('\n');
  vistaOrden(); ordenDlg.showModal(); $('ordenTexto').focus();
};
$('ordenAnterior').onclick = () => { try { $('ordenTexto').value = JSON.parse(localStorage.getItem(ORDEN_KEY)).texto; } catch {} vistaOrden(); };
$('ordenReiniciar').onclick = () => { for (const p of pasos()) { p.hecho = false; p.saltado = false; } g.commit(); toast('Listo: el orden empieza de nuevo.', 'ok'); };
ordenDlg.addEventListener('close', () => {
  if (ordenDlg.returnValue !== 'ok') return;
  const antes = [...pasos()];
  state.orden = { pasos: $('ordenTexto').value.split('\n').map(interpretar).filter(Boolean).slice(0, 60).map(p => {
    // Un renglón que ya estaba conserva su palomita.
    const i = antes.findIndex(a => (a.texto || a.label) === p.texto);
    if (i < 0) return p;
    const [a] = antes.splice(i, 1);
    return { ...p, hecho: a.hecho, saltado: a.saltado };
  }) };
  try { localStorage.setItem(ORDEN_KEY, JSON.stringify({ texto: $('ordenTexto').value, fecha: hoy() })); } catch {}
  g.commit();
});

// Previo (como el modo estudio de OBS): así saldría lo que escogiste en el buscador, en el orden
// o lo que sigue, antes de ponerlo. Viaja solo a esta computadora; nunca sale a OBS ni a las TVs.
const PREVIO_KEY = 'cabina-previo';
function previoOn() { if (!esCompleto()) return false; try { return localStorage.getItem(PREVIO_KEY) !== '0'; } catch { return true; } }
let previoFijo = null, previoRef = null, previoEstado = null, previoFirma = '', previoTimer;
const bcPrevio = 'BroadcastChannel' in window ? new BroadcastChannel('cabina-en-vivo:previo:' + room) : null;
bcPrevio?.addEventListener('message', e => { if (e.data?.type === 'hello' && previoEstado) bcPrevio.postMessage({ type: 'state', state: previoEstado }); });
function refPrevio() {
  const ahora = state.item?.key, nuevo = r => r && r.key !== ahora;
  if ($('search').value.trim() && nuevo(cab.results[cab.sel])) return { ref: cab.results[cab.sel], de: 'busqueda' };
  if (nuevo(previoFijo)) return { ref: previoFijo, de: 'orden' };
  const s = loQueSigue();
  return nuevo(s?.ref) ? { ref: s.ref, de: 'sigue' } : null;
}
export function pintaPrevio() { clearTimeout(previoTimer); previoTimer = setTimeout(pintaPrevioYa, 80); }
function pintaPrevioYa() {
  // Como las demás opciones del menú: ícono a la izquierda, el texto y, a la derecha, si está prendida.
  const on = previoOn(), pt = $('previoToggle');
  pt.setAttribute('role', 'menuitemcheckbox'); pt.setAttribute('aria-checked', String(on));
  pt.replaceChildren(icon('ojo', { size: 16 }), el('span', '', 'Vista previa antes del aire'), el('span', 'menu-estado' + (on ? ' on' : ''), on ? 'Sí' : 'No'));
  const r = previoOn() && cab.catalog && !cab.soloVer ? refPrevio() : null;
  const item = r ? cab.catalog.resolve(r.ref) : null;
  const box = $('previo');
  box.hidden = !item; document.body.classList.toggle('con-previo', !!item);
  previoRef = item ? r.ref : null;
  if (!item) return;
  if (!box.querySelector('iframe')) {
    const f = document.createElement('iframe'); f.title = 'Previo: así saldría'; f.tabIndex = -1;
    f.src = withDemo('/overlay', { sala: room, preview: 'cam', previo: '1' }); box.prepend(f);
  }
  $('previoQue').textContent = (r.de === 'sigue' ? 'Sigue: ' : '') + item.label;
  const firma = item.key + '|' + (state.item?.key || '') + '|' + g.LT_TIPOS.filter(g.ltOn).join(',') + '|' + state.blank;
  if (firma === previoFirma) return;
  previoFirma = firma;
  // Así quedaría la transmisión si lo pones (sin tocar lo que está al aire de verdad).
  const s = structuredClone(state);
  if (!(item.kind === 'theme' && s.item && s.item.kind !== 'theme')) { s.item = item; s.index = 0; s.blank = false; }
  const t = g.TYPE_OF[item.kind];
  if (t && s.settings.showBanner !== false) {
    if (t === 'himno' && s.letreros.coro) s.letreros.coro.visible = false;
    if (t === 'coro' && s.letreros.himno) s.letreros.himno.visible = false;
    s.letreros[t] = { ...(s.letreros[t] || {}), visible: true, tag: item.banner.tag, title: item.banner.title, until: 0, seq: (s.letreros[t]?.seq || 0) + 1 };
  }
  s.rev = Date.now();
  previoEstado = s;
  bcPrevio?.postMessage({ type: 'state', state: s });
}
$('previoPoner').onclick = () => {
  if (!previoRef) return;
  const ref = previoRef;
  if (previoFijo && ref === previoFijo) previoFijo = null;
  g.actions.air(ref);
};
$('previoToggle').onclick = () => {
  try { localStorage.setItem(PREVIO_KEY, previoOn() ? '0' : '1'); } catch {}
  previoFirma = ''; pintaPrevio();
  toast(previoOn() ? 'Vista previa prendida: verás lo que sigue antes de ponerlo.' : 'Vista previa apagada.', 'info');
};
$('search').addEventListener('input', () => { previoFijo = null; });
addEventListener('preferencias', e => { if (e.detail.cambiadas.includes(PREVIO_KEY)) { previoFirma = ''; pintaPrevio(); } });
