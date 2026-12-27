// Cabina: escucha al expositor, sugiere lo que dijo y controla TVs y OBS.
import { demo, requireSession, loadSongs, loadBible, roomId, qs, supa, miEquipo, puede } from './db.js';
import { hoy, nuevoRegistro, textoRegistro, descargarTexto, juntar, subirRegistro, resumenRegistro, imprimirResumen } from './registro.js';
import { leerDirecto, guardarDirecto, crearEnvioDirecto, probarDirecto, hostDe, TEXTO_ESTADO } from './obs-directo.js';
import { VERSION_APP } from './version.js';
import { vigilar } from './presencia.js';
import { createCatalog } from './catalog.js';
import { createPublisher, loadRoom, subscribe } from './live.js';
import { createTurno } from './turno.js';
import { $, toast, mountNav, absolute, withDemo, modal, marcarDesliz, esCelular } from './ui.js';
import { miPerfil } from './perfil-datos.js';
import { icon } from './icons.js';
import { openMeter, METER_TXT } from './voz.js';
import { PIEZAS_OBS } from './render.js';
import { armarMensaje, MAX_TEXTO } from './mensaje.js';
import { detectarPuntos, juntarPropuesta, propuestaVacia, puntosDePropuesta } from './puntos.js';
import { obsPushUrl, obsViewUrl } from './obs-vista.js';
import { normalizar as normalizarCamaras } from './camaras.js';
import { esCompleto, ponerModo } from './modo.js';
import { createOidoLink } from './oido-link.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const ICON_NAME = { bible: 'biblia', hymn: 'himno', coro: 'coro', theme: 'tema', mensaje: 'texto' };
const kindIcon = (kind, size = 18) => icon(ICON_NAME[kind] || 'texto', { size });
const KIND = { bible: 'Cita', hymn: 'Himno', coro: 'Coro', theme: 'Tema' };
const DEFAULT_SETTINGS = { bannerSeconds: 25, speakerSeconds: 0, location: '', showBanner: true, voiceLang: 'es-MX' };

const room = roomId();
const practica = qs.has('practica');
let catalog = null, ctx = {};
let suggestions = [];
const seen = new Map();
let results = [], sel = 0;
let state = { rev: 0, item: null, index: 0, blank: false, theme: '', tema: { subtema: '', puntos: [], punto: -1 }, letreros: {}, cola: [],
  speaker: { visible: false, tag: '', title: '', seq: 0, until: 0 }, speakers: [], cargos: [], avisos: [], orden: { pasos: [] },
  settings: { ...DEFAULT_SETTINGS }, history: [], subtitulos: { on: false, texto: '' } };

let camCfg = normalizarCamaras(null), fuentesCam = 0; // acomodos de cámara (ver más abajo)

// ---------- utilidades ----------
const ago = t => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'ahora' : 'hace ' + Math.round(s / 60) + ' min'; };

// ---------- estado y acciones ----------
let sync = { status: '', message: '' };
function pintaSync() {
  const s = $('navSala');
  if (!s) return;
  const { status, message } = sync, directo = envioDirecto?.estado === 'conectado';
  s.dataset.sync = status === 'error' && directo ? 'directo' : status;
  s.title = status === 'ok' ? 'Conectado: la transmisión recibe los cambios' + (directo ? ' (y también directo a OBS)' : '')
    : status === 'demo' ? 'Modo de prueba: solo esta computadora'
    : status === 'practica' ? 'Modo práctica: no sale nada a la transmisión'
    : directo ? 'Sin internet, pero OBS recibe los cambios por la conexión directa. Las demás computadoras se ponen al día cuando regrese.'
    : 'Sin internet: las TVs de esta laptop siguen funcionando, pero OBS no recibe cambios. ' + (message || '')
      + ' Para que OBS siga sin internet: Ajustes → Sin internet: conexión directa con OBS.';
}
const publisher = createPublisher(room, {
  practica,
  getState: () => state,
  onSyncChange(status, message) { sync = { status, message }; pintaSync(); }
});
// Sin internet: además de la nube, todo se manda directo al OBS (configurado en Ajustes, solo en esta computadora).
let directoAviso = '';
const envioDirecto = practica ? null : crearEnvioDirecto(room, { getState: () => state, onEco: e => vig?.recibir(e), onEstado: e => {
  pintaSync();
  if ($('directoEstado') && $('settings').open) $('directoEstado').textContent = TEXTO_ESTADO[e] || '';
  // Se avisa una vez si se pierde la conexión directa que sí estaba.
  if (e === 'conectado') directoAviso = 'ok';
  else if (directoAviso === 'ok' && e !== 'apagado') { directoAviso = 'perdida'; toast('Se perdió la conexión directa con OBS. Se reintenta sola.', 'info'); }
} });
envioDirecto?.configurar(leerDirecto(room));
function publicar() {
  state.rev = Math.max(state.rev + 1, Date.now());
  publisher.publish(state);
  envioDirecto?.enviar(state);
}

// Solo ver (sin el papel Cabina): la cabina muestra lo que está al aire, pero no cambia nada.
let soloVer = false, remoto = null, avisoSoloVer = 0;
let yoNombre = ''; // quien tiene la sesión abierta (para el registro del culto)
function commit() {
  if (soloVer) {
    if (remoto) aplicarRemoto(remoto, false);
    if (Date.now() - avisoSoloVer > 4000) { avisoSoloVer = Date.now(); toast('Estás en Solo ver: tu papel no te deja poner cosas al aire.', 'info'); }
    return render();
  }
  publicar();
  render();
}

// Cada tipo de letrero (cita, himno, coro, tema, ubicación, libre) tiene su propio estado:
// se pueden ver varios a la vez y poner uno no quita los demás. Himno y coro comparten lugar
// (es lo que se está cantando), así que poner uno quita el otro.
const TYPE_OF = { bible: 'lectura', hymn: 'himno', coro: 'coro', theme: 'tema' };
const LT_TIPOS = ['lectura', 'himno', 'coro', 'tema', 'subtema', 'ubicacion', 'aviso'];
const LT_NOMBRE = { lectura: 'Cita', himno: 'Himno', coro: 'Coro', tema: 'Tema', subtema: 'Subtema', ubicacion: 'Ubicación', aviso: 'Letrero libre' };
const vacio = () => ({ visible: false, tag: '', title: '', fecha: '', lugar: '', seq: 0, until: 0 });
const ltTimers = {};
const lt = t => (state.letreros[t] ??= vacio());
const ltOn = t => !!state.letreros[t]?.visible;
function showLetrero(type, tag, title, { secs = Number(state.settings.bannerSeconds), fecha = '', lugar = '', nota = '', punto = 0 } = {}) {
  clearTimeout(ltTimers[type]);
  if (!state.settings.showBanner || !title) { hideLetrero(type); return; }
  if (type === 'himno') hideLetrero('coro');
  if (type === 'coro') hideLetrero('himno');
  state.letreros[type] = { visible: true, tag, title, fecha, lugar, nota, punto, seq: lt(type).seq + 1, until: secs > 0 ? Date.now() + secs * 1000 : 0 };
  if (secs > 0) ltTimers[type] = setTimeout(() => { hideLetrero(type); commit(); }, secs * 1000);
}
function hideLetrero(type) { clearTimeout(ltTimers[type]); if (state.letreros[type]) state.letreros[type] = { ...state.letreros[type], visible: false }; }
function hideLetreros() { for (const t of LT_TIPOS) hideLetrero(t); }
// Al abrir la cabina se vuelven a programar los que tenían tiempo.
function reprogramar() {
  for (const t of LT_TIPOS) {
    const o = state.letreros[t]; if (!o?.visible) continue;
    if (o.until && o.until <= Date.now()) { o.visible = false; continue; }
    if (o.until) ltTimers[t] = setTimeout(() => { hideLetrero(t); commit(); }, o.until - Date.now());
  }
}

let speakerTimer;
function showSpeaker(name, role) {
  clearTimeout(speakerTimer);
  const secs = Number(state.settings.speakerSeconds) || 0;
  state.speaker = { visible: true, tag: role, title: name, seq: state.speaker.seq + 1, until: secs > 0 ? Date.now() + secs * 1000 : 0 };
  state.speakers = [{ name, role }, ...state.speakers.filter(p => p.name !== name)].slice(0, 6);
  if (role) guardarCargo(role);
  registrar('puestos', { kind: 'expositor', label: name + (role ? ' (' + role + ')' : '') });
  if (secs > 0) speakerTimer = setTimeout(() => { state.speaker = { ...state.speaker, visible: false }; commit(); }, secs * 1000);
  commit();
}
// Cargos que el equipo ha usado o agregado (Ministro, Bautizado…): un clic y se llena el campo.
function guardarCargo(c) {
  c = c.trim().slice(0, 60);
  if (!c) return false;
  state.cargos = [c, ...(state.cargos || []).filter(x => x.toLowerCase() !== c.toLowerCase())].slice(0, 24);
  return true;
}
function hideSpeaker() { clearTimeout(speakerTimer); state.speaker = { ...state.speaker, visible: false }; commit(); }

const actions = {
  air(ref, confirmado = false) {
    const item = catalog?.resolve(ref);
    if (!item) return toast('No se encontró eso en el catálogo.');
    // El tema nunca sale de un solo clic: se pregunta antes.
    if (item.kind === 'theme' && !confirmado && !ltOn('tema')) { confirmarTema(item.banner.title).then(si => { if (si) actions.air(ref, true); }); return; }
    // El tema no le quita la pantalla a lo que ya está (un canto o una cita): solo sale en su letrero.
    const soloLetrero = item.kind === 'theme' && state.item && state.item.kind !== 'theme';
    if (!soloLetrero) { state.item = item; state.index = 0; state.blank = false; }
    if (item.kind === 'theme') state.theme = item.banner.title;
    // El mensaje no lleva letrero: ya es la pantalla completa.
    if (TYPE_OF[item.kind]) showLetrero(TYPE_OF[item.kind], item.banner.tag, item.banner.title);
        const clean = { ...ref }; delete clean.label;
    state.history = [{ ref: clean, label: item.label, at: Date.now() }, ...state.history.filter(h => h.label !== item.label)].slice(0, 30);
    dropWhere(s => s.item.key === item.key);
    palomear(item.key);
    state.cola = (state.cola || []).filter(c => c.label !== item.label);
    registrar('puestos', { kind: item.kind, label: item.label });
    if (item.kind === 'bible' && state.tema?.puntos?.length) preguntarPunto({ label: item.label });
    contarUso();
    commit();
  },
  go(i) {
    if (!state.item) return;
    state.index = Math.max(0, Math.min(state.item.slides.length - 1, i)); state.blank = false; commit();
  },
  next() { if (state.item) actions.go(state.index + 1); },
  prev() { if (state.item) actions.go(state.index - 1); },
  clear() { state.item = null; state.index = 0; state.blank = false; hideLetreros(); commit(); },
  blank() { state.blank = !state.blank; commit(); },
  // Muestra u oculta el letrero de lo que está en pantalla (o del tema si no hay nada).
  banner() {
    // Sin nada en pantalla, el tema solo se quita desde aquí; ponerlo se hace en la fila Tema (que pregunta).
    const type = state.item ? TYPE_OF[state.item.kind] : ltOn('tema') ? 'tema' : null;
    if (!type) return toast('No hay nada en pantalla para mostrar en el letrero.', 'info');
    if (ltOn(type)) { hideLetrero(type); if (type === 'tema') hideLetrero('subtema'); }
    else if (state.item) showLetrero(type, state.item.banner.tag, state.item.banner.title);
    else mostrarTema();
    commit();
  },
  location() {
    if (ltOn('ubicacion')) { hideLetrero('ubicacion'); return commit(); }
    if (!state.settings.location) return toast('Primero escribe la ubicación en Ajustes.', 'info');
    showLetrero('ubicacion', 'Transmitiendo desde', state.settings.location); commit();
  }
};

