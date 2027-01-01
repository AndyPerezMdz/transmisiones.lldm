// Cabina → Video: un video de YouTube en pantalla completa en OBS y en las TVs (lo dibuja js/video-aire.js).
// Se guarda en state.video = { id, titulo, inicio, seq }. "A una hora" lo deja listo y arranca solo.
import { $, toast } from '../ui.js';
import { idDeYoutube, tituloDeCodigo, horaAInicio } from '../video-aire.js';
import { g, state } from './nucleo.js';
import { registrar, hora } from './registro.js';

const enlace = $('vidEnlace'), titulo = $('vidTitulo'), horaEl = $('vidHora');
let cuando = 'ahora';

const nombreDe = v => v?.titulo || 'Video de YouTube';
function faltaTexto(ms) {
  const m = Math.round(ms / 60000);
  return m < 1 ? 'en menos de un minuto' : m < 60 ? `en ${m} min` : `en ${Math.floor(m / 60)} h ${m % 60} min`;
}
// "Al aire" del video (en su pestaña y como ficha en Al aire).
export function textoVideo(v = state.video) {
  if (!v) return '';
  const falta = v.inicio - Date.now();
  return falta > 0 ? `${nombreDe(v)} · empieza a las ${hora(v.inicio)} (${faltaTexto(falta)})` : `${nombreDe(v)} · al aire desde las ${hora(v.inicio)}`;
}
export function quitarVideo() {
  if (!state.video) return;
  state.video = null; g.commit();
  toast('Se quitó el video.', 'ok');
}
export function pintaVideo() {
  const v = state.video;
  $('tabVidOn').hidden = !v;
  $('vidAire').hidden = !v;
  $('vidAireTxt').textContent = textoVideo(v);
}

function info() {
  const id = idDeYoutube(enlace.value);
  if (!titulo.value.trim()) titulo.placeholder = tituloDeCodigo(enlace.value) || 'Título (opcional), ej. Mensaje especial';
  const inicio = cuando === 'hora' ? horaAInicio(horaEl.value) : Date.now();
  $('btnVideo').disabled = !id || !inicio;
  $('btnVideo').textContent = cuando === 'hora' ? 'Dejarlo listo' : 'Poner video';
  $('vidInfo').textContent = !enlace.value.trim() ? ''
    : !id ? 'No encuentro el video en eso. Pega el enlace de YouTube o el código para insertar.'
    : cuando === 'hora' && !inicio ? 'Elige la hora a la que empieza.'
    : cuando === 'hora' ? (inicio > Date.now() ? `Empieza solo a las ${hora(inicio)} (${faltaTexto(inicio - Date.now())}).` : `Esa hora ya pasó: entra en el minuto ${Math.floor((Date.now() - inicio) / 60000)} del video.`)
    : 'Sale en cuanto lo pongas.';
}
enlace.addEventListener('input', info); titulo.addEventListener('input', info); horaEl.addEventListener('input', info);
for (const b of $('vidCuando').children) b.onclick = () => {
  cuando = b.dataset.cuando;
  for (const x of $('vidCuando').children) x.setAttribute('aria-checked', String(x === b));
  horaEl.hidden = cuando !== 'hora';
  if (cuando === 'hora' && !horaEl.value) horaEl.focus();
  info();
};
$('vidForm').onsubmit = e => {
  e.preventDefault();
  const id = idDeYoutube(enlace.value);
  const inicio = cuando === 'hora' ? horaAInicio(horaEl.value) : Date.now();
  if (!id || !inicio) return info();
  const v = { id, titulo: (titulo.value.trim() || tituloDeCodigo(enlace.value)).slice(0, 120), inicio, seq: (state.video?.seq || 0) + 1 };
  state.video = v;
  g.commit();
  registrar('puestos', { kind: 'video', label: nombreDe(v) + (inicio > Date.now() ? ` (programado a las ${hora(inicio)})` : '') });
  toast(inicio > Date.now() ? `Listo: el video empieza solo a las ${hora(inicio)}` : 'Video al aire.', 'ok');
};
$('vidLimpiar').onclick = () => { enlace.value = ''; titulo.value = ''; info(); enlace.focus(); };
$('vidQuitar').onclick = quitarVideo;
// El "empieza en 5 min" se actualiza solo.
setInterval(() => { if (state.video) pintaVideo(); info(); }, 15000);
info();
