// Transmisión: el en vivo de YouTube desde la app (programarlo, poner la clave en OBS, empezar y terminar).
import { requireSession, roomId, qs, demo, miEquipo, puede } from './db.js';
import { loadRoom } from './live.js';
import { $, el, mountNav, toast, modal, withDemo } from './ui.js';
import { leerDirecto, guardarDirecto } from './obs-directo.js';
import { pedirObs } from './obs-control.js';
import * as yt from './youtube.js';
import { avisarYoutube } from './presencia.js';

const room = roomId();
const SEL_KEY = 'cabina-yt-envivo:' + room, PLANTILLA_KEY = 'cabina-yt-plantilla';
const avisar = avisarYoutube(room); // la cabina ve si está EN VIVO
let canal = null, stream = null, lista = [], sel = null, obsActivo = null, sondeo = null, ocupado = false;
const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const fechaHora = t => t ? new Date(t).toLocaleString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) : 'sin hora';
const ESTADO = { created: 'Creado', ready: 'Programado', testing: 'Probando', live: 'EN VIVO', complete: 'Terminado', revoked: 'Cancelado' };
const PRIV = { public: 'Público', unlisted: 'No listado', private: 'Privado' };

// El permiso de Google dura una hora: si se vence a media transmisión, NO se esconde nada (el en vivo sigue
// en YouTube); solo se pide volver a entrar para poder terminarlo desde aquí.
function error(err) {
  if (err?.code === 'sin-sesion') {
    if (canal && !$('txReentrar').hidden) return; // ya se avisó
    if (!canal) pintaSesion();
    else { $('txReentrar').hidden = false; $('txDetalle').textContent = 'Se venció el permiso de YouTube (dura una hora). El en vivo sigue normal; vuelve a entrar para poder terminarlo desde aquí' + (lista.find(x => x.id === sel)?.terminarSolo ? ', o solo detén OBS: este en vivo termina solo.' : '.'); }
  }
  toast(err.message || String(err));
}
$('txReentrar').onclick = async () => {
  try { await yt.entrar(); $('txReentrar').hidden = true; vivo(); } catch (err) { toast(err.message); }
};

// ---------- 1. Cuenta ----------
function pintaSesion() {
  const si = yt.conectado() && canal;
  $('txSinCuenta').hidden = !!si; $('txTablero').hidden = !si;
  if (si) { $('txCanalNombre').textContent = canal.titulo; $('txCanalFoto').hidden = !canal.foto; if (canal.foto) $('txCanalFoto').src = canal.foto; }
  if (!si) clearInterval(sondeo);
}
async function entrar(elegirCuenta = false) {
  try { await yt.entrar({ elegirCuenta }); await cargar(); }
  catch (err) { error(err); }
}
$('txEntrar').onclick = () => entrar(false);
$('txCambiar').onclick = () => { yt.salir(); canal = null; pintaSesion(); entrar(true); };
$('txSalir').onclick = async () => {
  const vivoAhora = lista.find(e => e.id === sel)?.estado === 'live';
  if (vivoAhora && !(await modal({ title: 'Salir de YouTube', text: 'El en vivo sigue al aire. Si sales, para terminarlo desde aquí tendrás que volver a entrar (o termínalo en YouTube Studio).', ok: 'Salir de todos modos', danger: true }))) return;
  await yt.cerrarSesion(); canal = null; stream = null; pintaSesion();
  toast('Saliste de YouTube en esta computadora.', 'ok');
};

async function cargar() {
  canal = await yt.miCanal();
  pintaSesion();
  try { stream = await yt.streamFijo(); } catch (err) { error(err); }
  await cargarLista();
  revisarObs();
  clearInterval(sondeo); sondeo = setInterval(() => { if (document.visibilityState === 'visible') vivo(); }, 8000);
  vivo();
}