// ---------- pintar ----------
const KIND_LONG = { bible: 'Lectura', hymn: 'Himno', coro: 'Coro', theme: 'Tema del culto', mensaje: 'Mensaje en pantalla completa' };
function render() {
  pintaSubtitulos();
  const item = state.item;
  const est = $('estado');
  const soloLetreros = !item && LT_TIPOS.some(ltOn);
  est.className = 'estado' + ((item && !state.blank) || soloLetreros ? ' vivo' : item ? ' pausa' : '');
  $('estadoTxt').textContent = item && !state.blank ? 'En pantalla' : item ? 'Texto oculto' : soloLetreros ? 'Letreros al aire' : 'Nada en pantalla';
  if (item) {
    $('onairLabel').textContent = item.label;
    const slide = item.slides[state.index];
    const part = item.slides.length > 1 ? `Parte ${state.index + 1} de ${item.slides.length}` : KIND_LONG[item.kind];
    const name = item.kind === 'bible' ? slide?.header : item.kind === 'mensaje' ? '' : slide?.lines?.length ? slide.label : item.slides.length > 1 ? 'Portada' : '';
    $('onairSub').textContent = [part, name].filter(Boolean).join(' · ') + (state.blank ? ' · las TVs muestran solo el fondo' : '');
  } else {
    $('onairLabel').textContent = ltOn('tema') ? 'Solo el tema' : 'Nada al aire';
    $('onairSub').textContent = ltOn('tema') ? state.theme : 'Cuando pongas algo, aparecerá aquí.';
  }
  $('btnPrev').disabled = !item || state.index === 0;
  $('mPrev').disabled = !item || state.index === 0;
  $('mNext').disabled = !item || state.index >= item.slides.length - 1;
  $('mClear').disabled = !item && !LT_TIPOS.some(ltOn);
  $('btnNext').disabled = !item || state.index >= item.slides.length - 1;
  $('btnBlank').disabled = !item;
  $('btnBlank').textContent = state.blank ? 'Mostrar' : 'Ocultar';
  $('btnBlank').title = state.blank ? 'Volver a mostrar el texto en las TVs' : 'Ocultar el texto: las TVs muestran solo el fondo';
  $('btnBlank').classList.toggle('activo', state.blank);
  const curType = item ? TYPE_OF[item.kind] : ltOn('tema') ? 'tema' : null;
  $('btnBanner').textContent = !curType ? 'Letrero' : (ltOn(curType) ? 'Quitar letrero: ' : 'Mostrar letrero: ') + LT_NOMBRE[curType];
  $('btnBanner').classList.toggle('activo', !!curType && ltOn(curType));
  $('btnBanner').disabled = !curType;
  $('btnLocation').classList.toggle('activo', ltOn('ubicacion'));
  // Letreros al aire: uno por tipo, cada uno se quita con su ✕.
  const act = $('letrerosActivos'); act.replaceChildren();
  const on = LT_TIPOS.filter(ltOn);
  if (!on.length) act.append(el('span', 'letrero-estado', state.settings.showBanner ? 'Ninguno al aire' : 'Apagados en Ajustes'));
  for (const t of on) {
    const o = state.letreros[t];
    const chip = el('span', 'chip chip-nombre chip-aire');
    chip.append(el('span', 'usar', LT_NOMBRE[t] + ': ' + (o.punto ? `Punto ${o.punto}: ` : '') + o.title));
    const del = el('button', 'quitar'); del.append(icon('cerrar', { size: 14 })); del.type = 'button'; del.title = 'Quitar este letrero'; del.setAttribute('aria-label', 'Quitar letrero ' + LT_NOMBRE[t]);
    del.onclick = () => { hideLetrero(t); commit(); };
    chip.append(del); act.append(chip);
  }
  pintaTema();
  pintaOrden();
  pintaCamaras();

  renderCola();
  try { pintaGrande(); } catch {}
  $('tabSpOn').hidden = !state.speaker.visible;
  $('tabAvOn').hidden = !ltOn('aviso');
  $('tabMsgOn').hidden = state.item?.kind !== 'mensaje' || state.blank;
  const sp = state.speaker;
  $('btnSpeaker').textContent = sp.visible ? 'Ocultar nombre' : 'Mostrar nombre';
  $('btnSpeaker').className = 'btn ' + (sp.visible ? 'btn-sec activo' : 'btn-oro');
  if (sp.visible && document.activeElement !== $('spName') && document.activeElement !== $('spRole')) { $('spName').value = sp.title; $('spRole').value = sp.tag || ''; }
  const cargos = $('spCargos'); cargos.replaceChildren();
  for (const c of state.cargos || []) {
    const chip = el('span', 'chip chip-nombre' + ($('spRole').value.trim().toLowerCase() === c.toLowerCase() ? ' activo' : ''));
    const use = el('button', 'usar', c); use.type = 'button'; use.title = 'Usar este cargo';
    use.onclick = () => { $('spRole').value = c; $('spRole').dispatchEvent(new Event('input')); render(); $('spName').value.trim() ? $('btnSpeaker').focus() : $('spName').focus(); };
    const del = el('button', 'quitar'); del.append(icon('cerrar', { size: 12 })); del.type = 'button'; del.title = 'Quitar este cargo'; del.setAttribute('aria-label', 'Quitar cargo ' + c);
    del.onclick = () => { state.cargos = state.cargos.filter(x => x !== c); commit(); };
    chip.append(use, del); cargos.append(chip);
  }
  const mas = el('button', 'chip cargo-mas', '+ Guardar cargo'); mas.type = 'button';
  mas.title = 'Guarda lo que escribiste en Cargo para usarlo con un clic';
  mas.onclick = () => {
    const c = $('spRole').value;
    if (!c.trim()) { $('spRole').focus(); return toast('Escribe el cargo y luego presiona Guardar cargo.', 'info'); }
    guardarCargo(c); commit(); toast('Cargo guardado: ' + c.trim(), 'ok');
  };
  cargos.append(mas);
  const rec = $('spRecent'); rec.replaceChildren();
  for (const p of state.speakers) {
    const chip = el('span', 'chip chip-nombre');
    const use = el('button', 'usar', p.name + (p.role ? ' · ' + p.role : '')); use.type = 'button'; use.title = 'Poner este nombre';
    use.onclick = () => { $('spName').value = p.name; $('spRole').value = p.role || ''; showSpeaker(p.name, p.role || ''); };
    const del = el('button', 'quitar'); del.append(icon('cerrar', { size: 14 })); del.type = 'button'; del.title = 'Quitar de la lista'; del.setAttribute('aria-label', 'Quitar ' + p.name);
    del.onclick = () => { state.speakers = state.speakers.filter(x => x.name !== p.name || x.role !== p.role); commit(); };
    chip.append(use, del);
    rec.append(chip);
  }

  const avOn = avisoVisible();
  $('btnAviso').textContent = avOn ? 'Ocultar' : 'Mostrar';
  $('btnAviso').className = 'btn ' + (avOn ? 'btn-sec activo' : 'btn-oro');
  const avr = $('avRecent'); avr.replaceChildren();
  for (const a of state.avisos || []) {
    const chip = el('span', 'chip chip-nombre');
    const extra = [fechaTexto(a.fecha, a.hora), a.lugar].filter(Boolean).join(' · ');
    const use = el('button', 'usar', a.text + (a.tag ? ' · ' + a.tag : '') + (extra ? ' · ' + extra : '')); use.type = 'button'; use.title = 'Mostrar: ' + use.textContent;
    use.onclick = () => { fillAviso(a); showAviso(a); };
    const del = el('button', 'quitar'); del.append(icon('cerrar', { size: 14 })); del.type = 'button'; del.title = 'Quitar de la lista'; del.setAttribute('aria-label', 'Quitar ' + a.text);
    del.onclick = () => { state.avisos = state.avisos.filter(x => avKey(x) !== avKey(a)); commit(); };
    chip.append(use, del);
    avr.append(chip);
  }

  const list = $('slides'); list.replaceChildren();
  if (item && item.slides.length > 1) {
    item.slides.forEach((s, i) => {
      const li = el('li', i === state.index ? 'cur' : '');
      li.append(el('b', '', item.kind === 'bible' ? s.header : item.kind === 'mensaje' ? 'Parte ' + (i + 1) : s.lines?.length ? (s.label || 'Parte ' + (i + 1)) : 'Portada'),
        el('span', '', s.text || (s.lines?.length ? s.lines.join(' / ') : s.title)));
      li.onclick = () => actions.go(i);
      li.title = 'Poner esta parte';
      list.append(li);
    });
    list.children[state.index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  const h = $('history'); h.replaceChildren();
  $('histN').textContent = state.history.length || '';
  $('noHistory').hidden = state.history.length > 0;
  $('clearHistory').hidden = !state.history.length;
  for (const entry of state.history.slice(0, 12)) {
    const li = el('li');
    const del = el('button', 'quitar'); del.append(icon('cerrar', { size: 14 })); del.type = 'button'; del.title = 'Quitar de la lista'; del.setAttribute('aria-label', 'Quitar de la lista');
    del.onclick = e => { e.stopPropagation(); state.history = state.history.filter(x => x !== entry); commit(); };
    const k = el('span', 'k'); k.append(kindIcon(entry.ref.kind));
    li.append(k, el('span', 't', entry.label), el('span', 'when', ago(entry.at)), del);
    li.title = 'Volver a ponerlo en pantalla';
    li.onclick = () => actions.air(entry.ref);
    h.append(li);
  }
}

// ---------- sugerencias ----------
function addSuggestion(item) {
  const now = Date.now();
  if (seen.has(item.key) && now - seen.get(item.key) < 120000) return false;
  if (state.item?.key === item.key) return false;
  seen.set(item.key, now);
  if (item.kind === 'bible' && item.from) {
    dropWhere(s => s.item.kind === 'bible' && !s.item.from && s.item.book === item.book && s.item.chapter === item.chapter && now - s.at < 30000);
  }
  suggestions.unshift({ id: now + Math.random(), item, at: now });
  suggestions = suggestions.slice(0, 8);
  renderSuggestions();
  // Si dicen el tema y todavía no hay, se escribe solo (no sale a la pantalla hasta que lo pidas).
  if (item.kind === 'theme' && !state.theme && document.activeElement !== $('theme')) { state.theme = item.text.slice(0, 200); commit(); }
  return true;
}
function dropWhere(fn) {
  const before = suggestions.length;
  suggestions = suggestions.filter(s => !fn(s));
  if (suggestions.length !== before) renderSuggestions();
}
function accept(s) {
  let ref = s.item;
  if (ref.kind === 'theme') {
    const input = document.querySelector(`[data-sid="${s.id}"] input`);
    ref = { kind: 'theme', text: input ? input.value : ref.text };
  }
  dropWhere(x => x.id === s.id);
  actions.air(ref);
}
function dismiss(s) { seen.set(s.item.key, Date.now()); dropWhere(x => x.id === s.id); }

function renderSuggestions() {
  const ol = $('suggestions'); ol.replaceChildren();
  $('noSuggestions').hidden = suggestions.length > 0;
  if ($('vozPlegar')) pintaPlegar();
  suggestions.forEach((s, i) => {
    const li = el('li', 'card' + (i === 0 ? ' first' : ''));
    li.dataset.sid = s.id;
    const label = el('div', 'label');
    if (s.item.kind === 'theme') {
      const input = el('input', 'campo'); input.value = s.item.text; input.maxLength = 200; input.title = 'Puedes corregirlo antes de ponerlo';
      input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); accept(s); } };
      label.append(input);
    } else {
      label.textContent = s.item.label;
      if (s.item.snippet) label.append(el('span', 'snip', '“' + s.item.snippet + '”'));
    }
    const go = el('button', 'btn btn-primario', 'Poner'); go.title = 'Poner en pantalla'; go.type = 'button'; go.onclick = () => accept(s);
    const no = el('button', 'btn btn-mini'); no.append(icon('cerrar', { size: 16 })); no.setAttribute('aria-label', 'Descartar'); no.type = 'button'; no.title = 'Descartar'; no.onclick = () => dismiss(s);
    const acc = el('div', 'acc'); acc.append(go, botonDespues(s.item, () => dropWhere(x => x.id === s.id)), no);
    const k = el('span', 'kind'); k.append(kindIcon(s.item.kind, 24));
    li.append(k, label, acc,
      el('div', 'meta', KIND[s.item.kind] + (s.item.byText ? ' · lo leyó sin decir la cita · ' + ago(s.at) : ' · se dijo ' + ago(s.at))
        + (s.item.kind === 'theme' ? ' · puedes corregirlo' : '')));
    ol.append(li);
  });
}
setInterval(() => { if (suggestions.length) renderSuggestions(); }, 30000);

// ---------- voz ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, listening = false, lastFinal = '', heardWords = '', restartDelay = 250;
const micBtn = $('btnMic'), micStatus = $('micStatus');
const finalsEl = el('div'), interimEl = el('div', 'interim');
$('transcript').append(interimEl, finalsEl);

function setMic(on, text) {
  micBtn.classList.toggle('on', on);
  micBtn.replaceChildren(icon(on ? 'detener' : 'mic'), on ? 'Dejar de escuchar' : 'Escuchar');
  if (text) micStatus.textContent = text;
}
let liveMeter = null;
async function startLiveMeter() {
  if (liveMeter || !navigator.mediaDevices?.getUserMedia) return;
  try {
    liveMeter = await openMeter(({ level, verdict }) => {
      $('micNivel').style.width = level + '%';
      $('micNivelBox').dataset.estado = verdict;
      $('micAviso').textContent = METER_TXT[verdict] || '';
    });
    $('micNivelBox').hidden = false;
    $('micDevice').textContent = 'Escuchando con: ' + liveMeter.label;
  } catch {}
}
function stopLiveMeter() { liveMeter?.close(); liveMeter = null; $('micNivelBox').hidden = true; $('micAviso').textContent = ''; }

function startListening() {
  if (!SR) return toast('El reconocimiento de voz solo funciona en Google Chrome o Microsoft Edge.');
  if (!catalog) return toast('Aún se está cargando el catálogo, intenta en un segundo.', 'info');
  listening = true;
  if (document.body.classList.contains('voz-plegada')) setVozPlegada(false);
  rec = new SR();
  rec.lang = state.settings.voiceLang || 'es-MX';
  rec.continuous = true;
  rec.interimResults = true;
  rec.onstart = () => { restartDelay = 250; ultimaVoz = Math.max(ultimaVoz, Date.now() - 1000); setMic(true, 'Escuchando… Habla cerca del micrófono para probar: di “Juan tres dieciséis”.'); if (!micTest) startLiveMeter(); };
  rec.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      ultimaVoz = Date.now();
      if (r.isFinal) { const t = r[0].transcript.trim(); heard(t); if (!micTest) subtitulo(t, true); } else interim += r[0].transcript;
    }
    interimEl.textContent = interim;
    if (interim && !micTest) subtitulo(interim, false);
  };
  rec.onerror = e => {
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      listening = false; setMic(false, 'El navegador no tiene permiso para usar el micrófono. Da clic en el candado de la barra de direcciones.');
    } else if (e.error === 'audio-capture') {
      micStatus.textContent = 'No se detecta micrófono. Revisa que el receptor esté conectado.';
    } else if (e.error === 'network') {
      micStatus.textContent = 'Sin internet: el reconocimiento de voz necesita conexión. Reintentando…';
      restartDelay = Math.min(restartDelay * 2, 8000);
    } else micStatus.textContent = 'Error de voz: ' + e.error;
  };
  rec.onend = () => {
    if (listening) setTimeout(() => { if (listening) try { rec.start(); } catch {} }, restartDelay);
    else setMic(false, 'El micrófono está apagado. Presiona Escuchar para volver a empezar.');
  };
  try { rec.start(); } catch (err) { toast('No se pudo iniciar el micrófono: ' + err.message); }
}
function stopListening() { listening = false; stopLiveMeter(); try { rec?.stop(); } catch {} setMic(false, 'El micrófono está apagado. Presiona Escuchar para volver a empezar.'); interimEl.textContent = ''; }
micBtn.onclick = async () => {
  if (listening) return stopListening();
  if (oidoVisto && $('oidoRemoto').dataset.estado !== 'pausa' && !(await modal({ title: 'Ya se está escuchando en otra computadora',
    text: 'El Oído de la otra laptop ya está mandando lo que dice el expositor. Si también escuchas aquí, las sugerencias pueden salir repetidas o mezcladas.', ok: 'Escuchar de todos modos', cancel: 'Cancelar' }))) return;
  startListening();
};
micBtn.replaceChildren(icon('mic'), 'Escuchar');
if (!SR) { micBtn.disabled = true; micStatus.textContent = 'Abre la cabina en Google Chrome o Edge para usar la voz. El buscador funciona igual.'; }

