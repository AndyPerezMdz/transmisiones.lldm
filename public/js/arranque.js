// Arranque de un clic: abre la cabina y, si esta computadora los usa, la letra en la TV, el Oído y la imagen de OBS.
import { requireSession, roomId, qs } from './db.js';
import { loadRoom } from './live.js';
import { $, mountNav, toast, withDemo } from './ui.js';
import { obsPushUrl } from './obs-vista.js';

const room = roomId();
const KEY = 'cabina-arranque';
const cfg = (() => { try { return { tv: false, oido: false, obs: false, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { tv: false, oido: false, obs: false }; } })();
$('arrTv').checked = cfg.tv; $('arrOido').checked = cfg.oido; $('arrObs').checked = cfg.obs;
const guardar = () => { try { localStorage.setItem(KEY, JSON.stringify({ tv: $('arrTv').checked, oido: $('arrOido').checked, obs: $('arrObs').checked })); } catch {} };
for (const id of ['arrTv', 'arrOido', 'arrObs']) $(id).onchange = guardar;

// La TV va a la segunda pantalla si el navegador deja saber cuáles hay (pide permiso la primera vez).
async function mandarALaTv(w) {
  try {
    if (!('getScreenDetails' in window)) return;
    const d = await window.getScreenDetails();
    const otra = d.screens.find(s => s !== d.currentScreen && !s.isPrimary) || d.screens.find(s => s !== d.currentScreen);
    if (!otra) return;
    w.moveTo(otra.availLeft, otra.availTop);
    w.resizeTo(otra.availWidth, otra.availHeight);
  } catch {}
}

$('arrAbrir').onclick = () => {
  guardar();
  const abrir = [];
  if ($('arrTv').checked) abrir.push(['tv', withDemo('/pantalla', { sala: room }), 'popup,width=1280,height=720']);
  if ($('arrOido').checked) abrir.push(['oido', withDemo('/oido', { sala: room }), '']);
  if ($('arrObs').checked) abrir.push(['obs', obsPushUrl(room), '']);
  let bloqueado = false;
  for (const [k, url, feat] of abrir) {
    const w = window.open(url, 'cabina-' + k + '-' + room, feat);
    if (!w) { bloqueado = true; continue; }
    if (k === 'tv') mandarALaTv(w);
  }
  $('arrBloqueado').hidden = !bloqueado;
  if (bloqueado) return;
  setTimeout(() => { location.href = withDemo('/control', { sala: room }); }, abrir.length ? 600 : 0);
};

(async () => {
  await requireSession();
  mountNav('cabina');
  if (!qs.get('sala')) { $('salaNombre').textContent = 'Elige una sala desde Salas para usar el arranque.'; $('arrAbrir').disabled = true; return; }
  try { const r = await loadRoom(room); $('salaNombre').textContent = r?.name || 'Sala'; } catch (err) { toast(err.message); }
})();
