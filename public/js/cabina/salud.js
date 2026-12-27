// Salud de la cabina: el semáforo (internet, OBS, micrófono), la barrita de avisos con su historial
// y "Revisar el sistema" (prueba silenciosa y simulacro).
import { pintaCamaras } from './camaras.js';
import { demo, qs, supa } from '../db.js';
import { icon } from '../icons.js';
import { loadRoom } from '../live.js';
import { TEXTO_ESTADO, leerDirecto, probarDirecto } from '../obs-directo.js';
import { vigilar } from '../presencia.js';
import { hoy, nuevoRegistro } from '../registro.js';
import { $, modal, toast, withDemo } from '../ui.js';
import { VERSION_APP } from '../version.js';
import { openMeter } from '../voz.js';
import { cab, el, g, practica, room, setState, state } from './nucleo.js';
import { REG_KEY, hora, programarSubida } from './registro.js';

// ---------- Semáforo de conexiones ----------
let fuentesObs = 0, fuentes = [];
export const vig = vigilar(practica ? 'practica:' + room : room, lista => {
  fuentes = lista; fuentesObs = lista.filter(x => x.tipo === 'obs').length; cab.fuentesCam = lista.filter(x => x.tipo === 'camaras').length;
  cab.fuentesObs = fuentesObs;
  if (fuentesObs) cab.obsVistoEn = Date.now();
  pintaSemaforo(); pintaCamaras();
}, { onYoutube: d => { ytAviso = d; ytVisto = Date.now(); pintaYt(); } });
// En vivo de YouTube (lo cuenta la página de Transmisión si alguien la tiene abierta).
let ytAviso = null, ytVisto = 0, ytReloj = null;
const ytDur = desde => { const s = Math.max(0, Math.floor((Date.now() - new Date(desde)) / 1000)); return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + [Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0')).join(':'); };
function pintaYt() {
  const c = $('ytChip'); if (!c) return;
  const fresco = ytAviso && Date.now() - ytVisto < 30000;
  c.hidden = !fresco || ytAviso.estado === 'terminado' || ytAviso.estado === 'sin-senal';
  clearInterval(ytReloj);
  if (c.hidden) return;
  c.dataset.e = ytAviso.estado;
  c.href = withDemo('/transmision', { sala: room });
  const pinta = () => { c.textContent = ytAviso.estado === 'vivo' ? 'EN VIVO ' + ytDur(ytAviso.empezo || Date.now()) : 'YouTube: llega la señal'; };
  pinta();
  if (ytAviso.estado === 'vivo') ytReloj = setInterval(pinta, 1000);
  c.title = (ytAviso.titulo ? ytAviso.titulo + ' · ' : '') + (ytAviso.estado === 'vivo' ? 'En vivo en YouTube' : 'YouTube recibe la señal; todavía no empieza') + '. Clic: abrir Transmisión.';
}
setInterval(pintaYt, 10000);
export function pintaSemaforo() {
  const set = (k, ok, txt, title) => { const n = document.querySelector(`#semaforo [data-s="${k}"]`); if (!n) return; n.dataset.ok = ok; n.textContent = txt; n.title = title; };
  const sync = $('navSala')?.dataset.sync;
  const red = navigator.onLine && sync !== 'error';
  set('red', red ? 'si' : 'no', 'Red', red ? 'Hay conexión' : 'Sin conexión: OBS no recibe cambios y la voz no funciona');
  if (practica) set('obs', 'na', 'OBS', 'Modo práctica: no se manda nada a OBS');
  else set('obs', fuentesObs ? 'si' : 'no', fuentesObs > 1 ? `OBS ×${fuentesObs}` : 'OBS',
    fuentesObs ? `OBS está recibiendo (${fuentesObs} ${fuentesObs > 1 ? 'fuentes' : 'fuente'} de Navegador)` : 'No hay ninguna fuente de OBS conectada a esta sala');
  const mic = cab.listening || (cab.oidoVisto && $('oidoRemoto').dataset.estado !== 'pausa');
  set('mic', mic ? 'si' : 'apagado', 'Mic', mic ? (cab.listening ? 'Escuchando en esta computadora' : 'Escuchando desde otra computadora (Oído)') : 'Nadie está escuchando');
}
setInterval(pintaSemaforo, 2000);
addEventListener('online', pintaSemaforo); addEventListener('offline', pintaSemaforo);

// ---------- Estado de salud en vivo ----------
// Una barrita que solo aparece cuando algo falla: sin internet, OBS sin fuentes, una fuente con versión vieja,
// la conexión directa perdida o el micrófono callado. Cada problema que empieza o se resuelve queda en la
// bitácora del día (registro del culto → "Problemas y reconexiones").
const NOMBRE_FUENTE = { obs: 'Gráficos', camaras: 'Cámaras', letra: 'Letra completa' };
const nombreFuente = f => (NOMBRE_FUENTE[f.tipo] || f.tipo) + (f.solo ? ` (${f.solo})` : '') + (f.tipo === 'letra' && !f.obs ? ' en una TV' : '');
const viejas = () => fuentes.filter(f => f.version !== VERSION_APP && (!f.version || f.version < VERSION_APP));
const masNueva = () => fuentes.some(f => f.version && f.version > VERSION_APP) || (cab.oidoVersion && cab.oidoVersion > VERSION_APP);
const desde = {}; // problema → desde cuándo
let ocultos = {}, saludAntes = new Map();
const REV_KEY = 'cabina-revision:' + room;
const ultimaRevision = () => { try { return JSON.parse(localStorage.getItem(REV_KEY) || 'null'); } catch { return null; } };
function problemas() {
  const p = [], ahora = Date.now();
  const mantener = (k, si) => { if (si) desde[k] ??= ahora; else delete desde[k]; return si && ahora - desde[k] >= 0; };
  const pasaron = (k, ms) => desde[k] && ahora - desde[k] >= ms;
  if (practica || demo && !qs.has('salud')) return p;
  const directo = cab.envioDirecto?.estado === 'conectado';
  if (mantener('red', cab.sync.status === 'error' || !navigator.onLine) && pasaron('red', 3000))
    p.push(directo ? { k: 'red', nivel: 'info', txt: 'Sin internet, pero OBS recibe por la conexión directa.' }
      : { k: 'red', nivel: 'mal', txt: 'Sin internet: OBS no recibe los cambios.', accion: ['Configurar la conexión directa', () => $('btnSettings').click()] });
  if (mantener('obs', !fuentesObs && !cab.soloVer) && pasaron('obs', 12000))
    p.push({ k: 'obs', nivel: 'mal', txt: 'Ninguna fuente de Gráficos de OBS está conectada a esta sala.', accion: ['Cómo conectar OBS', () => $('obsConfig').click()] });
  const vs = viejas();
  if (mantener('version', vs.length > 0) && vs.length)
    p.push({ k: 'version', nivel: 'aviso', txt: `Versión vieja en OBS: ${[...new Set(vs.map(nombreFuente))].join(', ')}. Clic derecho en la fuente → Propiedades → Actualizar caché de la página actual.` });
  if (mantener('cabina-vieja', masNueva()))
    p.push({ k: 'cabina-vieja', nivel: 'aviso', txt: 'Esta cabina tiene una versión más vieja que OBS: recárgala con Ctrl + Shift + R.', accion: ['Recargar', () => location.reload()] });
  const cfg = leerDirecto(room);
  if (mantener('directo', cfg.on && cab.envioDirecto && cab.envioDirecto.estado !== 'conectado') && pasaron('directo', 10000))
    p.push({ k: 'directo', nivel: 'aviso', txt: 'La conexión directa con OBS no está conectada (se reintenta sola). ' + (TEXTO_ESTADO[cab.envioDirecto.estado] || '') });
  const micActivo = cab.listening || (cab.oidoVisto && $('oidoRemoto').dataset.estado !== 'pausa');
  if (mantener('mic', micActivo && cab.ultimaVoz && ahora - cab.ultimaVoz > 120000))
    p.push({ k: 'mic', nivel: 'aviso', txt: `El micrófono lleva ${Math.round((ahora - cab.ultimaVoz) / 60000)} minutos sin oír nada. ¿Está prendido el receptor?`, accion: ['Probar el micrófono', () => $('btnMicTest').click()] });
  const r = ultimaRevision();
  if (!r || ahora - r.at > 7 * 864e5)
    p.push({ k: 'revision', nivel: 'info', txt: r ? 'Hace más de una semana que no se revisa el sistema.' : 'Todavía no se ha revisado el sistema en esta computadora.', accion: ['Revisar ahora', () => abrirRevision(true)] });
  return p;
}
const TEXTO_EVENTO = { red: ['Se fue el internet', 'Regresó el internet'], obs: ['OBS se quedó sin fuentes de Gráficos', 'OBS volvió a conectarse'],
  directo: ['Se perdió la conexión directa con OBS', 'Regresó la conexión directa con OBS'], mic: ['El micrófono se quedó callado', 'El micrófono volvió a oír'],
  version: ['Una fuente de OBS tiene versión vieja', 'Todas las fuentes de OBS están al día'] };
function anotarEvento(text) {
  if (practica) return;
  if (cab.registro.fecha !== hoy()) cab.registro = nuevoRegistro();
  (cab.registro.eventos ??= []).push({ at: Date.now(), text });
  try { localStorage.setItem(REG_KEY, JSON.stringify(cab.registro)); } catch {}
  programarSubida();
  if ($('revisionDlg').open) pintaEventos();
}
function pintaSalud() {
  const lista = problemas();
  // Bitácora: lo que empieza y lo que se resuelve (con cuánto duró).
  const ahora = new Map(lista.map(x => [x.k, x]));
  for (const [k, x] of ahora) if (!saludAntes.has(k) && TEXTO_EVENTO[k]) anotarEvento(TEXTO_EVENTO[k][0] + (x.k === 'red' && x.nivel === 'info' ? ' (OBS siguió por la conexión directa)' : ''));
  for (const [k, x] of saludAntes) if (!ahora.has(k) && TEXTO_EVENTO[k]) anotarEvento(TEXTO_EVENTO[k][1] + (x.desde ? ` (duró ${Math.max(1, Math.round((Date.now() - x.desde) / 60000))} min)` : ''));
  for (const x of lista) x.desde = saludAntes.get(x.k)?.desde || Date.now();
  saludAntes = new Map(lista.map(x => [x.k, x]));
  const ver = lista.filter(x => ocultos[x.k] !== x.txt);
  const box = $('salud');
  box.hidden = !ver.length;
  box.replaceChildren(...ver.map(x => {
    const li = el('div', 'salud-item ' + x.nivel);
    li.append(el('span', 'salud-txt', x.txt));
    if (x.accion) { const b = el('button', 'btn btn-mini', x.accion[0]); b.type = 'button'; b.onclick = x.accion[1]; li.append(b); }
    const c = el('button', 'btn btn-mini salud-ocultar', 'Ocultar'); c.type = 'button'; c.onclick = () => { ocultos[x.k] = x.txt; pintaSalud(); }; li.append(c);
    return li;
  }));
}
setInterval(pintaSalud, 2000);
setTimeout(pintaSalud, 4000);

// ---------- Revisar el sistema (y simulacro) ----------
const ICONO_CHECK = { ok: 'ok', mal: 'cerrar', aviso: 'aviso', info: 'ayuda', espera: 'refrescar' };
function fila(lista, estado, titulo, detalle = '') {
  const li = el('li', 'check ' + estado);
  li.append(icon(ICONO_CHECK[estado] || 'ayuda', { size: 16 }), el('div', '', null));
  li.lastChild.append(el('b', '', titulo), detalle ? el('span', 'chico', detalle) : '');
  lista.append(li);
  return li;
}
function pintaEventos() {
  const ev = cab.registro.fecha === hoy() ? cab.registro.eventos || [] : [];
  $('revEventos').replaceChildren(...(ev.length ? ev.map(x => el('li', '', `${hora(x.at)} · ${x.text}`)) : [el('li', 'chico', 'Hoy no ha pasado nada raro.')]));
}
function pintaUltima() {
  const r = ultimaRevision();
  $('revUltima').textContent = r ? `Última revisión en esta computadora: ${new Date(r.at).toLocaleString('es-MX', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · ${r.mal ? r.mal + ' cosa(s) por arreglar' : 'todo bien'}.` : 'Esta computadora todavía no se ha revisado.';
}
function abrirRevision(correr = false) {
  pintaEventos(); pintaUltima();
  if (!$('revisionDlg').open) $('revisionDlg').showModal();
  if (correr) revisar();
}
$('abrirRevision').onclick = () => abrirRevision($('revChecks').children.length === 0);
let revisando = false, ecosRevision = [];
async function revisar() {
  ecosRevision = [];
  if (revisando) return;
  revisando = true; $('revCorrer').disabled = $('revSimulacro').disabled = true;
  const ul = $('revChecks'); ul.replaceChildren();
  let mal = 0;
  const marca = (estado, t, d) => { if (estado === 'mal') mal++; return fila(ul, estado, t, d); };
  // 1. Internet y la nube
  if (demo) marca('info', 'Modo de prueba', 'Sin nube: todo se queda en esta computadora.');
  else if (!navigator.onLine) marca('mal', 'Sin internet', 'Revisa el wifi o el cable. Con la conexión directa, OBS sigue recibiendo.');
  else {
    const t0 = performance.now();
    const ok = await loadRoom(room).then(() => true, () => false);
    marca(ok ? 'ok' : 'mal', ok ? 'Internet y nube' : 'No se pudo leer la sala de la nube', ok ? `Contesta en ${Math.round(performance.now() - t0)} ms.` : 'Revisa el internet; si sigue, puede ser Supabase.');
  }
  // 2. Cantos y Biblia
  if (cab.catalog) marca(cab.catalog.counts.songs ? 'ok' : 'aviso', 'Cantos y Biblia', `${cab.catalog.counts.hymns} himnos y ${cab.catalog.counts.coros} coros cargados; la Biblia está lista.`);
  else marca('mal', 'Cantos y Biblia', 'Todavía no se cargan. Espera unos segundos o recarga la página.');
  // 3. Fuentes de OBS
  if (practica) marca('info', 'OBS', 'Modo práctica: no se manda nada a OBS.');
  else {
    const graf = fuentes.filter(f => f.tipo === 'obs'), cams = fuentes.filter(f => f.tipo === 'camaras'), letra = fuentes.filter(f => f.tipo === 'letra');
    marca(graf.length ? 'ok' : 'mal', graf.length ? `OBS: ${graf.length} fuente(s) de Gráficos` : 'OBS: ninguna fuente de Gráficos', graf.length
      ? [cams.length ? 'Cámaras conectada' : 'Sin fuente Cámaras (opcional)', letra.length ? `Letra completa: ${letra.length}` : ''].filter(Boolean).join(' · ')
      : 'En OBS agrega la fuente de Navegador con el enlace de Gráficos (menú ⋯ → Cómo conectar OBS).');
    const vs = viejas();
    if (fuentes.length) marca(vs.length ? 'aviso' : 'ok', vs.length ? 'Versión vieja en OBS' : 'Versión al día', vs.length
      ? `${[...new Set(vs.map(nombreFuente))].join(', ')}: clic derecho → Propiedades → Actualizar caché de la página actual.` : `Todas las fuentes tienen la versión ${VERSION_APP}.`);
    // 4. Prueba silenciosa: ¿llega a OBS? (no sale nada en pantalla)
    const cargando = marca('espera', 'Probando que llegue a OBS…', 'Se manda una pregunta a cada fuente; no sale nada en pantalla.');
    // El mismo ping va también por la conexión directa (si está), para probar los dos caminos de una vez.
    const ecos = ecosRevision = await vig.ping(4500, id => cab.envioDirecto?.estado === 'conectado' && cab.envioDirecto.ping(id));
    cargando.remove();
    const porNube = ecos.filter(e => e.via !== 'directo'), unicos = new Set(porNube.map(e => e.de));
    if (demo) marca(unicos.size ? 'ok' : 'mal', unicos.size ? `Llega a OBS (${unicos.size} fuente(s) contestaron)` : 'No contestó ninguna fuente', unicos.size ? '' : 'Abre la fuente de OBS de esta sala.');
    else marca(unicos.size ? 'ok' : graf.length ? 'mal' : 'aviso', unicos.size ? `Llega a OBS por internet (${unicos.size} fuente(s) contestaron)` : 'Ninguna fuente contestó por internet',
      unicos.size ? '' : 'Si OBS está abierto, revisa su internet o dale Actualizar caché a la fuente.');
  }
  // 5. Conexión directa (sin internet)
  const cfg = leerDirecto(room);
  if (practica) {}
  else if (!cfg.on) marca('aviso', 'Conexión directa con OBS: apagada', 'Si se va el internet, OBS deja de recibir. Se prende en Ajustes → Sin internet.');
  else {
    const r = cab.envioDirecto?.estado === 'conectado' ? 'conectado' : await probarDirecto(cfg);
    const contestan = new Set(ecosRevision.filter(e => e.via === 'directo').map(e => e.de)).size;
    marca(r === 'conectado' ? (contestan ? 'ok' : 'aviso') : 'mal', r === 'conectado' ? 'Conexión directa con OBS' : 'La conexión directa no conecta',
      r === 'conectado' ? (contestan ? `${contestan} fuente(s) de OBS contestaron sin pasar por internet.` : 'OBS contesta, pero ninguna fuente escucha: falta la fuente Cámaras (con contraseña) o el enlace de Gráficos con la contraseña.')
        : TEXTO_ESTADO[r] || 'Revisa la dirección, el puerto y la contraseña en Ajustes.');
  }
  // 6. Micrófono
  if (cab.oidoVisto) marca('ok', 'Micrófono en otra laptop (Oído)', cab.oidoNombre ? 'Conectado: ' + cab.oidoNombre : 'Conectado.');
  else if (!g.SR) marca('aviso', 'Micrófono', 'Este navegador no reconoce voz: usa Chrome o Edge (o el Oído en otra laptop).');
  else {
    const cargando = marca('espera', 'Escuchando el micrófono 3 segundos…', 'Habla o haz ruido cerca del micrófono.');
    let max = 0, label = '';
    try {
      const m = await openMeter(f => { max = Math.max(max, f.level); });
      label = m.label;
      await new Promise(r => setTimeout(r, 3000));
      m.close();
      cargando.remove();
      marca(max > 4 ? 'ok' : 'aviso', max > 4 ? 'Micrófono' : 'El micrófono no oyó nada', `${label}${max > 4 ? '' : ': revisa que esté prendido y que sea el que usa el navegador.'}`);
    } catch (err) {
      cargando.remove();
      marca('mal', 'Micrófono', err.name === 'NotFoundError' ? 'No hay ningún micrófono conectado a esta computadora (si está en otra laptop, usa el Oído).'
        : err.name === 'NotAllowedError' ? 'El navegador no tiene permiso: da clic en el candado de la barra de direcciones → Micrófono → Permitir.'
        : 'No se pudo abrir: ' + (err.message || err.name) + '.');
    }
  }
  // 7. Respaldo
  if (!demo && cab.saladeEquipo) {
    const sb = await supa();
    const { data, error } = await sb.from('respaldos').select('creado').eq('team_id', cab.saladeEquipo).order('creado', { ascending: false }).limit(1);
    if (!error) {
      const ult = data?.[0]?.creado, dias = ult ? (Date.now() - new Date(ult)) / 864e5 : Infinity;
      marca(dias <= 8 ? 'ok' : 'aviso', 'Respaldo de cantos y diseño', ult ? `El último es del ${new Date(ult).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })}.` : 'Todavía no hay respaldos: un administrador puede hacer uno en Equipo → Respaldos.');
    }
  }
  try { localStorage.setItem(REV_KEY, JSON.stringify({ at: Date.now(), mal })); } catch {}
  pintaUltima(); pintaSalud();
  revisando = false; $('revCorrer').disabled = $('revSimulacro').disabled = false;
}
$('revCorrer').onclick = () => revisar();

// Simulacro: un culto de prueba cortito que SÍ sale en OBS y en las TVs (para hacerlo entre semana).
// Al terminar, todo regresa a como estaba.
$('revSimulacro').onclick = async () => {
  if (cab.soloVer || practica) return toast(practica ? 'En modo práctica no sale nada a OBS: el simulacro se hace en la cabina normal.' : 'Tu papel no te deja poner cosas al aire.', 'info');
  if (!cab.catalog) return toast('Espera a que carguen los cantos.', 'info');
  if (!(await modal({ title: 'Simulacro', text: 'Durante unos 30 segundos salen en OBS y en las TVs un himno, una cita, el tema y subtítulos de prueba. Hazlo cuando no estés transmitiendo. Al terminar, todo regresa a como estaba.', ok: 'Empezar el simulacro' }))) return;
  revisando = true; $('revCorrer').disabled = $('revSimulacro').disabled = true;
  const antes = structuredClone(state);
  const ol = $('revSim'); ol.replaceChildren(); $('revSimBox').hidden = false;
  const espera = ms => new Promise(r => setTimeout(r, ms));
  const llego = async () => { const ecos = await vig.ping(2500); return ecos.filter(e => (e.rev || 0) >= state.rev); };
  const paso = async (titulo, hacer) => {
    const li = fila(ol, 'espera', titulo);
    hacer(); g.commit();
    await espera(1500);
    const ok = await llego(), nombres = [...new Set(ok.map(nombreFuente))];
    li.remove();
    fila(ol, ok.length ? 'ok' : 'mal', titulo, ok.length ? 'Llegó a: ' + nombres.join(', ') : 'No lo confirmó ninguna fuente de OBS.');
    return ok.length;
  };
  try {
    const himno = cab.catalog.search('h1')[0] || cab.catalog.search('c1')[0];
    const cita = cab.catalog.search('Juan 3:16')[0];
    const sinAviso = { ...state.settings, showBanner: true, bannerSeconds: 0 };
    state.settings = sinAviso;
    let bien = 0, total = 0;
    if (himno) { total++; bien += await paso('Himno', () => { const it = cab.catalog.resolve(himno); state.item = it; state.index = 0; state.blank = false; g.showLetrero(g.TYPE_OF[it.kind], it.banner.tag, it.banner.title, { secs: 0 }); }) ? 1 : 0; }
    if (himno) { total++; bien += await paso('Siguiente parte del himno', () => { state.index = Math.min(1, state.item.slides.length - 1); }) ? 1 : 0; }
    if (cita) { total++; bien += await paso('Cita bíblica', () => { const it = cab.catalog.resolve(cita); state.item = it; state.index = 0; g.showLetrero('lectura', it.banner.tag, it.banner.title, { secs: 0 }); }) ? 1 : 0; }
    total++; bien += await paso('Tema', () => { g.showLetrero('tema', 'Tema', 'Simulacro de Cabina en Vivo', { secs: 0 }); }) ? 1 : 0;
    total++; bien += await paso('Subtítulos', () => { state.subtitulos = { on: true, texto: 'Esto es un simulacro: así se verían los subtítulos.' }; }) ? 1 : 0;
    total++; bien += await paso('Quitar todo', () => { state.item = null; g.hideLetreros(); state.subtitulos = { on: false, texto: '' }; }) ? 1 : 0;
    fila(ol, bien === total ? 'ok' : 'mal', bien === total ? 'Simulacro completo: todo llegó a OBS.' : `Llegaron ${bien} de ${total} pasos. Revisa las fuentes de OBS.`);
    anotarEvento(`Simulacro: llegaron ${bien} de ${total} pasos a OBS`);
  } finally {
    setState({ ...antes, rev: state.rev });
    g.commit();
    revisando = false; $('revCorrer').disabled = $('revSimulacro').disabled = false;
  }
};