function heard(text) {
  if (!text || !catalog) return;
  // Se analiza junto con el fragmento anterior para no perder citas partidas en dos.
  const { items, context } = catalog.detector.detect(lastFinal + ' ' + text, { mode: 'speech', context: ctx });
  ctx = context; lastFinal = text;
  // Si leyó el versículo sin decir la cita, se busca por lo que dijo.
  heardWords = (heardWords + ' ' + text).split(/\s+/).slice(-60).join(' ');
  const [verse] = catalog.findVerses(heardWords, { mode: 'speech', limit: 1 });
  if (verse && !items.some(i => i.key === verse.key)) { items.push(verse); ctx = { ...ctx, book: verse.book, chapter: verse.chapter }; }
  if (!micTest) {
    registrar('oido', text);
    for (const it of items) registrar('detectados', { kind: it.kind, label: it.label });
  }
  const line = el('p'); line.style.margin = '0 0 6px';
  line.append(document.createTextNode(text + ' '));
  // Durante la prueba de micrófono no se llenan las sugerencias de la cabina.
  if (micTest) { micTestHeard(text, items); return; }
  oirPuntos(text);
  for (const it of items) if (addSuggestion(it)) { const mk = el('mark'); mk.append(kindIcon(it.kind, 13), ' ' + it.label); line.append(mk, document.createTextNode(' ')); }
  finalsEl.prepend(line);
  while (finalsEl.children.length > 40) finalsEl.lastChild.remove();
}
window.simularVoz = t => { heard(t); if (!micTest) subtitulo(t, true); }; // para probar sin micrófono desde la consola

// ---------- Oído en otra computadora ----------
// La laptop que tiene el micrófono abre /oido y manda aquí el texto que reconoce.
let oidoVisto = 0, oidoNombre = '', oidoVersion = '', ultimaVoz = 0;
const oido = createOidoLink(room, msg => {
  if (msg.t === 'voz' || msg.t === 'parcial') ultimaVoz = Date.now();
  if (msg.t === 'estado') oidoVersion = msg.version || '';
  if (msg.t === 'voz') { const t = String(msg.text || '').slice(0, 500); heard(t); subtitulo(t, true); }
  else if (msg.t === 'parcial') { $('oidoParcial').textContent = String(msg.text || '').slice(-160); subtitulo(String(msg.text || '').slice(-300), false); }
  else if (msg.t === 'estado') {
    oidoVisto = msg.bye ? 0 : Date.now(); oidoNombre = msg.name || '';
    const box = $('oidoRemoto');
    box.hidden = !oidoVisto;
    box.dataset.estado = msg.on ? msg.verdict : 'pausa';
    $('oidoTitulo').textContent = msg.on ? `Escuchando desde otra computadora${oidoNombre ? ' (' + oidoNombre + ')' : ''}` : 'La otra computadora está conectada, pero no está escuchando';
    $('oidoNivel').style.width = (msg.on ? msg.level : 0) + '%';
    $('oidoDevice').textContent = msg.on && msg.device ? 'Micrófono: ' + msg.device : '';
    $('oidoAviso').textContent = msg.on ? (METER_TXT[msg.verdict] || '') : '';
    if (!msg.on) $('oidoParcial').textContent = '';
  }
});
let pingN = 0;
setInterval(() => {
  if (++pingN % 2 === 0) oido.send({ t: 'cabina', name: '' }); // cada 4 s
  if (oidoVisto && Date.now() - oidoVisto > 12000) {
    oidoVisto = 0;
    $('oidoRemoto').hidden = false; $('oidoRemoto').dataset.estado = 'pausa';
    $('oidoTitulo').textContent = 'Se perdió la conexión con la otra computadora';
    $('oidoAviso').textContent = 'Revisa que la página del Oído siga abierta y que haya internet.';
    $('oidoParcial').textContent = ''; $('oidoDevice').textContent = '';
  }
}, 2000);
$('oidoLink').value = absolute('/oido', { sala: room });

// ---------- En el celular ----------
// La voz del celular no es confiable: se ofrece el Oído en una laptop, con opción de forzarla.
if (esCelular) {
  document.body.classList.add('celular');
  $('vozCelular').hidden = false;
  $('vozCelularCopiar').onclick = () => $('oidoCopiar').click();
  $('vozCelularForzar').onclick = () => { document.body.classList.add('voz-forzada'); $('vozCelular').hidden = true; };
}
// Escuchar se puede plegar en pantallas chicas (empieza plegado ahí); muestra cuántas sugerencias hay.
const PLEGAR_KEY = 'cabina-voz-plegada';
const chica = matchMedia('(max-width: 700px)');
function setVozPlegada(on, guardar = true) {
  document.body.classList.toggle('voz-plegada', on);
  $('vozPlegar').setAttribute('aria-expanded', String(!on));
  pintaPlegar();
  if (guardar) try { localStorage.setItem(PLEGAR_KEY, on ? '1' : '0'); } catch {}
}
function pintaPlegar() {
  const plegada = document.body.classList.contains('voz-plegada'), n = suggestions?.length || 0;
  const puntos = !$('propPuntos').hidden; // la voz propuso subtema o puntos
  $('vozPlegar').textContent = plegada ? (puntos ? 'Ver puntos del tema' : n ? `Ver sugerencias (${n})` : 'Mostrar') : 'Ocultar';
  $('vozPlegar').classList.toggle('con-avisos', plegada && (n > 0 || puntos));
}
$('vozPlegar').onclick = () => setVozPlegada(!document.body.classList.contains('voz-plegada'));
setVozPlegada((() => { try { const v = localStorage.getItem(PLEGAR_KEY); if (v != null) return v === '1'; } catch {} return chica.matches; })(), false);
marcarDesliz(document.querySelector('.col-tabs'));
$('oidoCopiar').onclick = async () => {
  try { await navigator.clipboard.writeText($('oidoLink').value); toast('Enlace copiado.', 'ok'); }
  catch { $('oidoLink').select(); toast('Selecciónalo y cópialo con Ctrl + C.', 'info'); }
};

// ---------- Prueba de micrófono ----------
const PHRASES = [
  { say: 'Juan capítulo tres, versículo dieciséis', expect: 'Juan 3:16', ok: i => i.kind === 'bible' && i.label === 'Juan 3:16' },
  { say: 'Cantemos el himno número uno', expect: 'Himno 1', ok: i => i.kind === 'hymn' && i.number === 1 },
  { say: 'El tema de hoy es la fe que vence al mundo', expect: 'Tema', ok: i => i.kind === 'theme' },
  { say: 'Jehová es mi pastor, nada me faltará, en lugares de delicados pastos', expect: 'Salmos 23:1 (sin decir la cita)', ok: i => i.kind === 'bible' && i.byText && i.label === 'Salmos 23:1' }
];
let micTest = null;
function micTestHeard(text, items) {
  if (!micTest) return;
  $('micHeard').textContent = text;
  PHRASES.forEach((p, n) => { if (items.some(p.ok)) micTest.done.add(n); });
  renderPhrases();
}
function renderPhrases() {
  $('micPhrases').replaceChildren(...PHRASES.map((p, n) => {
    const li = el('li', micTest?.done.has(n) ? 'hecho' : '');
    const txt = el('span', '', '“' + p.say + '”'); txt.append(el('small', '', 'Debe aparecer: ' + p.expect));
    const ok = el('span', 'ok'); ok.append(icon('ok', { size: 14 }));
    li.append(ok, txt);
    return li;
  }));
}
async function openMicTest() {
  micTest = { done: new Set(), startedListening: false };
  renderPhrases();
  $('micHeard').textContent = '—';
  $('micTest').showModal();
  try {
    stopLiveMeter();
    const meter = await openMeter(({ level, verdict }) => {
      if (!micTest) return;
      $('micLevel').style.width = level + '%';
      $('micLevel').parentElement.dataset.estado = verdict;
      $('micHint').textContent = METER_TXT[verdict] || 'Habla: la barra debe moverse con tu voz. Si grita, debe quedarse fuera de lo rojo.';
    });
    $('micName').textContent = meter.label;
    micTest.meter = meter;
    // Lista de micrófonos conectados (el reconocimiento usa el predeterminado del navegador).
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
    $('micList').textContent = devices.length > 1 ? 'Micrófonos conectados: ' + devices.map(d => d.label || 'sin nombre').join(' · ') : '';
  } catch (err) {
    $('micName').textContent = 'No hay permiso para usar el micrófono';
    $('micHint').textContent = 'Da clic en el candado de la barra de direcciones y permite el micrófono.';
  }
  if (!listening && SR) { micTest.startedListening = true; startListening(); }
}
function closeMicTest() {
  if (!micTest) return;
  micTest.meter?.close();
  if (micTest.startedListening) stopListening();
  micTest = null;
  if (listening) startLiveMeter();
}
$('btnMicTest').onclick = openMicTest;
$('micTestClose').onclick = () => $('micTest').close();
$('micTest').addEventListener('close', closeMicTest);

// ---------- buscador ----------
const search = $('search');
let searchTimer;
search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { results = catalog ? catalog.search(search.value) : []; sel = 0; renderResults(); }, 60);
});
search.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(results.length - 1, sel + 1); renderResults(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); renderResults(); }
  else if (e.key === 'Enter') { e.preventDefault(); if (results[sel]) { actions.air(results[sel]); search.select(); } }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); search.value = ''; results = []; renderResults(); search.blur(); }
});
function renderResults() {
  const ol = $('results'); ol.replaceChildren();
  results.forEach((r, i) => {
    const li = el('li', i === sel ? 'sel' : '');
    const k = el('span', 'k'); k.append(kindIcon(r.kind));
    li.append(k, el('span', 't', r.label));
    if (i === sel) li.append(el('span', 'hint', 'Enter para poner'));
    li.title = 'Poner en pantalla';
    li.onclick = () => actions.air(r);
    li.append(botonDespues(r));
    ol.append(li);
  });
  ol.children[sel]?.scrollIntoView({ block: 'nearest' });
  pintaPrevio();
}

// ---------- "Lo último que pusiste": se puede plegar (se recuerda en esta computadora) ----------
const HIST_KEY = 'cabina-historial-plegado';
function setHist(plegado) {
  document.body.classList.toggle('hist-cerrado', plegado);
  $('histToggle').setAttribute('aria-expanded', String(!plegado));
  try { localStorage.setItem(HIST_KEY, plegado ? '1' : '0'); } catch {}
}
$('histToggle').onclick = () => setHist(!document.body.classList.contains('hist-cerrado'));
try { setHist(localStorage.getItem(HIST_KEY) !== '0'); } catch { setHist(true); }
// "Para después" también se pliega (abierto o cerrado se recuerda en esta computadora).
const COLA_KEY = 'cabina-cola-plegada';
function setCola(plegado) {
  document.body.classList.toggle('cola-cerrada', plegado);
  $('colaToggle').setAttribute('aria-expanded', String(!plegado));
  try { localStorage.setItem(COLA_KEY, plegado ? '1' : '0'); } catch {}
}
$('colaToggle').onclick = () => setCola(!document.body.classList.contains('cola-cerrada'));
try { setCola(localStorage.getItem(COLA_KEY) === '1'); } catch {}

// ---------- Para después (cola) ----------
// Cuando el expositor anuncia algo que va a leer o cantar más adelante, se aparta aquí.
function botonDespues(ref, despues = () => {}) {
  const b = el('button', 'quitar despues'); b.type = 'button'; b.dataset.completo = ''; b.title = 'Apartar para después'; b.setAttribute('aria-label', 'Apartar para después');
  b.append(icon('mas', { size: 16 }));
  b.onclick = e => {
    e.stopPropagation();
    const clean = { ...ref }; delete clean.slides; delete clean.banner;
    if (!(state.cola || []).some(c => c.label === ref.label)) state.cola = [...(state.cola || []), { ref: clean, label: ref.label, kind: ref.kind }].slice(-20);
    despues(); commit(); toast('Apartado para después: ' + ref.label, 'ok');
  };
  return b;
}
function renderCola() {
  const ol = $('cola'); ol.replaceChildren();
  $('colaBox').hidden = !(state.cola || []).length;
  $('colaN').textContent = (state.cola || []).length || '';
  for (const c of state.cola || []) {
    const li = el('li'); const k = el('span', 'k'); k.append(kindIcon(c.kind));
    const del = el('button', 'quitar'); del.type = 'button'; del.title = 'Quitar'; del.append(icon('cerrar', { size: 14 }));
    del.onclick = e => { e.stopPropagation(); state.cola = state.cola.filter(x => x.label !== c.label); commit(); };
    li.append(k, el('span', 't', c.label), del);
    li.title = 'Poner en pantalla';
    li.onclick = () => actions.air(c.ref);
    ol.append(li);
  }
}
$('colaVaciar').onclick = () => { state.cola = []; commit(); };

// ---------- Registro del culto (lo que se escuchó y lo que se puso) ----------
// Se guarda en esta computadora y, con Supabase, también en la nube (por sala y por día).
// Así se puede descargar después desde Salas aunque se cierre o se cambie de laptop.
const REG_KEY = 'cabina-registro:' + room + (practica ? ':practica' : '');
let registro = (() => { try { const r = JSON.parse(localStorage.getItem(REG_KEY) || 'null'); if (r?.fecha === hoy()) return r; } catch {} return null; })()
  || nuevoRegistro();