// ---------- 2. El en vivo ----------
async function cargarLista() {
  try { lista = await yt.proximos(); } catch (err) { error(err); lista = []; }
  const guardado = ls.get(SEL_KEY);
  sel = lista.find(e => e.id === guardado)?.id || lista.find(e => e.estado === 'live')?.id || lista[0]?.id || null;
  pintaLista();
}
function pintaLista() {
  $('txLista').replaceChildren(...(lista.length ? lista.map(e => {
    const elegir = () => { sel = e.id; ls.set(SEL_KEY, e.id); pintaLista(); vivo(); };
    const usar = el('button', { type: 'button', class: 'btn btn-mini', text: e.id === sel ? 'Elegido' : 'Usar este', onclick: ev => { ev.stopPropagation(); elegir(); } });
    return el('li', { class: e.id === sel ? 'sel' : '', onclick: elegir },
      el('div', {}, el('b', { text: e.titulo }), el('span', { class: 'chico', text: `${fechaHora(e.inicio)} · ${PRIV[e.privacidad] || e.privacidad} · ${ESTADO[e.estado] || e.estado}` }),
        e.stream && stream && e.stream !== stream.id ? el('span', { class: 'chico', text: 'Está enganchado a otra clave: OBS no le llegará. Mejor programa uno nuevo aquí.' }) : null),
      usar);
  }) : [el('li', {}, el('span', { class: 'chico', text: 'No hay en vivos programados en este canal. Programa uno nuevo.' }))]));
  $('txNuevoBox').open = !lista.length;
  const e = lista.find(x => x.id === sel);
  $('txVer').hidden = $('txStudio').hidden = !e;
  if (e) { $('txVer').href = yt.enlaceVer(e.id); $('txStudio').href = yt.enlaceStudio(e.id); }
  pintaElegido(e);
  marcaPaso('txPaso2', !!e, e ? e.titulo : lista.length ? 'Elige uno de la lista' : 'No hay ninguno programado: programa uno');
}
// El en vivo elegido, arriba del panel.
function pintaElegido(e) {
  $('txSelTitulo').textContent = e ? e.titulo : 'Ningún en vivo elegido';
  $('txSelHora').textContent = e ? fechaHora(e.inicio) : 'Elige o programa uno en Preparación.';
  $('txSelFoto').style.backgroundImage = e?.foto ? `url("${e.foto}")` : '';
  $('txSelChips').replaceChildren(...(e ? [el('span', { class: 'tx-chip' + (e.estado === 'live' ? ' vivo' : ''), text: ESTADO[e.estado] || e.estado }), el('span', { class: 'tx-chip', text: PRIV[e.privacidad] || e.privacidad }),
    e.terminarSolo ? el('span', { class: 'tx-chip', text: 'Termina solo al detener OBS', title: 'YouTube lo termina cuando OBS deja de mandar la señal' }) : null] : []));
}
// Cada paso de la preparación: palomita si ya está, y se abre el primero que falte.
const pasos = {};
function marcaPaso(id, ok, texto) {
  const d = $(id); d.dataset.ok = ok ? '1' : '0'; $(id + 'Txt').textContent = texto;
  const nuevo = pasos[id] !== ok; pasos[id] = ok;
  if (nuevo) { const primero = ['txPaso2', 'txPaso3'].find(x => pasos[x] === false); for (const x of ['txPaso2', 'txPaso3']) if (pasos[x] !== undefined) $(x).open = x === primero; }
}
// Plantilla y hora sugerida (la próxima hora en punto).
function llenarForm() {
  let p = {}; try { p = JSON.parse(ls.get(PLANTILLA_KEY) || '{}'); } catch {}
  const f = $('txForm'), d = new Date(Date.now() + 3600e3); d.setMinutes(0, 0, 0);
  const local = new Date(d - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
  f.inicio.value = local;
  f.titulo.value = p.titulo || 'Culto · ' + d.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  f.descripcion.value = p.descripcion || '';
  f.privacidad.value = p.privacidad || 'public';
  f.terminarSolo.checked = p.terminarSolo !== false;
}
$('txForm').onsubmit = async e => {
  e.preventDefault();
  if (ocupado) return;
  const f = e.target, btn = f.querySelector('[type=submit]');
  if (new Date(f.inicio.value) < new Date()) return toast('La hora del en vivo debe ser en el futuro.', 'info');
  ocupado = true; btn.disabled = true;
  try {
    stream ??= await yt.streamFijo();
    const nuevo = await yt.programar({ titulo: f.titulo.value.trim(), descripcion: f.descripcion.value.trim(), inicio: f.inicio.value, privacidad: f.privacidad.value, terminarSolo: f.terminarSolo.checked }, stream.id);
    const img = f.miniatura.files[0];
    if (img) await yt.miniatura(nuevo.id, img).catch(err => toast('El en vivo quedó, pero la miniatura no: ' + err.message, 'info'));
    if (f.recordar.checked) ls.set(PLANTILLA_KEY, JSON.stringify({ terminarSolo: f.terminarSolo.checked, titulo: f.titulo.value.replace(/·.*$/, '· ').trim() === 'Culto ·' ? '' : f.titulo.value.trim(), descripcion: f.descripcion.value.trim(), privacidad: f.privacidad.value }));
    ls.set(SEL_KEY, nuevo.id);
    toast('Listo: el en vivo quedó programado en YouTube.', 'ok');
    $('txNuevoBox').open = false;
    await cargarLista();
  } catch (err) { error(err); }
  ocupado = false; btn.disabled = false;
};

// ---------- 3. OBS ----------
$('txClaveObs').value = leerDirecto(room).clave || '';
$('txClaveObs').addEventListener('change', () => { guardarDirecto(room, { ...leerDirecto(room), clave: $('txClaveObs').value }); revisarObs(); });
const VIA = { directo: 'por la red de aquí', internet: 'por internet (fuente Cámaras)' };
async function revisarObs() {
  if (!stream) return;
  try {
    const { datos, via } = await pedirObs(room, 'GetStreamServiceSettings');
    const listo = datos?.streamServiceSettings?.key === stream.key;
    $('txObsMsg').textContent = listo ? `OBS ya manda a YouTube con la clave de este canal (${VIA[via]}).` : 'OBS todavía no tiene la clave de este canal: presiona Configurar.';
    marcaPaso('txPaso3', listo, listo ? 'Listo: OBS tiene la clave del canal' : 'Falta ponerle la clave a OBS');
  } catch (err) { $('txObsMsg').textContent = err.message; marcaPaso('txPaso3', false, 'No se pudo hablar con OBS'); }
}
$('txConfigurar').onclick = async () => {
  if (!stream) return toast('Primero entra con YouTube.', 'info');
  $('txConfigurar').disabled = true; $('txObsMsg').textContent = 'Configurando OBS…';
  try {
    const { via } = await pedirObs(room, 'SetStreamServiceSettings', { streamServiceType: 'rtmp_custom', streamServiceSettings: { server: stream.server, key: stream.key, use_auth: false } });
    $('txObsMsg').textContent = `Listo: OBS ya manda a YouTube (${VIA[via]}). La clave es fija: no hay que volver a hacerlo.`;
    marcaPaso('txPaso3', true, 'Listo: OBS tiene la clave del canal');
  } catch (err) {
    $('txObsMsg').textContent = /active|activ|streaming/i.test(err.message) ? 'OBS está transmitiendo: detén la transmisión en OBS y vuelve a intentar.' : err.message;
  }
  $('txConfigurar').disabled = false;
};

// ---------- 4. El día del culto ----------
const dur = desde => { const s = Math.max(0, Math.floor((Date.now() - new Date(desde)) / 1000)); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0')).join(':'); };
let reloj = null;
async function vivo() {
  if (!stream) return;
  if (!yt.conectado()) return error(Object.assign(new Error('Se venció el permiso de YouTube.'), { code: 'sin-sesion' }));
  const venc = err => { if (err?.code === 'sin-sesion') error(err); return null; };
  const [s, e, o] = await Promise.all([yt.saludStream(stream.id).catch(venc), sel ? yt.envivo(sel).catch(venc) : null,
    pedirObs(room, 'GetStreamStatus').then(r => r.datos?.outputActive, () => null)]);
  if (!yt.conectado()) return; // se venció: se queda lo último que se vio
  if (s) stream = { ...stream, ...s };
  obsActivo = o;
  pintaVivo(e);
}
const SALUD = { good: 'buena', ok: 'regular', bad: 'mala', noData: 'sin datos todavía' };
function pintaVivo(e) {
  const est = $('txEstado'), det = $('txDetalle');
  try { avisar({ estado: e?.estado === 'live' ? 'vivo' : e?.estado === 'complete' ? 'terminado' : stream?.estado === 'active' ? 'senal' : 'sin-senal',
    empezo: e?.empezo || '', salud: stream?.salud || '', titulo: e?.titulo || '' }); } catch {}
  const salud = stream?.estado === 'active' ? stream.salud : 'none';
  $('txSalud').dataset.s = salud;
  $('txSaludTxt').textContent = 'Señal: ' + (salud === 'none' ? 'no llega' : SALUD[salud] || salud);
  if (e) { const i = lista.findIndex(x => x.id === e.id); if (i >= 0) lista[i] = { ...lista[i], ...e }; pintaElegido(lista[i] || e); }
  clearInterval(reloj);
  const llega = stream?.estado === 'active';
  $('txSenal').textContent = obsActivo ? 'Detener la señal de OBS' : 'Mandar señal desde OBS';
  $('txSenal').hidden = e?.estado === 'live';
  $('txEmpezar').hidden = e?.estado === 'live' || e?.estado === 'complete';
  $('txEmpezar').disabled = !e || !llega;
  $('txTerminar').hidden = e?.estado !== 'live';
  if (!e) { est.dataset.e = 'nada'; est.textContent = 'Elige o programa un en vivo'; det.textContent = 'Arriba, en el paso 2.'; return; }
  if (e.estado === 'live') {
    est.dataset.e = 'vivo';
    const pinta = () => { est.textContent = 'EN VIVO · ' + dur(e.empezo || Date.now()); };
    pinta(); reloj = setInterval(pinta, 1000);
    det.textContent = `Señal: ${SALUD[stream?.salud] || '—'}. Al terminar el culto, presiona Terminar en vivo` + (e.terminarSolo ? ' (o solo detén OBS: este en vivo termina solo).' : '.');
  } else if (e.estado === 'complete') {
    est.dataset.e = 'nada'; est.textContent = 'Terminó'; det.textContent = 'Este en vivo ya terminó. Para el siguiente culto, programa uno nuevo.';
  } else if (llega) {
    est.dataset.e = stream.salud === 'good' || stream.salud === 'ok' ? 'buena' : 'senal';
    est.textContent = 'YouTube recibe la señal (' + (SALUD[stream.salud] || stream.salud) + ')';
    det.textContent = `Todavía no sale al público. A la hora (${fechaHora(e.inicio)}), presiona Empezar en vivo.`;
  } else {
    est.dataset.e = obsActivo ? 'senal' : 'nada';
    est.textContent = obsActivo ? 'OBS está mandando; esperando a YouTube…' : 'Sin señal';
    det.textContent = obsActivo ? 'YouTube tarda unos segundos en recibirla. Si en un minuto no llega, revisa el internet de la compu de OBS y que OBS tenga la clave (paso 3).'
      : 'Primero manda la señal desde OBS (unos minutos antes); cuando YouTube diga que llega bien, a la hora presiona Empezar en vivo.';
  }
}
$('txSenal').onclick = async () => {
  const b = $('txSenal'); b.disabled = true;
  try {
    await pedirObs(room, obsActivo ? 'StopStream' : 'StartStream');
    if (demo && window.ytFalso) Object.assign(window.ytFalso.stream, obsActivo ? { estado: 'inactive', salud: 'noData' } : { estado: 'active', salud: 'good' });
    toast(obsActivo ? 'Se detuvo la señal de OBS.' : 'OBS empezó a mandar la señal. YouTube tarda unos segundos en recibirla.', 'ok');
    setTimeout(vivo, 1500);
  } catch (err) { error(err); }
  b.disabled = false;
};
$('txEmpezar').onclick = async () => {
  const e = lista.find(x => x.id === sel);
  if (!(await modal({ title: 'Empezar en vivo', text: `“${e?.titulo || 'El en vivo'}” sale al público en YouTube ahora.`, ok: 'Empezar en vivo' }))) return;
  $('txEmpezar').disabled = true;
  try { const r = await yt.cambiar(sel, 'live'); toast('¡En vivo!', 'ok'); pintaVivo(r); }
  catch (err) { error(err); }
  vivo();
};
$('txTerminar').onclick = async () => {
  if (!(await modal({ title: 'Terminar en vivo', text: 'Se termina el en vivo en YouTube (queda grabado en el canal) y OBS deja de mandar la señal.', ok: 'Terminar', danger: true }))) return;
  try {
    const r = await yt.cambiar(sel, 'complete');
    await pedirObs(room, 'StopStream').catch(() => {});
    if (demo && window.ytFalso) Object.assign(window.ytFalso.stream, { estado: 'inactive', salud: 'noData' });
    toast('Terminó el en vivo.', 'ok'); pintaVivo(r);
  } catch (err) { error(err); }
  setTimeout(cargarLista, 1500);
};

(async () => {
  await requireSession();
  mountNav('cabina');
  llenarForm();
  yt.precargar();
  if (!qs.get('sala') && !demo) { $('txSinPapel').textContent = 'Abre Transmisión desde la cabina de una sala (menú ⋯ → Transmisión de YouTube).'; $('txSinPapel').hidden = false; $('txPasos').hidden = true; return; }
  // Solo administradores y quien tenga el papel Transmitir.
  if (qs.get('sala') && !demo) {
    const r = await loadRoom(room).catch(() => null);
    if ($('navSala')) $('navSala').textContent = r?.name || 'Sala';
    const eq = r?.team_id ? await miEquipo(r.team_id).catch(() => null) : null;
    if (!eq || !puede(eq, 'transmision')) { $('txSinPapel').hidden = false; $('txPasos').hidden = true; return; }
  }
  if (!yt.ytDisponible()) { $('txNoDisponible').hidden = false; $('txPasos').hidden = true; return; }
  if (yt.conectado()) cargar().catch(error);
  else pintaSesion();
})();