let regTimer, nubeTimer, nube = null; // nube: { sb, teamId } cuando se puede subir
function registrar(tipo, dato) {
  if (registro.fecha !== hoy()) registro = nuevoRegistro();
  const lista = registro[tipo];
  if (tipo !== 'oido' && lista.length && lista[lista.length - 1].label === dato.label && Date.now() - lista[lista.length - 1].at < 60000) return;
  // Lo que se pone en pantalla lleva quién lo puso (útil cuando hay dos cabinas abiertas o cambio de turno).
  lista.push(tipo === 'oido' ? { at: Date.now(), text: dato } : { at: Date.now(), ...(tipo === 'puestos' && yoNombre ? { quien: yoNombre } : {}), ...dato });
  clearTimeout(regTimer);
  regTimer = setTimeout(() => { try { localStorage.setItem(REG_KEY, JSON.stringify(registro)); } catch {} pintaRegistro(); }, 800);
  programarSubida();
}
// Se sube como mucho cada 20 s (y al cerrar), para no gastar peticiones.
function programarSubida(ya = false) {
  if (!nube || nubeTimer && !ya) return;
  clearTimeout(nubeTimer);
  nubeTimer = setTimeout(async () => {
    nubeTimer = null;
    const err = await subirRegistro(nube.sb, { room, teamId: nube.teamId, registro }).catch(e => e);
    $('registroNube').textContent = err ? 'No se pudo guardar en la nube; queda en esta computadora.' : 'Guardado en la nube a las ' + hora(Date.now()) + '.';
  }, ya ? 0 : 20000);
}
addEventListener('pagehide', () => { if (nubeTimer) programarSubida(true); });
async function conectarRegistroNube(teamId) {
  if (demo || practica || !teamId || soloVer) return;
  const sb = await supa();
  const { data } = await sb.from('registros').select('datos').eq('room_id', room).eq('fecha', hoy()).maybeSingle();
  if (data?.datos) { registro = juntar(registro, data.datos); pintaRegistro(); }
  nube = { sb, teamId };
  $('registroNube').textContent = 'Se guarda también en la nube. Lo descargas después desde Salas.';
}
// La cita que se acaba de poner queda anotada con su punto del tema.
function marcarPunto(label, i) {
  const e = [...registro.puestos].reverse().find(x => x.label === label);
  if (!e) return;
  if (i < 0) delete e.punto; else e.punto = `${i + 1}. ${state.tema.puntos[i] || ''}`.trim();
  clearTimeout(regTimer);
  regTimer = setTimeout(() => { try { localStorage.setItem(REG_KEY, JSON.stringify(registro)); } catch {} pintaRegistro(); }, 800);
  programarSubida();
}
function pintaRegistro() {
  const n = registro.oido.length, p = registro.puestos.length;
  $('registroInfo').textContent = n || p ? `${n} frases escuchadas · ${p} cosas puestas en pantalla` : 'Todavía no hay nada.';
}
const hora = t => new Date(t).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
$('regDescargar').onclick = () => descargarTexto(textoRegistro(registro, { sala: $('navSala')?.textContent || '', practica }),
  `culto-${registro.fecha}${practica ? '-practica' : ''}.txt`);
$('regBorrar').onclick = async () => {
  if (!(await modal({ title: 'Empezar un registro nuevo', text: 'Se borra lo que se ha guardado hoy de esta sala (aquí y en la nube). Si lo quieres, descárgalo antes.', ok: 'Borrar y empezar', danger: true }))) return;
  registro = nuevoRegistro();
  try { localStorage.removeItem(REG_KEY); } catch {}
  pintaRegistro();
  if (nube) programarSubida(true);
};
pintaRegistro();

// ---------- Semáforo de conexiones ----------
let fuentesObs = 0, fuentes = [];
const vig = vigilar(practica ? 'practica:' + room : room, lista => {
  fuentes = lista; fuentesObs = lista.filter(x => x.tipo === 'obs').length; fuentesCam = lista.filter(x => x.tipo === 'camaras').length;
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
function pintaSemaforo() {
  const set = (k, ok, txt, title) => { const n = document.querySelector(`#semaforo [data-s="${k}"]`); if (!n) return; n.dataset.ok = ok; n.textContent = txt; n.title = title; };
  const sync = $('navSala')?.dataset.sync;
  const red = navigator.onLine && sync !== 'error';
  set('red', red ? 'si' : 'no', 'Red', red ? 'Hay conexión' : 'Sin conexión: OBS no recibe cambios y la voz no funciona');
  if (practica) set('obs', 'na', 'OBS', 'Modo práctica: no se manda nada a OBS');
  else set('obs', fuentesObs ? 'si' : 'no', fuentesObs > 1 ? `OBS ×${fuentesObs}` : 'OBS',
    fuentesObs ? `OBS está recibiendo (${fuentesObs} ${fuentesObs > 1 ? 'fuentes' : 'fuente'} de Navegador)` : 'No hay ninguna fuente de OBS conectada a esta sala');
  const mic = listening || (oidoVisto && $('oidoRemoto').dataset.estado !== 'pausa');
  set('mic', mic ? 'si' : 'apagado', 'Mic', mic ? (listening ? 'Escuchando en esta computadora' : 'Escuchando desde otra computadora (Oído)') : 'Nadie está escuchando');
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
const masNueva = () => fuentes.some(f => f.version && f.version > VERSION_APP) || (oidoVersion && oidoVersion > VERSION_APP);
const desde = {}; // problema → desde cuándo
let ocultos = {}, saludAntes = new Map();
const REV_KEY = 'cabina-revision:' + room;
const ultimaRevision = () => { try { return JSON.parse(localStorage.getItem(REV_KEY) || 'null'); } catch { return null; } };
function problemas() {
  const p = [], ahora = Date.now();
  const mantener = (k, si) => { if (si) desde[k] ??= ahora; else delete desde[k]; return si && ahora - desde[k] >= 0; };
  const pasaron = (k, ms) => desde[k] && ahora - desde[k] >= ms;
  if (practica || demo && !qs.has('salud')) return p;
  const directo = envioDirecto?.estado === 'conectado';
  if (mantener('red', sync.status === 'error' || !navigator.onLine) && pasaron('red', 3000))
    p.push(directo ? { k: 'red', nivel: 'info', txt: 'Sin internet, pero OBS recibe por la conexión directa.' }
      : { k: 'red', nivel: 'mal', txt: 'Sin internet: OBS no recibe los cambios.', accion: ['Configurar la conexión directa', () => $('btnSettings').click()] });
  if (mantener('obs', !fuentesObs && !soloVer) && pasaron('obs', 12000))
    p.push({ k: 'obs', nivel: 'mal', txt: 'Ninguna fuente de Gráficos de OBS está conectada a esta sala.', accion: ['Cómo conectar OBS', () => $('obsConfig').click()] });
  const vs = viejas();
  if (mantener('version', vs.length > 0) && vs.length)
    p.push({ k: 'version', nivel: 'aviso', txt: `Versión vieja en OBS: ${[...new Set(vs.map(nombreFuente))].join(', ')}. Clic derecho en la fuente → Propiedades → Actualizar caché de la página actual.` });
  if (mantener('cabina-vieja', masNueva()))
    p.push({ k: 'cabina-vieja', nivel: 'aviso', txt: 'Esta cabina tiene una versión más vieja que OBS: recárgala con Ctrl + Shift + R.', accion: ['Recargar', () => location.reload()] });
  const cfg = leerDirecto(room);
  if (mantener('directo', cfg.on && envioDirecto && envioDirecto.estado !== 'conectado') && pasaron('directo', 10000))
    p.push({ k: 'directo', nivel: 'aviso', txt: 'La conexión directa con OBS no está conectada (se reintenta sola). ' + (TEXTO_ESTADO[envioDirecto.estado] || '') });
  const micActivo = listening || (oidoVisto && $('oidoRemoto').dataset.estado !== 'pausa');
  if (mantener('mic', micActivo && ultimaVoz && ahora - ultimaVoz > 120000))
    p.push({ k: 'mic', nivel: 'aviso', txt: `El micrófono lleva ${Math.round((ahora - ultimaVoz) / 60000)} minutos sin oír nada. ¿Está prendido el receptor?`, accion: ['Probar el micrófono', () => $('btnMicTest').click()] });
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
  if (registro.fecha !== hoy()) registro = nuevoRegistro();
  (registro.eventos ??= []).push({ at: Date.now(), text });
  try { localStorage.setItem(REG_KEY, JSON.stringify(registro)); } catch {}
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
  const ev = registro.fecha === hoy() ? registro.eventos || [] : [];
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
let revisando = false, ecosRevision = [], saladeEquipo = null;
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
  if (catalog) marca(catalog.counts.songs ? 'ok' : 'aviso', 'Cantos y Biblia', `${catalog.counts.hymns} himnos y ${catalog.counts.coros} coros cargados; la Biblia está lista.`);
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
    const ecos = ecosRevision = await vig.ping(4500, id => envioDirecto?.estado === 'conectado' && envioDirecto.ping(id));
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
    const r = envioDirecto?.estado === 'conectado' ? 'conectado' : await probarDirecto(cfg);
    const contestan = new Set(ecosRevision.filter(e => e.via === 'directo').map(e => e.de)).size;
    marca(r === 'conectado' ? (contestan ? 'ok' : 'aviso') : 'mal', r === 'conectado' ? 'Conexión directa con OBS' : 'La conexión directa no conecta',
      r === 'conectado' ? (contestan ? `${contestan} fuente(s) de OBS contestaron sin pasar por internet.` : 'OBS contesta, pero ninguna fuente escucha: falta la fuente Cámaras (con contraseña) o el enlace de Gráficos con la contraseña.')
        : TEXTO_ESTADO[r] || 'Revisa la dirección, el puerto y la contraseña en Ajustes.');
  }
  // 6. Micrófono
  if (oidoVisto) marca('ok', 'Micrófono en otra laptop (Oído)', oidoNombre ? 'Conectado: ' + oidoNombre : 'Conectado.');
  else if (!SR) marca('aviso', 'Micrófono', 'Este navegador no reconoce voz: usa Chrome o Edge (o el Oído en otra laptop).');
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
  if (!demo && saladeEquipo) {
    const sb = await supa();
    const { data, error } = await sb.from('respaldos').select('creado').eq('team_id', saladeEquipo).order('creado', { ascending: false }).limit(1);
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
  if (soloVer || practica) return toast(practica ? 'En modo práctica no sale nada a OBS: el simulacro se hace en la cabina normal.' : 'Tu papel no te deja poner cosas al aire.', 'info');
  if (!catalog) return toast('Espera a que carguen los cantos.', 'info');
  if (!(await modal({ title: 'Simulacro', text: 'Durante unos 30 segundos salen en OBS y en las TVs un himno, una cita, el tema y subtítulos de prueba. Hazlo cuando no estés transmitiendo. Al terminar, todo regresa a como estaba.', ok: 'Empezar el simulacro' }))) return;
  revisando = true; $('revCorrer').disabled = $('revSimulacro').disabled = true;
  const antes = structuredClone(state);
  const ol = $('revSim'); ol.replaceChildren(); $('revSimBox').hidden = false;
  const espera = ms => new Promise(r => setTimeout(r, ms));
  const llego = async () => { const ecos = await vig.ping(2500); return ecos.filter(e => (e.rev || 0) >= state.rev); };
  const paso = async (titulo, hacer) => {
    const li = fila(ol, 'espera', titulo);
    hacer(); commit();
    await espera(1500);
    const ok = await llego(), nombres = [...new Set(ok.map(nombreFuente))];
    li.remove();
    fila(ol, ok.length ? 'ok' : 'mal', titulo, ok.length ? 'Llegó a: ' + nombres.join(', ') : 'No lo confirmó ninguna fuente de OBS.');
    return ok.length;
  };
  try {
    const himno = catalog.search('h1')[0] || catalog.search('c1')[0];
    const cita = catalog.search('Juan 3:16')[0];
    const sinAviso = { ...state.settings, showBanner: true, bannerSeconds: 0 };
    state.settings = sinAviso;
    let bien = 0, total = 0;
    if (himno) { total++; bien += await paso('Himno', () => { const it = catalog.resolve(himno); state.item = it; state.index = 0; state.blank = false; showLetrero(TYPE_OF[it.kind], it.banner.tag, it.banner.title, { secs: 0 }); }) ? 1 : 0; }
    if (himno) { total++; bien += await paso('Siguiente parte del himno', () => { state.index = Math.min(1, state.item.slides.length - 1); }) ? 1 : 0; }
    if (cita) { total++; bien += await paso('Cita bíblica', () => { const it = catalog.resolve(cita); state.item = it; state.index = 0; showLetrero('lectura', it.banner.tag, it.banner.title, { secs: 0 }); }) ? 1 : 0; }
    total++; bien += await paso('Tema', () => { showLetrero('tema', 'Tema', 'Simulacro de Cabina en Vivo', { secs: 0 }); }) ? 1 : 0;
    total++; bien += await paso('Subtítulos', () => { state.subtitulos = { on: true, texto: 'Esto es un simulacro: así se verían los subtítulos.' }; }) ? 1 : 0;
    total++; bien += await paso('Quitar todo', () => { state.item = null; hideLetreros(); state.subtitulos = { on: false, texto: '' }; }) ? 1 : 0;
    fila(ol, bien === total ? 'ok' : 'mal', bien === total ? 'Simulacro completo: todo llegó a OBS.' : `Llegaron ${bien} de ${total} pasos. Revisa las fuentes de OBS.`);
    anotarEvento(`Simulacro: llegaron ${bien} de ${total} pasos a OBS`);
  } finally {
    state = { ...antes, rev: state.rev };
    commit();
    revisando = false; $('revCorrer').disabled = $('revSimulacro').disabled = false;
  }
};

// ---------- Cambio de turno: nota y lo que ya está listo ----------
$('abrirNota').onclick = () => {
  if (soloVer) return toast('Tu papel no te deja cambiar la sala.', 'info');
  $('notaTexto').value = state.notaTurno?.texto || '';
  $('notaDlg').showModal();
};
$('notaDlg').addEventListener('close', () => {
  const v = $('notaDlg').returnValue;
  if (v === 'ok') { const t = $('notaTexto').value.trim().slice(0, 600); state.notaTurno = t ? { texto: t, quien: yoNombre || '', de: miCompu, at: Date.now() } : null; commit(); toast(t ? 'Nota guardada: la verá quien abra la cabina.' : 'Nota borrada.', 'ok'); }
  else if (v === 'borrar') { state.notaTurno = null; commit(); toast('Nota borrada.', 'ok'); }
});
// Al abrir la cabina: si alguien dejó una nota (o ya hay cosas preparadas), se enseña una vez.
const TURNO_KEY = 'cabina-turno-visto:' + room;
// Esta computadora (para no enseñarle su propia nota a quien la escribió).
const miCompu = (() => { try { let id = localStorage.getItem('cabina-compu'); if (!id) { id = Math.random().toString(36).slice(2, 10); localStorage.setItem('cabina-compu', id); } return id; } catch { return 'x'; } })();
function mostrarTurno() {
  if (practica || demo && !qs.has('turno')) return;
  const n = state.notaTurno, pasos = state.orden?.pasos || [], avisos = state.avisos || [], cola = state.cola || [];
  const tema = state.theme || '', puntos = state.tema?.puntos || [];
  let visto = {}; try { visto = JSON.parse(localStorage.getItem(TURNO_KEY) || '{}'); } catch {}
  const notaNueva = n?.at && n.at > (visto.nota || 0) && n.de !== miCompu;
  const preparado = pasos.length || avisos.length || cola.length || tema;
  if (!notaNueva && (!preparado || visto.dia === hoy())) return;
  try { localStorage.setItem(TURNO_KEY, JSON.stringify({ nota: n?.at || visto.nota || 0, dia: hoy() })); } catch {}
  $('turnoNota').hidden = !n?.texto;
  if (n?.texto) $('turnoNota').replaceChildren(el('b', '', `Nota${n.quien ? ' de ' + n.quien : ''} (${new Date(n.at).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'short' })}):`), el('p', '', n.texto));
  const items = [];
  if (pasos.length) items.push(`Orden del culto: ${pasos.length} pasos (${pasos.slice(0, 3).map(p => p.texto || p.label || '').filter(Boolean).join(', ')}${pasos.length > 3 ? '…' : ''})`);
  if (tema) items.push(`Tema: ${tema}${puntos.length ? ` (${puntos.length} puntos)` : ''}`);
  if (avisos.length) items.push(`Letreros guardados: ${avisos.length}`);
  if (cola.length) items.push(`Para después: ${cola.map(c => c.label).slice(0, 4).join(', ')}${cola.length > 4 ? '…' : ''}`);
  $('turnoListo').replaceChildren(...items.map(t => el('li', '', t)));
  $('turnoTitulo').textContent = items.length ? 'Ya está listo para este culto' : 'Te dejaron una nota';
  $('turnoDlg').showModal();
}
$('irArranque').href = withDemo('/arranque', { sala: room });
$('irTransmision').href = withDemo('/transmision', { sala: room });

// ---------- pestañas de la columna "Poner" ----------
function setTab(t) {
  for (const b of document.querySelectorAll('.tab')) { b.classList.toggle('activo', b.dataset.tab === t); b.setAttribute('aria-selected', b.dataset.tab === t); }
  for (const p of document.querySelectorAll('.tab-panel')) p.hidden = p.dataset.panel !== t;
}
for (const b of document.querySelectorAll('.tab')) b.onclick = () => setTab(b.dataset.tab);
$('temaCual').onclick = () => { setTab('tema'); $(state.theme ? (state.tema.puntos.length ? 'puntosLista' : 'subtema') : 'theme').scrollIntoView({ block: 'nearest' }); if (!state.theme) $('theme').focus(); };

// ---------- Solo ver ----------
function aplicarRemoto(s, pintar = true) {
  if (!s?.rev) return;
  state = { ...state, ...structuredClone(s), settings: { ...DEFAULT_SETTINGS, ...s.settings } };
  state.tema = { subtema: '', puntos: [], punto: -1, ...(s.tema || {}) };
  state.letreros ??= {}; state.speakers ??= []; state.cargos ??= []; state.avisos ??= []; state.cola ??= []; state.history ??= [];
  if (!Array.isArray(state.orden?.pasos)) state.orden = { pasos: [] };
  if (pintar) render();
}
function activarSoloVer(inicial) {
  soloVer = true;
  document.body.classList.add('solo-ver');
  $('soloVerBar').hidden = false;
  remoto = inicial?.rev ? inicial : null;
  // Lo que pone quien sí está en la cabina llega aquí en vivo.
  subscribe(room, s => { remoto = s; aplicarRemoto(s); });
}

// Los menús ⋯ los abre y cierra ui.js (en todas las páginas).
$('abrirOido').onclick = () => $('oidoDlg').showModal();
$('abrirRegistro').onclick = () => $('registroDlg').showModal();

// ---------- Resumen del culto (para WhatsApp o PDF) ----------
const nombreSala = () => $('navSala')?.textContent || '';
function abrirResumen() {
  $('resumenTexto').value = resumenRegistro(registro, { sala: nombreSala() });
  pintaResumen();
  $('resumenCompartir').hidden = !navigator.share;
  if ($('registroDlg').open) $('registroDlg').close();
  $('resumenDlg').showModal();
}
function pintaResumen() { $('resumenWhats').href = 'https://wa.me/?text=' + encodeURIComponent($('resumenTexto').value); }
$('abrirResumen').onclick = abrirResumen;
$('regResumen').onclick = abrirResumen;
$('resumenTexto').addEventListener('input', pintaResumen);
$('resumenCopiar').onclick = async () => {
  try { await navigator.clipboard.writeText($('resumenTexto').value); toast('Resumen copiado. Pégalo en WhatsApp.', 'ok'); }
  catch { $('resumenTexto').select(); toast('Selecciónalo y cópialo con Ctrl + C.', 'info'); }
};
$('resumenCompartir').onclick = () => navigator.share({ title: 'Resumen del culto', text: $('resumenTexto').value }).catch(() => {});
$('resumenPdf').onclick = () => imprimirResumen($('resumenTexto').value, `Culto ${registro.fecha}${nombreSala() ? ' · ' + nombreSala() : ''}`);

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
function subtitulo(texto, final) {
  if (!state.subtitulos?.on || soloVer) return;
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
  publicar(); // sin volver a dibujar la cabina
}
function pintaSubtitulos() {
  const on = !!state.subtitulos?.on;
  $('btnSubtitulos').setAttribute('aria-checked', String(on));
  $('btnSubtitulos').textContent = on ? 'Apagar los subtítulos' : 'Subtítulos en la transmisión';
  $('subtitulosBox').hidden = !on;
}
function ponerSubtitulos(on) {
  if (soloVer) return commit();
  clearTimeout(subBorrar); subFinales = []; subUltimo = '';
  state.subtitulos = { on, texto: '' };
  $('subtitulosTexto').textContent = listening || oidoVisto ? 'Esperando voz…' : 'Salen en OBS mientras se escucha: presiona Escuchar (o usa el Oído en otra laptop).';
  commit();
  if (on) toast('Subtítulos encendidos: lo que se escuche sale en la transmisión.', 'ok');
}
$('btnSubtitulos').onclick = () => ponerSubtitulos(!state.subtitulos?.on);
$('subtitulosDiseno').href = withDemo('/diseno', { sala: room, editar: 'subtitulos' });
$('subtitulosApagar').onclick = () => ponerSubtitulos(false);
for (const b of document.querySelectorAll('dialog [data-cerrar]')) b.onclick = () => b.closest('dialog').close();

// ---------- mensaje en pantalla completa ----------
{
  const titulo = $('msgTitulo'), texto = $('msgTexto');
  const ref = () => ({ kind: 'mensaje', titulo: titulo.value.trim(), texto: texto.value.trim().slice(0, MAX_TEXTO) });
  const info = () => {
    const m = texto.value.trim() ? armarMensaje(ref()) : null;
    $('msgInfo').textContent = m ? (m.slides.length > 1 ? `Se verá en ${m.slides.length} partes; avanzas con Siguiente.` : 'Cabe en una sola pantalla.') : '';
    $('btnMensaje').disabled = $('msgDespues').disabled = !m;
  };
  texto.addEventListener('input', info); titulo.addEventListener('input', info); info();
  $('msgForm').onsubmit = e => { e.preventDefault(); if (texto.value.trim()) actions.air(ref()); };
  $('msgDespues').onclick = () => {
    const m = armarMensaje(ref()); if (!m) return;
    if (!(state.cola || []).some(c => c.label === m.label)) state.cola = [...(state.cola || []), { ref: ref(), label: m.label, kind: 'mensaje' }].slice(-20);
    commit(); toast('Apartado para después: ' + m.label, 'ok');
  };
  $('msgLimpiar').onclick = () => { titulo.value = ''; texto.value = ''; info(); texto.focus(); };
}

// ---------- subtema y puntos del tema ----------
// Se escriben a mano junto al tema o los propone la voz. El punto en el que van sale debajo
// del tema en el letrero, y al poner una cita la cabina pregunta (sin estorbar) de qué punto es.
// Letrero de subtema y punto (debajo del tema). Qué lleva lo decide state.tema.ver:
//   sub        → "Subtema" / "El hogar como altar"
//   sub-punto  → "El hogar como altar" / "Punto 2: La oración"
//   punto      → "Punto 2" / "La oración"
function puntoActual() {
  const t = state.tema, i = t.punto ?? -1;
  return i >= 0 && i < t.puntos.length ? { n: i + 1, texto: t.puntos[i] } : null;
}
function textoSubtema(ver = state.tema.ver || 'sub') {
  const t = state.tema, p = puntoActual();
  if (ver === 'sub') return t.subtema ? ['Subtema', t.subtema] : null;
  // Con punto: [etiqueta, texto del punto, número]; el número sale en su bloque de "PUNTO" parado.
  if (ver === 'punto') return p ? ['', p.texto || `Punto ${p.n}`, p.n] : null;
  return t.subtema && p ? [t.subtema, p.texto || `Punto ${p.n}`, p.n] : null;
}
// Lo mismo, para leerlo en la cabina: "El hogar · Punto 2: La oración".
const leerSubtema = x => !x ? [] : (x[2] ? [x[0], `Punto ${x[2]}: ${x[1]}`] : x).filter(Boolean);
function showSubtema() {
  const x = textoSubtema();
  if (!x) { hideLetrero('subtema'); return false; }
  showLetrero('subtema', x[0], x[1], { punto: x[2] || 0 });
  return true;
}
function mostrarTema() {
  if (!state.theme) return;
  showLetrero('tema', 'Tema', state.theme);
}
// Cambió el tema, el subtema o el punto: se actualiza lo que YA está al aire.
// Marcar un punto nunca saca nada nuevo a la pantalla.
function refrescarLetreroTema() {
  if (ltOn('tema')) { if (state.theme) showLetrero('tema', 'Tema', state.theme); else hideLetrero('tema'); }
  if (ltOn('subtema')) showSubtema();
}
function setPunto(i, { label } = {}) {
  state.tema.punto = i;
  if (label) marcarPunto(label, i);
  refrescarLetreroTema();
  commit();
}
// Las opciones de la fila Tema (una a la vez): qué letreros prende y qué lleva el de abajo.
const MODOS_TEMA = {
  nada: { tema: false, ver: null, que: '' },
  tema: { tema: true, ver: null, que: 'el tema' },
  'tema-sub': { tema: true, ver: 'sub', que: 'el tema y el subtema' },
  sub: { tema: false, ver: 'sub', que: 'solo el subtema' },
  'sub-punto': { tema: false, ver: 'sub-punto', que: 'el subtema y el punto' },
  punto: { tema: false, ver: 'punto', que: 'solo el punto' }
};
// Qué del tema está al aire, según los letreros.
function modoTema() {
  if (!ltOn('subtema')) return ltOn('tema') ? 'tema' : 'nada';
  if (ltOn('tema')) return 'tema-sub';
  return MODOS_TEMA[state.tema.ver] ? state.tema.ver : 'sub';
}
// Qué falta para poder poner esa opción (texto del aviso), o '' si se puede.
function faltaParaModo(modo) {
  const m = MODOS_TEMA[modo], t = state.tema;
  if (m.tema && !state.theme) return 'Primero escribe el tema.';
  if ((m.ver === 'sub' || m.ver === 'sub-punto') && !t.subtema) return 'Primero escribe el subtema.';
  if ((m.ver === 'punto' || m.ver === 'sub-punto') && !t.puntos.length) return 'Primero escribe los puntos del tema.';
  return '';
}
// Pregunta antes de sacar el tema a la transmisión (se pica por accidente muy fácil).
function confirmarTema(texto, que = 'el tema') {
  return modal({ title: '¿Poner ' + que + ' en la transmisión?', text: texto ? '“' + texto + '”' : '', ok: 'Sí, ponerlo' });
}
// Si la opción lleva el punto y no hay ninguno marcado, se escoge ahí mismo.
function elegirPunto() {
  return new Promise(resolve => {
    const dlg = el('dialog'), caja = el('div', 'dialogo');
    caja.append(el('h2', 'titulo', '¿En qué punto van?'), el('p', 'ayuda', 'Escoge el punto que sale en la pantalla.'));
    const lista = el('div', 'elegir-punto');
    state.tema.puntos.forEach((txt, i) => {
      const b = el('button', 'btn btn-sec', `${i + 1}. ${txt || 'Punto ' + (i + 1)}`); b.type = 'button';
      b.onclick = () => { dlg.returnValue = String(i); dlg.close(); };
      lista.append(b);
    });
    const no = el('button', 'btn btn-mini', 'Cancelar'); no.type = 'button'; no.onclick = () => dlg.close();
    const pie = el('div', 'dialogo-pie'); pie.append(no);
    caja.append(lista, pie); dlg.append(caja); document.body.append(dlg);
    dlg.addEventListener('close', () => { const v = dlg.returnValue; dlg.remove(); resolve(v === '' ? -1 : Number(v)); });
    dlg.returnValue = ''; dlg.showModal();
  });
}
async function setModoTema(modo) {
  const m = MODOS_TEMA[modo];
  if (!m) return;
  if (modo === 'nada') { hideLetrero('tema'); hideLetrero('subtema'); return commit(); }
  if (modo === modoTema()) return;
  const falta = faltaParaModo(modo);
  if (falta) { toast(falta, 'info'); setTab('tema'); return; }
  const antes = modoTema();
  // Lleva el punto y no hay ninguno marcado: escoger cuál (eso ya cuenta como confirmar).
  let escogido = false;
  if ((m.ver === 'punto' || m.ver === 'sub-punto') && !puntoActual()) {
    const i = await elegirPunto();
    if (i < 0) return;
    state.tema.punto = i; escogido = true;
  }
  // Solo se pregunta al sacar el tema de la nada; si ya está al aire, cambiar de opción es directo.
  if (antes === 'nada' && !escogido) {
    const x = textoSubtema(m.ver || 'sub');
    const texto = [m.tema ? state.theme : '', ...(m.ver ? leerSubtema(x) : [])].filter(Boolean).join(' · ');
    if (!(await confirmarTema(texto, m.que))) return;
  }
  if (m.tema) showLetrero('tema', 'Tema', state.theme); else hideLetrero('tema');
  if (m.ver) { state.tema.ver = m.ver; showSubtema(); } else hideLetrero('subtema');
  commit();
}
for (const b of $('temaModo').children) b.onclick = () => setModoTema(b.dataset.modo);

function pintaTema(forzar = false) {
  const t = state.tema;
  if (forzar || document.activeElement !== $('theme')) $('theme').value = state.theme || '';
  if (forzar || document.activeElement !== $('subtema')) $('subtema').value = t.subtema || '';
  // La lista no se redibuja mientras escribes en un punto (no pierdes el cursor); solo se mueve la marca.
  const lista = $('puntosLista');
  if (forzar || !lista.contains(document.activeElement) || lista.children.length !== t.puntos.length) lista.replaceChildren(...t.puntos.map(filaPunto));
  [...lista.children].forEach((li, i) => { li.classList.toggle('actual', i === t.punto); li.querySelector('.punto-sel').setAttribute('aria-pressed', String(i === t.punto)); });
  // En pantalla
  const modo = modoTema(), x = textoSubtema();
  for (const b of $('temaModo').children) {
    const m = b.dataset.modo;
    b.classList.toggle('activo', m === modo); b.setAttribute('aria-checked', String(m === modo));
    // No se deshabilita: si falta algo, al picarle te dice qué (y en el punto te deja escogerlo).
    b.classList.toggle('falta', m !== 'nada' && m !== modo && !!faltaParaModo(m));
  }
  const tema = ltOn('tema'), sub = ltOn('subtema') ? leerSubtema(textoSubtema()) : null;
  const txt = { [modo]: modo === 'nada' ? 'Nada del tema está en la transmisión.'
    : 'Al aire: ' + [tema ? 'el tema' : '', sub?.length ? sub.join(' · ') : ''].filter(Boolean).join(' y, debajo, ') + '.' };
  $('temaAire').textContent = txt[modo];
  $('temaAire').classList.toggle('vivo', modo !== 'nada');
  $('tabTemaOn').hidden = modo === 'nada';
  // Abajo del video: en qué punto van (o un atajo para escribir el tema).
  $('temaCual').textContent = t.punto >= 0 && t.puntos.length ? `Punto ${t.punto + 1} de ${t.puntos.length}` : state.theme ? 'Editar tema' : 'Escribir tema';
}
function filaPunto(texto, i) {
  const li = el('li');
  const sel = el('button', 'punto-sel', String(i + 1)); sel.type = 'button';
  sel.title = 'Marcar como el punto en el que van (no saca nada a la pantalla)';
  sel.onclick = () => setPunto(state.tema.punto === i ? -1 : i);
  const inp = el('textarea', 'campo crece-solo'); inp.rows = 1; inp.value = texto; inp.maxLength = 120; inp.placeholder = 'Punto ' + (i + 1); inp.setAttribute('aria-label', 'Punto ' + (i + 1));
  inp.oninput = () => { state.tema.puntos[i] = inp.value.replace(/\s*\n\s*/g, ' ').trim(); pintaTema(); guardarTema(); };
  inp.onkeydown = e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const sig = $('puntosLista').children[i + 1]?.querySelector('.campo');
    if (sig) sig.focus(); else agregarPunto();
  };
  const va = el('span', 'punto-va', 'van aquí');
  const del = el('button', 'quitar'); del.type = 'button'; del.title = 'Borrar este punto'; del.append(icon('cerrar', { size: 14 }));
  del.onclick = () => {
    const t = state.tema;
    t.puntos.splice(i, 1);
    if (t.punto === i) t.punto = -1; else if (t.punto > i) t.punto--;
    guardarTema(true);
  };
  li.append(sel, inp, va, del);
  return li;
}
function agregarPunto() {
  if (state.tema.puntos.length >= 12) return toast('Caben hasta 12 puntos.', 'info');
  state.tema.puntos.push('');
  pintaTema(true);
  $('puntosLista').lastElementChild?.querySelector('.campo').focus();
  guardarTema();
}
// Guarda lo escrito (sin sacar nada nuevo: solo actualiza lo que ya esté al aire).
let temaTimer;
function guardarTema(redibujar = false) {
  if (redibujar) pintaTema(true);
  clearTimeout(temaTimer);
  temaTimer = setTimeout(() => { refrescarLetreroTema(); commit(); }, redibujar ? 0 : 450);
}
// Tema y subtema se ven completos (crecen a varios renglones), pero son de un solo renglón: Enter no hace salto.
for (const id of ['theme', 'subtema']) $(id).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
$('theme').addEventListener('input', () => { state.theme = $('theme').value.replace(/\s*\n\s*/g, ' ').trim().slice(0, 200); pintaTema(); guardarTema(); });
$('theme').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); $('theme').blur(); } });
$('subtema').addEventListener('input', () => { state.tema.subtema = $('subtema').value.replace(/\s*\n\s*/g, ' ').trim().slice(0, 160); pintaTema(); guardarTema(); });
$('subtema').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); $('subtema').blur(); } });
$('puntoAgregar').onclick = agregarPunto;
// Corregir el tema ya no borra los puntos: para empezar otro tema está este botón.
$('temaLimpiar').onclick = async () => {
  if ((state.theme || state.tema.subtema || state.tema.puntos.length) &&
    !(await modal({ title: 'Tema nuevo', text: 'Se borran el tema, el subtema y los puntos, y se quitan sus letreros de la transmisión.', ok: 'Borrar y empezar', danger: true }))) return;
  state.theme = ''; state.tema = { subtema: '', puntos: [], punto: -1 };
  hideLetrero('tema'); hideLetrero('subtema');
  pintaTema(true); commit();
  $('theme').focus();
};

// Pregunta discreta: no tapa nada, se va sola y propone el punto en el que iban.
let preguntaTimer;
function preguntarPunto({ label = '', cambio = null } = {}) {
  const t = state.tema; if (!t.puntos.length) return;
  clearTimeout(preguntaTimer);
  $('preguntaTxt').textContent = cambio != null ? `¿Pasaron al punto ${cambio + 1}?` : `¿${label} es de algún punto?`;
  const ops = $('preguntaOps'); ops.replaceChildren();
  const opciones = cambio != null ? [cambio] : t.puntos.map((_, i) => i);
  for (const i of opciones) {
    const b = el('button', 'chip' + (i === (cambio ?? t.punto) ? ' activo' : ''), cambio != null ? `Sí, punto ${i + 1}` : String(i + 1));
    b.type = 'button'; b.title = t.puntos[i] ? `Punto ${i + 1}: ${t.puntos[i]}` : `Punto ${i + 1}`;
    b.onclick = () => { $('preguntaPunto').hidden = true; setPunto(i, { label }); };
    ops.append(b);
  }
  const no = el('button', 'btn btn-mini', cambio != null ? 'No' : 'Ninguno'); no.type = 'button';
  no.onclick = () => { $('preguntaPunto').hidden = true; };
  ops.append(no);
  $('preguntaPunto').hidden = false;
  preguntaTimer = setTimeout(() => { $('preguntaPunto').hidden = true; }, 30000);
}

// Lo que propone la voz ("hablaremos de cinco puntos…"): se junta frase por frase y tú decides.
let propuesta = null, fraseAnterior = '';
function oirPuntos(text) {
  const t = state.tema;
  const huecos = t.puntos.some(p => !p);
  // ¿Ya anunció cuántos puntos son y faltan algunos? Entonces "primero…", "en segundo lugar…" también cuentan.
  const esperando = huecos || (!!propuesta?.total && puntosDePropuesta(propuesta).some(p => !p));
  // El micrófono entrega el texto por pedazos: se lee junto con el anterior ("el primer punto" | "la fe").
  const d = detectarPuntos(fraseAnterior + ' ' + text, { esperando });
  const solo = detectarPuntos(text, { esperando }); // lo nuevo de este pedazo
  fraseAnterior = text;
  if (propuestaVacia(d) && !solo.menciones.length) return;
  if (t.puntos.length) {
    // Los puntos ya están en la cabina: los que faltan se escriben solos (los que ya tienen texto no se tocan).
    const nuevos = d.puntos.filter(p => p.n - 1 < t.puntos.length && !t.puntos[p.n - 1]);
    if (nuevos.length) {
      for (const p of nuevos) t.puntos[p.n - 1] = p.texto;
      if (ltOn('tema') || ltOn('subtema')) refrescarLetreroTema();
      commit();
      toast(nuevos.map(p => `Punto ${p.n}: ${p.texto}`).join(' · '), 'ok');
      return;
    }
    // Solo mencionó un punto que ya está escrito: ¿pasaron a ese punto?
    if (!solo.total && !solo.subtema && solo.menciones.length === 1) {
      const i = solo.menciones[0] - 1;
      if (i < t.puntos.length && i !== t.punto) preguntarPunto({ cambio: i });
      return;
    }
    // Anunció otra cantidad o un subtema: va a la propuesta, como al principio.
    if (!solo.total && !solo.subtema) return;
  }
  propuesta = juntarPropuesta(propuesta, d);
  pintaPropuesta();
}
function pintaPropuesta() {
  const box = $('propPuntos');
  box.hidden = propuestaVacia(propuesta);
  pintaPlegar();
  if (box.hidden) return;
  const lista = puntosDePropuesta(propuesta);
  $('propTit').textContent = lista.length ? `Escuché ${lista.length} puntos del tema` : 'Escuché el subtema';
  $('propSub').textContent = propuesta.subtema ? 'Subtema: ' + propuesta.subtema : '';
  $('propLista').replaceChildren(...lista.map(p => el('li', p ? '' : 'falta', p || '(todavía no lo dice)')));
}
$('propUsar').onclick = () => {
  const lista = puntosDePropuesta(propuesta);
  const antes = state.tema.puntos;
  state.tema = { ...state.tema,
    subtema: propuesta.subtema || state.tema.subtema,
    puntos: lista.length ? lista.map((p, i) => p || antes[i] || '') : antes };
  if (state.tema.punto >= state.tema.puntos.length) state.tema.punto = -1;
  propuesta = null; pintaPropuesta(); pintaTema(true);
  if (ltOn('tema') || ltOn('subtema')) refrescarLetreroTema();
  commit(); toast('Listo: subtema y puntos del tema actualizados.', 'ok');
};
$('propDescartar').onclick = () => { propuesta = null; pintaPropuesta(); };

// ---------- botones y teclado ----------
$('btnPrev').onclick = actions.prev;
$('mPrev').onclick = actions.prev;
$('mNext').onclick = actions.next;
$('mClear').onclick = actions.clear;
$('btnNext').onclick = actions.next;
$('btnClear').onclick = actions.clear;
$('btnBlank').onclick = actions.blank;
$('btnBanner').onclick = () => actions.banner();
$('btnLocation').onclick = actions.location;
// Evita que Enter o Espacio repitan el último botón presionado.
document.addEventListener('click', e => { const b = e.target.closest('button'); if (b && e.detail > 0) b.blur(); });

// Teclado: ya no hay atajos de letras (escribir fuera de un campo ponía cosas al aire).
// Si escribes fuera de un campo, lo que teclees va al buscador. Solo quedan las flechas y AvPág/RePág
// (control de presentaciones) y F13–F16 (Stream Deck), que no se presionan por accidente.
document.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]') || e.target.closest('input, select, textarea, [contenteditable]')) return;
  if (!vg.hidden && e.key === 'Escape') { e.preventDefault(); return cerrarGrande(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); return ponerLoQueSigue(); }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const map = {
    ArrowRight: actions.next, PageDown: actions.next, ArrowDown: actions.next,
    ArrowLeft: actions.prev, PageUp: actions.prev, ArrowUp: actions.prev,
    F13: actions.next, F14: actions.prev, F15: actions.clear, F16: actions.blank
  };
  const fn = map[e.key];
  if (fn) { e.preventDefault(); return fn(); }
  // Una letra o número suelto: se manda al buscador en lugar de hacer algo en pantalla.
  if (e.key.length === 1 && e.key !== ' ') {
    if (!vg.hidden) cerrarGrande();
    setTab('buscar'); search.focus();
  }
});

$('clearHistory').onclick = async () => {
  if (await modal({ title: 'Borrar lo último que pusiste', text: 'Se borra la lista. Lo que está en pantalla no cambia.', ok: 'Sí, borrar', danger: true })) { state.history = []; commit(); }
};

// ---------- letrero libre ----------
// Para avisos o cualquier texto que no sea cita ni canto. Se queda hasta que lo ocultes.
// Puede llevar fecha, hora y lugar en un renglón abajo.
const avisoVisible = () => ltOn('aviso');
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
function fechaTexto(fecha, hora) {
  let out = '';
  if (fecha) {
    const [y, m, d] = fecha.split('-').map(Number);
    out = cap(new Date(y, m - 1, d).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', ''));
  }
  if (hora) {
    const [h, mi] = hora.split(':').map(Number);
    const t = new Date(2000, 0, 1, h, mi).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', hour12: true });
    out = out ? out + ' · ' + t : t;
  }
  return out;
}
const avForm = () => ({ text: $('avText').value.trim(), tag: $('avTag').value.trim(), fecha: $('avFecha').value, hora: $('avHora').value, lugar: $('avLugar').value.trim() });
const avKey = a => [a.text, a.tag || '', a.fecha || '', a.hora || '', a.lugar || ''].join('|');
const avShown = a => { const o = state.letreros.aviso; return avisoVisible() && a.text === o.title && (a.tag || 'Aviso') === o.tag
  && fechaTexto(a.fecha, a.hora) === (o.fecha || '') && (a.lugar || '') === (o.lugar || ''); };
function fillAviso(a) { $('avText').value = a.text; $('avTag').value = a.tag || ''; $('avFecha').value = a.fecha || ''; $('avHora').value = a.hora || ''; $('avLugar').value = a.lugar || ''; }
function showAviso(a) {
  if (!state.settings.showBanner) return toast('El letrero de la transmisión está apagado en Ajustes.', 'info');
  showLetrero('aviso', a.tag || 'Aviso', a.text, { secs: 0, fecha: fechaTexto(a.fecha, a.hora), lugar: a.lugar });
  registrar('puestos', { kind: 'aviso', label: [a.tag || 'Aviso', a.text, fechaTexto(a.fecha, a.hora), a.lugar].filter(Boolean).join(' · ') });
  state.avisos = [a, ...(state.avisos || []).filter(x => avKey(x) !== avKey(a))].slice(0, 8);
  commit();
}
$('avForm').addEventListener('submit', e => {
  e.preventDefault();
  const a = avForm();
  if (avisoVisible() && (!a.text || avShown(a))) { hideLetrero('aviso'); commit(); return; }
  if (!a.text) { $('avText').focus(); return toast('Escribe lo que quieres mostrar.', 'info'); }
  showAviso(a);
  document.activeElement?.blur();
});
for (const id of ['avText', 'avTag', 'avFecha', 'avHora', 'avLugar']) $(id).addEventListener('input', () => {
  $('btnAviso').textContent = !avisoVisible() ? 'Mostrar' : avShown(avForm()) ? 'Ocultar' : 'Cambiar';
});

// ---------- expositor ----------
$('spForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('spName').value.trim(), role = $('spRole').value.trim();
  if (state.speaker.visible && (!name || (name === state.speaker.title && role === (state.speaker.tag || '')))) return hideSpeaker();
  if (!name) { $('spName').focus(); return toast('Escribe el nombre.', 'info'); }
  showSpeaker(name, role);
  document.activeElement?.blur();
});
for (const id of ['spName', 'spRole']) $(id).addEventListener('input', () => {
  const changedName = state.speaker.visible && ($('spName').value.trim() !== state.speaker.title || $('spRole').value.trim() !== (state.speaker.tag || ''));
  $('btnSpeaker').textContent = changedName ? 'Cambiar nombre' : state.speaker.visible ? 'Ocultar nombre' : 'Mostrar nombre';
});

// ---------- ajustes ----------
const dlg = $('settings'), form = $('settingsForm');
$('btnSettings').onclick = () => {
  const s = state.settings;
  form.location.value = s.location || '';
  form.bannerSeconds.value = s.bannerSeconds ?? 25;
  form.showBanner.checked = s.showBanner !== false;
  form.voiceLang.value = s.voiceLang || 'es-MX';
  form.speakerSeconds.value = s.speakerSeconds ?? 0;
  const d = leerDirecto(room);
  form.directoOn.checked = d.on;
  form.directoDonde.value = d.donde;
  form.directoHost.value = d.host || '';
  form.directoPuerto.value = d.puerto || 4455;
  form.directoClave.value = d.clave || '';
  pintaDirecto();
  $('directoEstado').textContent = d.on ? TEXTO_ESTADO[envioDirecto?.estado] || '' : '';
  $('urlObs').textContent = absolute('/overlay', { sala: room });
  $('urlTv').textContent = absolute('/pantalla', { sala: room });
  $('urlPiezas').replaceChildren(...PIEZAS_OBS.flatMap(p => [el('span', 'chico', p.name), el('code', '', absolute('/overlay', { sala: room, solo: p.id }))]));
  dlg.showModal();
};
dlg.addEventListener('close', () => {
  if (dlg.returnValue !== 'save') return;
  const secs = Math.max(0, Math.min(3600, parseInt(form.bannerSeconds.value, 10) || 0));
  const spSecs = Math.max(0, Math.min(3600, parseInt(form.speakerSeconds.value, 10) || 0));
  state.settings = { ...state.settings, location: form.location.value.trim().slice(0, 120), bannerSeconds: secs, speakerSeconds: spSecs,
    showBanner: form.showBanner.checked, voiceLang: form.voiceLang.value };
  const d = directoForm();
  guardarDirecto(room, d);
  envioDirecto?.configurar(d);
  if (!state.settings.showBanner) hideLetreros();
  commit();
  if (listening) { stopListening(); setTimeout(startListening, 400); }
});

// Conexión directa con OBS (sin internet): se guarda solo en esta computadora.
function directoForm() {
  return { on: form.directoOn.checked, donde: form.directoDonde.value === 'otra' ? 'otra' : 'aqui', host: form.directoHost.value.trim().slice(0, 120),
    puerto: Math.max(1, Math.min(65535, parseInt(form.directoPuerto.value, 10) || 4455)), clave: form.directoClave.value };
}
function pintaDirecto() {
  const d = directoForm();
  $('directoOpcion').classList.toggle('apagado', !d.on);
  for (const n of $('directoOpcion').querySelectorAll('.directo-red, .directo-ip-ayuda')) n.hidden = d.donde !== 'otra';
  const q = { sala: room };
  if (d.clave) q.clave = d.clave;
  if (d.puerto !== 4455) q.puerto = d.puerto;
  $('directoEnlace').textContent = absolute('/overlay', q);
}
form.addEventListener('input', e => { if (e.target.name?.startsWith('directo')) pintaDirecto(); });
form.addEventListener('change', e => { if (e.target.name?.startsWith('directo')) pintaDirecto(); });
$('directoProbar').onclick = async () => {
  const d = directoForm();
  if (d.donde === 'otra' && !hostDe(d)) { $('directoEstado').textContent = 'Escribe la dirección IP de la computadora de OBS (abajo dice cómo saberla).'; return; }
  if (d.donde === 'otra' && !/^\d{1,3}(\.\d{1,3}){3}$/.test(hostDe(d)) && !/^[a-z0-9.-]+$/i.test(hostDe(d))) { $('directoEstado').textContent = 'Esa dirección no parece una IP: debe ser como 192.168.1.20.'; return; }
  $('directoProbar').disabled = true;
  $('directoEstado').textContent = 'Probando…';
  const r = await probarDirecto(d);
  $('directoProbar').disabled = false;
  $('directoEstado').textContent = r === 'conectado' ? 'Listo: OBS contesta. Guarda los ajustes para dejarlo prendido.'
    : (TEXTO_ESTADO[r] || '') + (r === 'desconectado' && d.donde === 'otra' ? ' Si OBS está bien, puede ser el permiso de Chrome: abre la ayuda de abajo.' : '');
};

// ---------- ayuda ----------
function setupGuide() {
  const guia = $('guia');
  const open = () => { guia.showModal(); try { localStorage.setItem('cabina-guia-vista', '1'); } catch {} $('primeraVez').hidden = true; };
  $('cerrarGuia').onclick = () => guia.close();
  $('verGuia').onclick = open;
  $('cerrarPrimera').onclick = () => { $('primeraVez').hidden = true; try { localStorage.setItem('cabina-guia-vista', '1'); } catch {} };
  const help = $('navAyuda'); if (help) { help.hidden = false; help.onclick = open; }
  let seen = false; try { seen = !!localStorage.getItem('cabina-guia-vista'); } catch {}
  $('primeraVez').hidden = seen;
}
for (const chip of document.querySelectorAll('#ejemplos .chip')) {
  chip.onclick = () => { search.value = chip.dataset.q; search.dispatchEvent(new Event('input')); search.focus(); };
}

// ---------- Vista previa: simulada u OBS en vivo ----------
// "OBS en vivo" recibe la cámara virtual de OBS por VDO.Ninja (de la laptop de OBS a esta, sin pasar por Supabase).
const VISTA_KEY = 'cabina-vista:' + room;
function vistaGuardada() { try { return localStorage.getItem(VISTA_KEY) === 'obs' ? 'obs' : 'sim'; } catch { return 'sim'; } }
function setVista(v) {
  try { localStorage.setItem(VISTA_KEY, v); } catch {}
  for (const b of document.querySelectorAll('[data-vista]')) b.classList.toggle('activo', b.dataset.vista === v);
  document.querySelector('.monitor').dataset.vista = v;
  const src = v === 'obs' && !practica ? obsViewUrl(room) : withDemo('/overlay', { sala: room, preview: 'cam', practica: practica ? '1' : '' });
  if ($('monitor').src !== new URL(src, location.href).href) $('monitor').src = src;
  $('monitorTag').textContent = v === 'obs' ? 'OBS en vivo' : 'Simulación de la transmisión';
  $('monitorTag').classList.toggle('vivo', v === 'obs');
}
for (const b of document.querySelectorAll('[data-vista]')) b.onclick = () => setVista(b.dataset.vista);
$('obsPush').value = obsPushUrl(room);
$('obsConfig').onclick = () => $('obsDlg').showModal();
$('obsPushCopiar').onclick = async () => {
  try { await navigator.clipboard.writeText($('obsPush').value); toast('Enlace copiado.', 'ok'); }
  catch { $('obsPush').select(); toast('Selecciónalo y cópialo con Ctrl + C.', 'info'); }
};

// ---------- Vista grande del monitor ----------
// Se ve la misma imagen en grande; las teclas de la cabina siguen funcionando (Esc la cierra).
const vg = $('vistaGrande');
function abrirGrande() {
  $('monitorGrande').src = $('monitor').src;
  vg.hidden = false; document.body.classList.add('con-vista-grande'); pintaGrande();
}
function cerrarGrande() { vg.hidden = true; $('monitorGrande').src = 'about:blank'; document.body.classList.remove('con-vista-grande'); }
function pintaGrande() { if (!vg.hidden) $('vgTitulo').textContent = $('onairLabel').textContent + (state.item ? ' · ' + $('onairSub').textContent : ''); }
$('btnAmpliar').onclick = abrirGrande;
document.querySelector('.monitor').addEventListener('dblclick', abrirGrande);
$('vgCerrar').onclick = cerrarGrande;
$('vgPrev').onclick = actions.prev; $('vgNext').onclick = actions.next;
vg.addEventListener('click', e => { if (e.target === vg) cerrarGrande(); });

// ---------- Modo experto ----------
// Esconde explicaciones y ejemplos. Después de unos cultos se ofrece una vez; si dicen que no,
// queda la opción en Ajustes. Se guarda en esta computadora.
const EXP_KEY = 'cabina-experto', USO_KEY = 'cabina-uso';
const leer = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
function setExperto(on) { ponerModo(on); }
$('modoExperto').onchange = e => setExperto(e.target.checked);
$('modoExperto').checked = esCompleto();
// Al cambiar de modo (aquí, en el menú ⋯ o en otra computadora): lo que solo es del modo Completo se va o regresa.
addEventListener('modo', e => {
  $('modoExperto').checked = e.detail.completo;
  if (!e.detail.completo && ['aviso', 'mensaje'].includes(document.querySelector('.tab.activo')?.dataset.tab)) setTab('buscar');
  pintaPrevio(); render();
});
// Preferencias que llegan del perfil (las eligió en otra computadora): se aplican sin recargar.
addEventListener('preferencias', e => {
  const c = e.detail.cambiadas;
  if (c.includes(PLEGAR_KEY)) setVozPlegada(localStorage.getItem(PLEGAR_KEY) === '1', false);
  if (c.includes(HIST_KEY)) setHist(localStorage.getItem(HIST_KEY) !== '0');
  if (c.includes(COLA_KEY)) setCola(localStorage.getItem(COLA_KEY) === '1');
  if (c.includes(VISTA_KEY)) setVista(vistaGuardada());
});
// Cuenta los días en que se usó la cabina de verdad (al menos 5 cosas puestas en pantalla).
function contarUso() {
  if (practica || demo) return;
  const u = leer(USO_KEY, { dias: {} }); const d = new Date().toLocaleDateString('sv');
  u.dias[d] = (u.dias[d] || 0) + 1; guardar(USO_KEY, u);
  const diasDeUso = Object.values(u.dias).filter(n => n >= 5).length;
  const e = leer(EXP_KEY, {});
  if (diasDeUso >= 3 && !e.on && !e.preguntado && !document.querySelector('dialog[open]')) {
    guardar(EXP_KEY, { ...e, preguntado: true });
    setTimeout(async () => {
      const si = await modal({ title: '¿Pasarte al modo Completo?',
        text: 'Ya llevas varios cultos con la cabina. En el modo Completo tienes todas las herramientas (orden del culto, Previo, mensajes de WhatsApp, letrero libre, para después) y menos explicaciones. Lo puedes cambiar cuando quieras en el menú ⋯.',
        ok: 'Sí, modo Completo', cancel: 'No, gracias' });
      if (si) { setExperto(true); toast('Listo. Si lo quieres quitar, está en el menú ⋯.', 'ok'); }
      else toast('Va. Si después lo quieres, está en el menú ⋯ → Cambiar a modo Completo.', 'info');
    }, 1500);
  }
}

// ---------- Modo práctica ----------
$('irPractica').href = withDemo('/control', { sala: room, practica: '1' });
$('salirPractica').href = withDemo('/control', { sala: room });
if (practica) { $('practicaBar').hidden = false; document.body.classList.add('practica'); $('irPractica').closest('.practica-opcion').hidden = true; }

// ---------- arranque ----------
(async () => {
  const session = await requireSession();
  const nav = mountNav('cabina');
  // Barra de arriba de la cabina: el semáforo y un menú ⋯ con lo que se usa poco.
  const der = nav.querySelector('.nav-der'), extra = $('navExtra');
  // Lo de la cabina va arriba en el menú ⋯ de la barra (debajo quedan manual, guía, tema y salir).
  const sep = document.createElement('div'); sep.className = 'menu-sep';
  nav.querySelector('.nav-menu .menu-pop')?.prepend($('btnSettings'), $('obsConfig'), $('previoToggle'), $('abrirRevision'), $('abrirNota'), $('irArranque'), $('irTransmision'), sep);
  der.prepend($('reloj'), $('semaforo'), $('ytChip'));
  extra.remove();
  document.body.classList.add('con-barra-cabina');
  pintaSemaforo();
  // Aviso si alguien más tiene abierta la cabina de esta sala (no bloquea: solo avisa).
  const meta = session.user.user_metadata || {};
  yoNombre = demo ? '' : (meta.name || session.user.email || '');
  miPerfil().then(p => { if (p?.nombre) yoNombre = p.nombre; }).catch(() => {});
  createTurno((practica ? 'cabina-practica-' : 'cabina-') + room, { id: session.user.id, name: demo ? 'Otra pestaña' : (meta.name || session.user.email || 'Alguien') }, st => {
    const names = [...new Set(st.others.map(o => o.name))];
    $('otrosBar').hidden = !names.length;
    $('otrosTxt').textContent = names.length ? `${names.join(', ')} también ${names.length > 1 ? 'tienen' : 'tiene'} abierta esta cabina. Pónganse de acuerdo: lo que uno ponga reemplaza lo del otro.` : '';
  });
  setupGuide();
  setVista(vistaGuardada());
  if (demo) toast('Modo de prueba: no se guarda nada y solo funciona en esta computadora.', 'info');
  try {
    const saved = demo ? { team_id: 'demo' } : await loadRoom(room);
    if (!demo && !saved) { toast('Esa sala no existe. Elige una desde el inicio.'); setTimeout(() => location.href = '/', 2500); return; }
    if (saved?.state?.rev && !practica) {
      state = { ...state, ...saved.state, settings: { ...DEFAULT_SETTINGS, ...saved.state.settings } };
      state.tema = { subtema: '', puntos: [], punto: -1, ...(saved.state.tema || {}) };
      // Salas guardadas antes de separar los letreros: el único que había pasa a su tipo.
      if (!state.letreros || typeof state.letreros !== 'object') {
        const o = saved.state.overlay || {}, t = LT_TIPOS.includes(o.type) ? o.type : 'lectura';
        state.letreros = o.visible ? { [t]: { ...vacio(), ...o } } : {};
      }
      delete state.overlay;
      reprogramar();
      state.speaker = { visible: false, tag: '', title: '', seq: 0, until: 0, ...state.speaker };
      state.speaker.visible = state.speaker.visible && (!state.speaker.until || state.speaker.until > Date.now());
      state.speakers ??= [];
      state.cargos ??= [];
      state.avisos ??= [];
      if (!Array.isArray(state.orden?.pasos)) state.orden = { pasos: [] };
      state.subtitulos = { on: !!state.subtitulos?.on, texto: '' };
    }
    if (!practica && (saved?.team_id || demo)) {
      const eq = await miEquipo(saved.team_id).catch(() => null);
      // Transmisión de YouTube: solo administradores y quien tenga el papel Transmitir.
      $('irTransmision').hidden = !(demo || eq && puede(eq, 'transmision'));
      if (eq && !puede(eq, 'cabina')) activarSoloVer(saved.state);
    }
    document.title = (saved?.name ? saved.name + ' · ' : '') + 'Cabina en Vivo';
    if ($('navSala')) $('navSala').textContent = saved?.name || 'Sala de prueba';
    conectarRegistroNube(saved?.team_id).catch(() => {});
    saladeEquipo = saved?.team_id && saved.team_id !== 'demo' ? saved.team_id : null;
    setTimeout(mostrarTurno, 1200); // nota del turno anterior y lo que ya está listo
    cargarCamaras();
    const [songs, bible] = await Promise.all([loadSongs(saved?.team_id), loadBible()]);
    catalog = createCatalog({ songs, bible });
    setTimeout(() => catalog.warmUp(), 300); // arma el índice de versículos antes de que se necesite
    if (!catalog.counts.songs) toast('Aún no hay cantos. Agrégalos en la pestaña Cantos (arriba).', 'info');
    commit();
  } catch (err) { toast(err.message); }
})();
// ---------- Orden del culto, lo que sigue y la vista previa ----------
// El orden vive en el estado de la sala (lo ven todas las cabinas); se va palomeando solo al poner cada cosa.
const ORDEN_KEY = 'cabina-orden:' + room;
const pasos = () => state.orden?.pasos || [];
const siguePaso = () => pasos().find(p => !p.hecho) || null;
function palomear(key) { const p = pasos().find(x => !x.hecho && x.key && x.key === key); if (p) p.hecho = true; }
// Un renglón del orden: con número (Himno 25, Coro 7, Juan 3:16) se busca para poderlo poner; sin número solo marca el paso.
function interpretar(linea) {
  const texto = linea.trim().slice(0, 120);
  if (!texto) return null;
  let ref = null;
  if (/\d/.test(texto) && catalog) {
    const r = catalog.search(texto)[0];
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
function ponerLoQueSigue() {
  const s = loQueSigue(); if (!s) return;
  if (soloVer) return commit();
  if (s.tipo === 'cola') { state.cola = state.cola.filter(x => x !== s.c); return actions.air(s.c.ref); }
  if (s.ref) { actions.air(s.ref); if (s.ref.kind !== 'theme' && !s.paso.hecho) { s.paso.hecho = true; commit(); } }
  else { s.paso.hecho = true; commit(); }
}
function pintaOrden() {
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
  if (soloVer) return commit();
  if (p.ref) {
    if (previoOn()) { previoFijo = p.ref; pintaPrevio(); }
    else actions.air(p.ref);
  } else { p.hecho = !p.hecho; p.saltado = false; commit(); }
}
$('siguePoner').onclick = ponerLoQueSigue;
$('sigueSaltar').onclick = () => {
  const s = loQueSigue(); if (!s) return;
  if (s.tipo === 'cola') state.cola = state.cola.filter(x => x !== s.c);
  else { s.paso.hecho = true; s.paso.saltado = true; }
  commit();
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
  if (soloVer) return commit();
  $('ordenTexto').value = pasos().map(p => p.texto || p.label).join('\n');
  vistaOrden(); ordenDlg.showModal(); $('ordenTexto').focus();
};
$('ordenAnterior').onclick = () => { try { $('ordenTexto').value = JSON.parse(localStorage.getItem(ORDEN_KEY)).texto; } catch {} vistaOrden(); };
$('ordenReiniciar').onclick = () => { for (const p of pasos()) { p.hecho = false; p.saltado = false; } commit(); toast('Listo: el orden empieza de nuevo.', 'ok'); };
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
  commit();
});

// Previo (como el modo estudio de OBS): así saldría lo que escogiste en el buscador, en el orden
// o lo que sigue, antes de ponerlo. Viaja solo a esta computadora; nunca sale a OBS ni a las TVs.
const PREVIO_KEY = 'cabina-previo';
function previoOn() { if (!esCompleto()) return false; try { return localStorage.getItem(PREVIO_KEY) !== '0'; } catch { return true; } }
let previoFijo = null, previoRef = null, previoEstado = null, previoFirma = '', previoTimer;
// ---------- Cámaras: acomodos (se diseñan en la página Cámaras) ----------
// Elegir uno lo pone en state.camaras; la fuente "Cámaras" de OBS mueve las cámaras y el overlay cambia marco y fondo.
async function cargarCamaras() {
  try { const r = await loadRoom(room); camCfg = normalizarCamaras(r?.design?.camaras); pintaCamaras(); } catch {}
}
function pintaCamaras() {
  const fila = $('camFila'); if (!fila) return;
  fila.hidden = !camCfg.acomodos.length;
  $('camAjustar').href = withDemo('/camaras', { sala: room });
  const act = state.camaras?.acomodo;
  // La prueba de Diseño → Cámaras manda mientras nadie elija un acomodo aquí después de ella.
  const p = camCfg.prueba, enPrueba = !!(p?.acomodo && (!state.camaras?.at || (p.at || 0) > state.camaras.at));
  fila.hidden = !camCfg.acomodos.length && !enPrueba;
  const firma = JSON.stringify([camCfg.acomodos.map(a => [a.id, a.nombre]), act, fuentesCam, enPrueba]);
  if (fila.dataset.firma === firma) return;
  fila.dataset.firma = firma;
  fila.classList.toggle('sin-obs', !fuentesCam && !practica && !demo);
  fila.title = !fuentesCam && !practica && !demo ? 'La fuente “Cámaras” no está abierta en OBS: el marco y el fondo cambian, pero las cámaras no se mueven solas.' : '';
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
    ...camCfg.acomodos.map(a => { const b = boton(a.nombre, !enPrueba && a.id === act, () => ponerAcomodo(a)); b.dataset.acomodo = a.id; return b; }));
}
function ponerAcomodo(a) {
  state.camaras = { acomodo: a ? a.id : null, at: Date.now() };
  commit();
  if (!a) toast('Sin marco: se quitó el marco y el fondo de la transmisión. Las cámaras se quedan como están.', 'ok');
}
addEventListener('focus', cargarCamaras);
setInterval(cargarCamaras, 30000);
if ('BroadcastChannel' in window) new BroadcastChannel('cabina-en-vivo:' + room).addEventListener('message', e => {
  if (e.data?.type === 'design') { camCfg = normalizarCamaras(e.data.design?.camaras); pintaCamaras(); }
});

const bcPrevio = 'BroadcastChannel' in window ? new BroadcastChannel('cabina-en-vivo:previo:' + room) : null;
bcPrevio?.addEventListener('message', e => { if (e.data?.type === 'hello' && previoEstado) bcPrevio.postMessage({ type: 'state', state: previoEstado }); });
function refPrevio() {
  const ahora = state.item?.key, nuevo = r => r && r.key !== ahora;
  if (search.value.trim() && nuevo(results[sel])) return { ref: results[sel], de: 'busqueda' };
  if (nuevo(previoFijo)) return { ref: previoFijo, de: 'orden' };
  const s = loQueSigue();
  return nuevo(s?.ref) ? { ref: s.ref, de: 'sigue' } : null;
}
function pintaPrevio() { clearTimeout(previoTimer); previoTimer = setTimeout(pintaPrevioYa, 80); }
function pintaPrevioYa() {
  // Como las demás opciones del menú: ícono a la izquierda, el texto y, a la derecha, si está prendida.
  const on = previoOn(), pt = $('previoToggle');
  pt.setAttribute('role', 'menuitemcheckbox'); pt.setAttribute('aria-checked', String(on));
  pt.replaceChildren(icon('ojo', { size: 16 }), el('span', '', 'Vista previa antes del aire'), el('span', 'menu-estado' + (on ? ' on' : ''), on ? 'Sí' : 'No'));
  const r = previoOn() && catalog && !soloVer ? refPrevio() : null;
  const item = r ? catalog.resolve(r.ref) : null;
  const box = $('previo');
  box.hidden = !item; document.body.classList.toggle('con-previo', !!item);
  previoRef = item ? r.ref : null;
  if (!item) return;
  if (!box.querySelector('iframe')) {
    const f = document.createElement('iframe'); f.title = 'Previo: así saldría'; f.tabIndex = -1;
    f.src = withDemo('/overlay', { sala: room, preview: 'cam', previo: '1' }); box.prepend(f);
  }
  $('previoQue').textContent = (r.de === 'sigue' ? 'Sigue: ' : '') + item.label;
  const firma = item.key + '|' + (state.item?.key || '') + '|' + LT_TIPOS.filter(ltOn).join(',') + '|' + state.blank;
  if (firma === previoFirma) return;
  previoFirma = firma;
  // Así quedaría la transmisión si lo pones (sin tocar lo que está al aire de verdad).
  const s = structuredClone(state);
  if (!(item.kind === 'theme' && s.item && s.item.kind !== 'theme')) { s.item = item; s.index = 0; s.blank = false; }
  const t = TYPE_OF[item.kind];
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
  actions.air(ref);
};
$('previoToggle').onclick = () => {
  try { localStorage.setItem(PREVIO_KEY, previoOn() ? '0' : '1'); } catch {}
  previoFirma = ''; pintaPrevio();
  toast(previoOn() ? 'Vista previa prendida: verás lo que sigue antes de ponerlo.' : 'Vista previa apagada.', 'info');
};
search.addEventListener('input', () => { previoFijo = null; });
addEventListener('preferencias', e => { if (e.detail.cambiadas.includes(PREVIO_KEY)) { previoFirma = ''; pintaPrevio(); } });

// Reloj y tiempo del culto (desde lo primero que se puso hoy)
function pintaReloj() {
  $('relojHora').textContent = new Date().toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
  const t0 = registro?.fecha === hoy() ? registro.puestos?.[0]?.at : null, e = $('enCulto');
  e.hidden = !t0;
  if (!t0) return;
  const s = Math.max(0, Math.floor((Date.now() - t0) / 1000));
  e.textContent = `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  e.title = 'Tiempo del culto: desde lo primero que se puso hoy (' + hora(t0) + ')';
}
setInterval(pintaReloj, 1000); pintaReloj();

render();
renderSuggestions();
