// Página Cámaras: acomodos de cámara con su marco y su fondo, los nombres de las cámaras en OBS,
// la guía de encuadre y la conexión con OBS. Se guarda en design.camaras (papel Diseño).
import { demo, supa, requireSession, roomId, qs, miEquipo, puede } from './db.js';
import { obsViewUrl } from './obs-vista.js';
import { loadRoom, saveDesign, subscribe } from './live.js';
import { createTurno } from './turno.js';
import { $, el, toast, mountNav, modal, absolute, withDemo } from './ui.js';
import { esCompleto, ponerModo as ponerModoGlobal } from './modo.js';
import { createBanner, fitStage, LETREROS, mergeDesign } from './render.js';
import { PLANTILLAS, W, H, normalizar, desdePlantilla, acomodoLimpio, ranuraLimpia, nuevoId, crearCapa, pruebaVigente } from './camaras.js';
import { preguntar, FaltaClave } from './obs-puente.js';
import { VERSION_CAMARAS } from './camaras-obs.js';
const VIEJA = 'La fuente “Cámaras” de OBS tiene una versión anterior de la página. En OBS: clic derecho en la fuente “Cámaras” → Propiedades → Actualizar caché de la página actual.';

const room = roomId();
let cam = normalizar(null);
let savedJson = JSON.stringify(cam);
let disenoGuardado = {};     // el diseño completo, para dibujar los letreros y no pisar lo demás al guardar
let sb = null, userId = 'demo', readOnly = false;
let vista = 'acomodo', actual = 0, sel = 0;   // qué panel, qué acomodo y qué cámara de ese acomodo
const clone = v => JSON.parse(JSON.stringify(v));
const ac = () => cam.acomodos[actual];

// Preguntas a la fuente "Cámaras" de OBS: van cifradas con la contraseña de OBS que escriben aquí.
const claveActual = () => $('clave').value;
const pregunta = (tipo, datos = {}, ms = 5000) => preguntar(room, tipo, datos, { ms, clave: claveActual() });
// Revisa la conexión paso por paso para decir exactamente qué falta.
async function revisarConexion() {
  let h;
  try { h = await preguntar(room, 'hola', {}, { ms: 5000 }); }
  catch (err) { return { ok: false, texto: /desconocida/i.test(err.message) ? VIEJA : err.message }; }
  if ((h.version || 1) < VERSION_CAMARAS) return { ok: false, texto: VIEJA };
  if (!h.conectado) return { ok: false, texto: explicaEstado(h) };
  if (!claveActual()) return { ok: false, texto: 'La fuente “Cámaras” ya está conectada a OBS. Escribe aquí la misma contraseña para que esta página también pueda hablar con OBS.' };
  try {
    const e = await pregunta('estado');
    return { ok: true, e, texto: `Conectado a OBS. Escena al aire: “${e.escena}”${e.lienzo ? ` · lienzo ${e.lienzo.w} × ${e.lienzo.h}` : ''}.` };
  } catch (err) { return { ok: false, texto: err.message }; }
}

// ---------- Lienzo ----------
const stage = $('camStage'), box = $('camBox');
const fit = fitStage(stage, box, { center: false });
const letrerosCapa = el('div', { class: 'cam-letreros' });
stage.append(letrerosCapa);
const capa = crearCapa(stage, 'editor');
stage.append(letrerosCapa); // los letreros quedan encima de las cámaras
const guiaCapa = crearCapa(stage, 'guia');
const tirador = el('div', { class: 'tirador', title: 'Arrastra para cambiar el tamaño' });
const guiaV = el('div', { class: 'guia guia-v', hidden: true }), guiaH = el('div', { class: 'guia guia-h', hidden: true });
stage.append(tirador, guiaV, guiaH);
const banners = Object.fromEntries(Object.keys(LETREROS).filter(k => k !== 'coro').map(k => [k, createBanner(letrerosCapa, { kind: 'banner', path: 'letreros.' + k })]));
const nombreLt = createBanner(letrerosCapa, { kind: 'speaker' });
let foto = '/img/ejemplo-camara.jpg';

function dibujaLetreros() {
  const d = mergeDesign(disenoGuardado);
  const ver = $('verLetreros').checked;
  for (const [k, b] of Object.entries(banners)) { b.setDesign(d.letreros[k]); if (ver) b.show(...LETREROS[k].sample, { instant: true, ...LETREROS[k].extra }); else b.hide(); }
  nombreLt.setDesign(d.speaker);
  if (ver) nombreLt.show('Ministro', 'Hno. Juan Pérez', { instant: true }); else nombreLt.hide();
}
function dibuja() {
  const a = vista === 'acomodo' ? ac() : null;
  capa.pintar(a || null, cam, { foto, sel, contorno: $('fondoObs').checked });
  capa.fotos(a, fotosVivo);
  guiaCapa.pintar({ ...(a || acomodoLimpio({}, cam.fuentes)), ranuras: [] }, { ...cam, guia: { ...cam.guia, seguro: $('verSeguro').checked, centro: $('verSeguro').checked, imagen: null } });
  colocaTirador();
}
function colocaTirador() {
  const r = vista === 'acomodo' && ac()?.ranuras[sel];
  tirador.hidden = !r || readOnly;
  if (r) { tirador.style.left = (r.x + r.w - 22) + 'px'; tirador.style.top = (r.y + r.h - 22) + 'px'; }
}

// ---------- Menú de la izquierda ----------
function pintaMenu() {
  const m = $('menuCam'); m.replaceChildren();
  const item = (texto, activo, onclick, nota) => el('button', { type: 'button', class: activo ? 'activo' : '', onclick }, el('span', { text: texto }), nota ? el('em', { text: nota }) : null);
  m.append(el('small', { text: 'Acomodos' }));
  cam.acomodos.forEach((a, i) => m.append(item(a.nombre, vista === 'acomodo' && i === actual, () => { vista = 'acomodo'; actual = i; sel = 0; todo(); },
    a.ranuras.length + (a.ranuras.length === 1 ? ' cámara' : ' cámaras'))));
  if (!cam.acomodos.length) m.append(el('p', { class: 'chico menu-vacio', text: 'Todavía no hay acomodos.' }));
  m.append(el('button', { type: 'button', class: 'menu-nuevo', id: 'nuevoAcomodo', onclick: elegirPlantilla, disabled: readOnly }, el('span', { text: '+ Nuevo acomodo' })));
  m.append(el('small', { text: 'Configuración' }));
  m.append(item('Cámaras de OBS', vista === 'fuentes', () => { vista = 'fuentes'; todo(); }, String(cam.fuentes.length)));
  m.append(item('Conexión y guía', vista === 'conexion', () => { vista = 'conexion'; todo(); }));
  m.append(el('a', { class: 'menu-link', href: withDemo('/diseno', { sala: qs.get('sala') }), text: '← Letreros y logos (Diseño)' }));
}

// ---------- Nuevo acomodo desde una plantilla ----------
function miniPlantilla(p) {
  const s = el('div', { class: 'mini-plantilla' });
  for (const [i, x, y, w, h] of p.ranuras) s.append(el('i', { style: `left:${x / W * 100}%;top:${y / H * 100}%;width:${w / W * 100}%;height:${h / H * 100}%`, text: String(i + 1) }));
  if (p.fondo?.tipo === 'color') s.classList.add('con-fondo');
  return s;
}
function elegirPlantilla() {
  if (readOnly) return;
  const dlg = $('plantillasDlg');
  $('plantillas').replaceChildren(...Object.entries(PLANTILLAS).map(([id, p]) => el('button', { type: 'button', class: 'plantilla', onclick: () => {
    dlg.close();
    cam.acomodos.push(desdePlantilla(id, cam));
    vista = 'acomodo'; actual = cam.acomodos.length - 1; sel = 0;
    todo(); changed();
  } }, miniPlantilla(p), el('b', { text: p.nombre }), el('small', { text: p.hint }))));
  dlg.showModal();
}

// ---------- Panel de un acomodo ----------
const opcionesCamara = actualId => cam.fuentes.map(f => { const o = new Option(f.nombre + (f.obs ? ` (${f.obs})` : ''), f.id); o.selected = f.id === actualId; return o; });
function pintaRanuras() {
  const a = ac(); const cont = $('ranuras'); cont.replaceChildren();
  a.ranuras.forEach((r, i) => {
    const num = (k, min, max, step = 1) => {
      const inp = el('input', { class: 'campo', type: 'number', min, max, step, value: r[k] });
      inp.oninput = () => { const v = Number(inp.value); if (Number.isFinite(v)) { r[k] = Math.round(v); changed(); } };
      return el('label', { class: 'etiqueta mini' }, { x: 'X', y: 'Y', w: 'Ancho', h: 'Alto' }[k], inp);
    };
    const rango = (k, min, max, step, txt, fmt) => {
      const val = el('span', { class: 'valor', text: fmt(r[k]) });
      const inp = el('input', { type: 'range', min, max, step, value: r[k] });
      inp.oninput = () => { r[k] = Number(inp.value); val.textContent = fmt(r[k]); changed(); };
      return el('label', { class: 'etiqueta' }, txt, val, inp);
    };
    const selCam = el('select', { class: 'campo' }, ...opcionesCamara(r.fuente));
    selCam.onchange = () => { r.fuente = selCam.value; changed(); };
    const quitar = el('button', { type: 'button', class: 'btn btn-mini', text: 'Quitar', onclick: () => { a.ranuras.splice(i, 1); sel = Math.max(0, sel - 1); todo(); changed(); } });
    const llenar = el('button', { type: 'button', class: 'btn btn-mini', text: 'Pantalla completa', onclick: () => { Object.assign(r, { x: 0, y: 0, w: W, h: H }); todo(); changed(); } });
    const fila = el('div', { class: 'ranura' + (i === sel ? ' sel' : ''), onclick: e => { if (sel !== i && !e.target.closest('input, select, button')) { sel = i; todo(); } } },
      el('div', { class: 'ranura-cab' }, el('b', { text: String(i + 1) }), selCam),
      el('div', { class: 'cuatro' }, num('x', -1900, 1900), num('y', -1060, 1060), num('w', 40, 3840), num('h', 40, 2160)),
      rango('zoom', 1, 4, 0.05, 'Acercar', v => Math.round(v * 100) + '%'),
      el('div', { class: 'dos' }, rango('fx', 0, 1, 0.01, 'Enfoque ↔', v => Math.round(v * 100) + '%'), rango('fy', 0, 1, 0.01, 'Enfoque ↕', v => Math.round(v * 100) + '%')),
      el('div', { class: 'fila envuelve' }, llenar, quitar));
    cont.append(fila);
  });
  if (!a.ranuras.length) cont.append(el('p', { class: 'chico', text: 'Sin cámaras: agrega una.' }));
}
function pintaAcomodo() {
  const a = ac(); if (!a) return;
  $('acNombre').value = a.nombre;
  pintaRanuras();
  for (const r of document.querySelectorAll('input[name=marco]')) r.checked = r.value === a.marco.tipo;
  for (const r of document.querySelectorAll('input[name=fondo]')) r.checked = r.value === a.fondo.tipo;
  $('marcoLinea').hidden = a.marco.tipo !== 'linea';
  $('marcoImagen').hidden = a.marco.tipo !== 'imagen';
  $('fondoColor').hidden = a.fondo.tipo !== 'color';
  $('fondoImagen').hidden = a.fondo.tipo !== 'imagen';
  for (const i of document.querySelectorAll('[data-m]')) { const v = a.marco[i.dataset.m]; if (i.type === 'checkbox') i.checked = !!v; else i.value = v; }
  for (const s of document.querySelectorAll('[data-mshow]')) s.textContent = a.marco[s.dataset.mshow] + ' px';
  $('fondoColor').querySelector('input').value = a.fondo.color;
  $('acOcultar').checked = a.ocultarOtras;
  $('marcoFile').previousElementSibling.textContent = a.marco.imagen?.url ? 'Cambiar imagen del marco' : 'Subir imagen del marco';
  $('fondoFile').previousElementSibling.textContent = a.fondo.imagen?.url ? 'Cambiar imagen de fondo' : 'Subir imagen de fondo';
}
$('acNombre').oninput = e => { ac().nombre = e.target.value.slice(0, 40) || 'Acomodo'; pintaMenu(); changed(); };
$('masRanura').onclick = () => {
  const a = ac(); const usadas = new Set(a.ranuras.map(r => r.fuente));
  const libre = cam.fuentes.find(f => !usadas.has(f.id)) || cam.fuentes[0];
  a.ranuras.push(ranuraLimpia({ fuente: libre?.id, x: 1240, y: 640, w: 560, h: 315 }, cam.fuentes));
  sel = a.ranuras.length - 1; todo(); changed();
};
document.querySelectorAll('input[name=marco]').forEach(r => r.onchange = () => { ac().marco.tipo = r.value; pintaAcomodo(); changed(); });
document.querySelectorAll('input[name=fondo]').forEach(r => r.onchange = () => { ac().fondo.tipo = r.value; pintaAcomodo(); changed(); });
document.querySelectorAll('[data-m]').forEach(i => i.addEventListener('input', () => {
  ac().marco[i.dataset.m] = i.type === 'checkbox' ? i.checked : i.type === 'range' ? Number(i.value) : i.value;
  for (const s of document.querySelectorAll('[data-mshow]')) s.textContent = ac().marco[s.dataset.mshow] + ' px';
  changed();
}));
$('fondoColor').querySelector('input').oninput = e => { ac().fondo.color = e.target.value; changed(); };
$('acOcultar').onchange = e => { ac().ocultarOtras = e.target.checked; changed(); };
$('duplicar').onclick = () => {
  const c = acomodoLimpio({ ...clone(ac()), id: nuevoId('a'), nombre: (ac().nombre + ' (copia)').slice(0, 40) }, cam.fuentes);
  cam.acomodos.splice(actual + 1, 0, c); actual++; todo(); changed();
};
$('subir').onclick = () => {
  if (actual === 0) return;
  [cam.acomodos[actual - 1], cam.acomodos[actual]] = [cam.acomodos[actual], cam.acomodos[actual - 1]];
  actual--; todo(); changed();
};
$('borrar').onclick = async () => {
  if (!(await modal({ title: 'Borrar acomodo', text: `¿Borrar “${ac().nombre}”? Su botón desaparece de la cabina. Puedes descartarlo antes de guardar.`, ok: 'Borrar', danger: true }))) return;
  cam.acomodos.splice(actual, 1); actual = Math.max(0, actual - 1); sel = 0;
  if (!cam.acomodos.length) vista = 'fuentes';
  todo(); changed();
};

// La prueba se queda en la transmisión (con su marco y fondo) hasta 20 minutos, o hasta que alguien elija un acomodo en la cabina,
// o se quita aquí.
function pintaQuitarPrueba(design) { $('quitarPrueba').hidden = !pruebaVigente(normalizar(design?.camaras).prueba); }
$('quitarPrueba').onclick = async () => {
  try {
    const fresco = (await loadRoom(room))?.design || {};
    const c = normalizar(fresco.camaras); c.prueba = null;
    await saveDesign(room, { ...fresco, camaras: c });
    disenoGuardado = { ...fresco, camaras: c };
    pintaQuitarPrueba(disenoGuardado);
    $('probarMsg').textContent = 'Listo: se quitó la prueba. En la transmisión queda el acomodo que esté elegido en la cabina (o ninguno).';
  } catch (err) { toast('No se pudo quitar: ' + err.message); }
};
loadRoom(room).then(r => pintaQuitarPrueba(r?.design)).catch(() => {});

// Probar en OBS: se guarda solo la prueba (con las cámaras de esta página) y la fuente "Cámaras" acomoda OBS.
$('probar').onclick = async () => {
  const msg = $('probarMsg');
  msg.textContent = 'Mandando a OBS…';
  try {
    const fresco = (await loadRoom(room))?.design || {};
    const camGuardado = normalizar(fresco.camaras);
    camGuardado.prueba = { at: Date.now(), acomodo: clone(ac()), fuentes: clone(cam.fuentes) };
    await saveDesign(room, { ...fresco, camaras: camGuardado });
    disenoGuardado = { ...fresco, camaras: camGuardado };
    pintaQuitarPrueba(disenoGuardado);
    msg.textContent = 'Listo: OBS debe estar acomodándose. La prueba (con su marco) se queda en la transmisión hasta que elijas un acomodo en la cabina, presiones “Quitar la prueba” o pasen 20 minutos (se quita sola).';
    if (!demo) setTimeout(async () => {
      try {
        const e = await pregunta('estado');
        const u = e.ultimo;
        if (!e.conectado) msg.textContent = explicaEstado(e);
        else if (u?.error) msg.textContent = 'OBS respondió con un error: ' + u.error;
        else if (u?.sinNombre?.length || u?.faltan?.length) {
          const partes = [];
          if (u.sinNombre?.length) partes.push(`${u.sinNombre.join(' y ')} no ${u.sinNombre.length > 1 ? 'tienen' : 'tiene'} escrito su nombre de OBS (en Cámaras de OBS)`);
          if (u.faltan?.length) partes.push(`en la escena “${u.escena}” no está ${u.faltan.map(n => '“' + n + '”').join(' ni ')}${u.enEscena?.length ? ` (ahí hay: ${u.enEscena.join(', ')})` : ''}`);
          msg.textContent = (u.movidas ? `Acomodé ${u.movidas}, pero ` : 'No se movió nada: ') + partes.join('; y ') + '. Todas las cámaras del acomodo deben estar en la misma escena.';
        }
        else if (u) msg.textContent = `Listo: ${u.movidas} ${u.movidas === 1 ? 'cámara acomodada' : 'cámaras acomodadas'} en “${u.escena}”.`;
      } catch (err) { msg.textContent = err.message; }
    }, 2500);
  } catch (err) { msg.textContent = 'No se pudo: ' + err.message; }
};
// Copiar de como ya lo acomodaron a mano en OBS
$('leerObs').onclick = async () => {
  const msg = $('probarMsg');
  msg.textContent = 'Preguntando a OBS…';
  try {
    const r = await pregunta('leer');
    if (!r.ranuras.length) { msg.textContent = `En la escena “${r.escena}” no encontré prendida ninguna de las cámaras de la lista. Revisa sus nombres en Cámaras de OBS.`; return; }
    if (!(await modal({ title: 'Copiar de OBS', text: `Encontré ${r.ranuras.length} ${r.ranuras.length === 1 ? 'cámara' : 'cámaras'} en “${r.escena}”. Este acomodo tomará sus lugares (el marco y el fondo se quedan).`, ok: 'Copiar' }))) { msg.textContent = ''; return; }
    ac().ranuras = r.ranuras.map(x => ranuraLimpia(x, cam.fuentes)); sel = 0;
    msg.textContent = 'Copiado. Falta Guardar cambios.';
    todo(); changed();
  } catch (err) { msg.textContent = err.message; }
};

// ---------- Panel: cámaras de OBS ----------
function pintaFuentes() {
  const cont = $('fuentes'); cont.replaceChildren();
  cam.fuentes.forEach((f, i) => {
    const nombre = el('input', { class: 'campo', value: f.nombre, maxlength: 30, 'aria-label': 'Nombre en la cabina' });
    nombre.oninput = () => { f.nombre = nombre.value.slice(0, 30) || 'Cámara ' + (i + 1); changed(); };
    const obs = el('input', { class: 'campo', value: f.obs, maxlength: 120, list: 'nombresObs', placeholder: 'Nombre de la fuente en OBS', 'aria-label': 'Nombre en OBS' });
    obs.oninput = () => { f.obs = obs.value.trim(); changed(); };
    const enUso = cam.acomodos.some(a => a.ranuras.some(r => r.fuente === f.id));
    const quitar = el('button', { type: 'button', class: 'btn btn-mini', text: 'Quitar', disabled: cam.fuentes.length < 2, title: enUso ? 'También se quita de los acomodos donde está' : '',
      onclick: async () => {
        if (enUso && !(await modal({ title: 'Quitar cámara', text: `“${f.nombre}” está en algún acomodo; también se quitará de ahí.`, ok: 'Quitar', danger: true }))) return;
        cam.fuentes.splice(i, 1);
        for (const a of cam.acomodos) a.ranuras = a.ranuras.filter(r => r.fuente !== f.id);
        todo(); changed();
      } });
    cont.append(el('div', { class: 'fuente-fila' }, el('b', { text: String(i + 1) }),
      el('label', { class: 'etiqueta mini' }, 'En la cabina', nombre), el('label', { class: 'etiqueta mini' }, 'En OBS', obs), quitar));
  });
  for (const r of document.querySelectorAll('input[name=anim]')) r.checked = r.value === cam.anim;
  $('durBox').hidden = cam.anim === 'corte';
  $('duracion').value = cam.duracion; $('durVal').textContent = (cam.duracion / 1000).toFixed(2).replace(/0$/, '') + ' s';
  $('escena').value = cam.escena;
}
$('masFuente').onclick = () => {
  if (cam.fuentes.length >= 8) return toast('Hasta 8 cámaras.', 'info');
  cam.fuentes.push({ id: nuevoId('c'), nombre: 'Cámara ' + (cam.fuentes.length + 1), obs: '' }); todo(); changed();
};
$('traerNombres').onclick = async () => {
  $('nombresMsg').textContent = 'Preguntando a OBS…';
  try {
    const r = await pregunta('fuentes');
    const todas = [...new Set([...r.nombres, ...(r.todas || [])])];
    $('nombresObs').replaceChildren(...todas.map(n => new Option(n, n)));
    const fuera = (r.todas || []).filter(n => !r.nombres.includes(n));
    $('nombresMsg').textContent = `En la escena al aire (“${r.escena}”) hay: ${r.nombres.join(', ') || 'nada'}.`
      + (fuera.length ? ` En otras escenas: ${fuera.join(', ')}. Para acomodarlas, tienen que estar en la misma escena (en OBS: + → la cámara → Agregar existente).` : '')
      + ' Ya aparecen como sugerencia al escribir el nombre en OBS.';
  } catch (err) { $('nombresMsg').textContent = err.message; }
};
document.querySelectorAll('input[name=anim]').forEach(r => r.onchange = () => { cam.anim = r.value; pintaFuentes(); changed(); });
$('duracion').oninput = e => { cam.duracion = Number(e.target.value); $('durVal').textContent = (cam.duracion / 1000).toFixed(2).replace(/0$/, '') + ' s'; changed(); };
$('escena').oninput = e => { cam.escena = e.target.value.trim(); changed(); };

// ---------- Qué decir según lo que contestó la fuente "Cámaras" de OBS ----------
function explicaEstado(e) {
  if (e.conectado) return '';
  if (e.codigo === 'sin-clave') return 'OBS pide contraseña y el enlace que tiene la fuente “Cámaras” no la trae. Seguramente lo copiaste antes de escribirla: escribe la contraseña en Conexión y guía, presiona Copiar otra vez y reemplaza la URL en la fuente de OBS (doble clic en la fuente → URL).';
  if (e.codigo === 'clave-mala') return 'La contraseña del enlace no es la de OBS. En OBS presiona Mostrar información de conexión, cópiala de ahí, pégala en Conexión y guía, presiona Copiar y reemplaza la URL de la fuente.';
  if (e.codigo === 'sin-obs') return 'La fuente “Cámaras” está en OBS, pero no encuentra el servidor WebSocket. Actívalo en Herramientas → Configuración del servidor WebSocket (puerto 4455).';
  return 'La fuente “Cámaras” está en OBS, pero no se pudo conectar: ' + (e.error || 'revisa el servidor WebSocket.');
}

// ---------- Panel: conexión y guía ----------
const CLAVE_KEY = 'camaras-obs-clave';
try { const c = localStorage.getItem(CLAVE_KEY); if (c) { $('clave').value = c; $('recordarClave').checked = true; } } catch {}
function enlaces() {
  const clave = $('clave').value;
  $('urlCamaras').value = absolute('/overlay', { sala: room, capa: 'camaras', clave });
  $('urlGuia').value = absolute('/overlay', { sala: room, guia: '1' });
}
// Huella (no la contraseña) de lo que traía el enlace la última vez que se copió.
const huella = t => { let h = 5381; for (const c of t) h = (h * 33 + c.codePointAt(0)) >>> 0; return t ? h.toString(36) : '-'; };
let copiadoCon = null;
try { copiadoCon = localStorage.getItem('camaras-obs-copiado:' + room); } catch {}
const revisaCopia = () => { $('avisoClave').hidden = copiadoCon === null || copiadoCon === huella($('clave').value); };
$('clave').oninput = () => { enlaces(); revisaCopia(); if ($('recordarClave').checked) try { localStorage.setItem(CLAVE_KEY, $('clave').value); } catch {} };
$('recordarClave').onchange = e => { try { if (e.target.checked) localStorage.setItem(CLAVE_KEY, $('clave').value); else localStorage.removeItem(CLAVE_KEY); } catch {} };
document.querySelectorAll('[data-copiar]').forEach(b => b.onclick = async () => {
  const v = $(b.dataset.copiar).value;
  if (b.dataset.copiar === 'urlCamaras' && !$('clave').value && !(await modal({ title: 'Sin contraseña', text: 'Si en OBS tienes activada la autenticación del servidor WebSocket (viene así de fábrica), el enlace necesita la contraseña. ¿Copiarlo así de todos modos?', ok: 'Copiar así' }))) return;
  if (b.dataset.copiar === 'urlCamaras') { copiadoCon = huella($('clave').value); try { localStorage.setItem('camaras-obs-copiado:' + room, copiadoCon); } catch {} revisaCopia(); }
  try { await navigator.clipboard.writeText(v); toast('Enlace copiado', 'ok'); } catch { $(b.dataset.copiar).select(); toast('Cópialo con Ctrl+C', 'info'); }
});
$('revisar').onclick = async () => {
  const p = $('estadoObs'); p.textContent = 'Preguntando…'; p.dataset.ok = '';
  const r = await revisarConexion();
  p.dataset.ok = r.ok ? 'si' : 'no'; p.textContent = r.texto;
};
function pintaConexion() {
  enlaces(); revisaCopia();
  for (const i of document.querySelectorAll('[data-g]')) { const v = cam.guia[i.dataset.g]; if (i.type === 'checkbox') i.checked = !!v; else i.value = v; }
  for (const s of document.querySelectorAll('[data-gshow]')) s.textContent = cam.guia[s.dataset.gshow] + '%';
  $('guiaQuitar').hidden = !cam.guia.imagen?.url;
  $('guiaOpac').hidden = !cam.guia.imagen?.url;
}
document.querySelectorAll('[data-g]').forEach(i => i.addEventListener('input', () => {
  cam.guia[i.dataset.g] = i.type === 'checkbox' ? i.checked : Number(i.value); pintaConexion(); changed();
}));
$('guiaQuitar').onclick = () => { cam.guia.imagen = null; pintaConexion(); changed(); };

// ---------- Imágenes ----------
const MAX_BYTES = 8 * 1024 * 1024;
async function upload(file, kind) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Usa una imagen PNG, JPG o WEBP.');
  if (file.size > MAX_BYTES) throw new Error('La imagen pesa más de 8 MB. Guárdala más ligera e inténtalo otra vez.');
  if (demo) {
    if (file.size > 2.5 * 1024 * 1024) throw new Error('En modo de prueba usa una imagen de menos de 2.5 MB.');
    return { url: await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); }) };
  }
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[file.type];
  const path = `${userId}/${room}/camaras-${kind}-${Date.now()}.${ext}`;
  const { error } = await sb.storage.from('disenos').upload(path, file, { contentType: file.type, cacheControl: '31536000', upsert: false });
  if (error) throw new Error('No se pudo subir: ' + error.message);
  return { url: sb.storage.from('disenos').getPublicUrl(path).data.publicUrl };
}
async function subirA(input, kind, fn) {
  const file = input.files[0]; input.value = '';
  if (!file) return;
  try { fn(await upload(file, kind)); todo(); changed(); toast('Imagen lista. Falta Guardar cambios.', 'ok'); }
  catch (err) { toast(err.message); }
}
$('marcoFile').onchange = e => subirA(e.target, 'marco', img => { ac().marco.imagen = img; ac().marco.tipo = 'imagen'; });
$('fondoFile').onchange = e => subirA(e.target, 'fondo', img => { ac().fondo.imagen = img; ac().fondo.tipo = 'imagen'; });
$('guiaFile').onchange = e => subirA(e.target, 'guia', img => { cam.guia.imagen = img; });
$('fotoPrueba').onchange = e => { const f = e.target.files[0]; if (f) { foto = URL.createObjectURL(f); dibuja(); } };

// ---------- Arrastrar y cambiar tamaño ----------
const SNAP = 12;
function iman(r, e, mover) {
  guiaV.hidden = guiaH.hidden = true;
  if (!$('iman').checked || e.shiftKey) return;
  const xs = [0, W, W / 2, 96, W - 96], ys = [0, H, H / 2, 54, H - 54];
  ac().ranuras.forEach((o, i) => { if (i !== sel) { xs.push(o.x, o.x + o.w); ys.push(o.y, o.y + o.h); } });
  const lim = SNAP / (box.clientWidth / W);
  const mejor = (bordes, objetivos) => { let m = null; for (const [v, t0] of bordes) for (const t of objetivos) { const d = t - v; if (Math.abs(d) <= lim && (!m || Math.abs(d) < Math.abs(m.d))) m = { d, at: t, t0 }; } return m; };
  const bx = mejor(mover ? [[r.x, 'l'], [r.x + r.w / 2, 'c'], [r.x + r.w, 'r']] : [[r.x + r.w, 'r']], xs);
  const by = mejor(mover ? [[r.y, 't'], [r.y + r.h / 2, 'c'], [r.y + r.h, 'b']] : [[r.y + r.h, 'b']], ys);
  if (bx) { if (mover) r.x += Math.round(bx.d); else r.w += Math.round(bx.d); guiaV.hidden = false; guiaV.style.left = bx.at + 'px'; }
  if (by && mover) { r.y += Math.round(by.d); guiaH.hidden = false; guiaH.style.top = by.at + 'px'; }
}
let drag = null;
stage.addEventListener('pointerdown', e => {
  if (readOnly || vista !== 'acomodo' || !ac()) return;
  const k = box.clientWidth / W;
  if (e.target === tirador) {
    const r = ac().ranuras[sel]; if (!r) return;
    drag = { tam: true, r, w: r.w, h: r.h, x0: e.clientX, y0: e.clientY, k, prop: r.w / r.h };
  } else {
    const n = e.target.closest('[data-ranura]'); if (!n) return;
    sel = Number(n.dataset.ranura);
    const r = ac().ranuras[sel];
    drag = { r, x: r.x, y: r.y, x0: e.clientX, y0: e.clientY, k };
    pintaRanuras(); dibuja();
    if (modo === 'pasos') pintaPasos();
  }
  e.preventDefault();
  stage.setPointerCapture(e.pointerId);
});
stage.addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = (e.clientX - drag.x0) / drag.k, dy = (e.clientY - drag.y0) / drag.k, r = drag.r;
  if (drag.tam) {
    r.w = Math.max(80, Math.round(drag.w + dx));
    r.h = e.shiftKey ? Math.max(45, Math.round(drag.h + dy)) : Math.max(45, Math.round(r.w / drag.prop));
    iman(r, e, false);
    if (!e.shiftKey) r.h = Math.round(r.w / drag.prop);
  } else {
    r.x = Math.round(drag.x + dx); r.y = Math.round(drag.y + dy);
    iman(r, e, true);
  }
  dibuja();
});
const soltar = () => { guiaV.hidden = guiaH.hidden = true; if (drag) { drag = null; pintaRanuras(); changed(); } };
stage.addEventListener('pointerup', soltar);
stage.addEventListener('pointercancel', soltar);
document.addEventListener('keydown', e => {
  if (readOnly || vista !== 'acomodo' || e.target.closest('input, select, textarea')) return;
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  const r = ac()?.ranuras[sel]; if (!d || !r) return;
  e.preventDefault();
  const paso = e.shiftKey ? 10 : 1;
  r.x += d[0] * paso; r.y += d[1] * paso;
  pintaRanuras(); changed();
});

// Lo de atrás del lienzo
$('verLetreros').onchange = () => dibujaLetreros();
$('verSeguro').onchange = () => dibuja();
const OBS_KEY = 'diseno-obs:' + room;
function fondoObs(on) {
  $('fondoObs').checked = on;
  try { localStorage.setItem(OBS_KEY, on ? '1' : '0'); } catch {}
  let fr = box.querySelector('.fondo-obs');
  if (on && !fr) { fr = el('iframe', { class: 'fondo-obs', title: 'OBS en vivo', tabindex: '-1', allow: 'autoplay', src: obsViewUrl(room) }); box.prepend(fr); }
  else if (!on && fr) fr.remove();
  box.classList.toggle('obs', on);
  $('obsHint').hidden = !on;
  // Los letreros ya vienen en la imagen de OBS: se verían dobles.
  if (on && $('verLetreros').checked) { $('verLetreros').checked = false; dibujaLetreros(); }
  dibuja();
}
$('fondoObs').onchange = e => fondoObs(e.target.checked);
if (!qs.get('sala')) $('fondoObs').disabled = true;

// ---------- Cámaras en vivo: OBS manda una imagen chica de cada cámara ----------
const fotosVivo = {}; // id de la cámara → { url, w, h }
let pidiendo = false, fallos = 0;
const cargar = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res({ url, w: i.naturalWidth, h: i.naturalHeight }); i.onerror = rej; i.src = url; });
async function pedirFotos() {
  const a = vista === 'acomodo' && ac();
  if (pidiendo || !a || !$('camVivo').checked || document.visibilityState !== 'visible') return;
  const quiero = [...new Set(a.ranuras.map(r => r.fuente))].map(id => cam.fuentes.find(f => f.id === id)).filter(f => f?.obs);
  if (!quiero.length) { $('vivoMsg').hidden = false; $('vivoMsg').textContent = 'Para ver las cámaras en vivo, escribe su nombre de OBS en Cámaras de OBS.'; return; }
  pidiendo = true;
  const res = await Promise.allSettled(quiero.map(async f => { const r = await pregunta('foto', { nombre: f.obs }, 4000); fotosVivo[f.id] = await cargar(r.url); }));
  pidiendo = false;
  const malas = res.filter(r => r.status === 'rejected');
  fallos = malas.length === res.length ? fallos + 1 : 0;
  $('vivoMsg').hidden = !malas.length || fallos < 2 && malas.length === res.length;
  if (malas.some(m => m.reason instanceof FaltaClave)) { $('vivoMsg').hidden = false; $('vivoMsg').textContent = 'Para ver las cámaras en vivo, escribe la contraseña de OBS en Conexión y guía.'; return; }
  const motivo = m => /desconocida/i.test(m) ? VIEJA : /No contestó/.test(m) ? 'No contestó la fuente “Cámaras” de OBS (revisa en Conexión y guía que esté en OBS y conectada).' : 'OBS dice: ' + m;
  if (malas.length) $('vivoMsg').textContent = malas.length === res.length
    ? 'No llegan las cámaras. ' + motivo(malas[0].reason?.message || '')
    : `No llega la imagen de ${quiero.filter((f, i) => res[i].status === 'rejected').map(f => '“' + f.obs + '”').join(', ')}: revisa que el nombre sea igual al de OBS. ${motivo(malas[0].reason?.message || '')}`;
  if (!malas.length || malas.length < res.length) capa.fotos(a, fotosVivo);
}
setInterval(pedirFotos, 1500);
$('camVivo').onchange = () => { if (!$('camVivo').checked) { for (const k of Object.keys(fotosVivo)) delete fotosVivo[k]; $('vivoMsg').hidden = true; capa.pintar(null, cam); dibuja(); } else pedirFotos(); };


// ---------- Modo "Paso a paso": lo mínimo, explicado en orden ----------
// Sigue el modo de toda la app (js/modo.js): Sencillo = paso a paso; Completo = la página completa.
let modo = esCompleto() ? 'experto' : 'pasos';
let paso = 1, pasoListo = { 1: false }, fuentesObs = null;
const PASOS = ['Conectar OBS', 'Tus cámaras', 'Cómo se ven', 'Ajustar', 'Guardar'];
const h = (tag, attrs, ...hijos) => el(tag, attrs, ...hijos);
// html(): solo para textos fijos de esta página. Todo lo que venga de OBS o de lo que escribe la gente pasa por esc().
const html = (tag, attrs, texto) => { const n = el(tag, attrs); n.innerHTML = texto; return n; };
const esc = s => String(s ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]));
$('modoCam').addEventListener('click', e => { const b = e.target.closest('[data-modo]'); if (b) ponerModoGlobal(b.dataset.modo === 'experto'); });
addEventListener('modo', e => verModo(e.detail.completo ? 'experto' : 'pasos'));
function verModo(m) {
  modo = m;
  for (const b of $('modoCam').children) b.classList.toggle('activo', b.dataset.modo === m);
  document.body.classList.toggle('modo-pasos', m === 'pasos');
  if (m === 'pasos') irPaso(cam.acomodos.length ? 4 : 1, true); else { vista = cam.acomodos.length ? 'acomodo' : 'fuentes'; todo(); }
}
function irPaso(n, sinRevisar) {
  paso = Math.max(1, Math.min(5, n));
  vista = paso === 4 && cam.acomodos.length ? 'acomodo' : 'conexion';
  todo();
  if (paso === 1 && !sinRevisar && claveActual()) revisarPaso1();
  if (paso === 2 && !fuentesObs) traerFuentesPaso();
}
function pintaNav() {
  $('pasosNav').replaceChildren(...PASOS.map((t, i) => h('li', { class: (i + 1 === paso ? 'activo' : '') + (i + 1 < paso ? ' hecho' : '') },
    h('button', { type: 'button', onclick: () => irPaso(i + 1) }, h('b', { text: String(i + 1) }), h('span', { text: t })))));
}
function pintaPasos() {
  pintaNav();
  const c = $('pasoCuerpo'); c.replaceChildren();
  $('pasoAtras').hidden = paso === 1;
  $('pasoSigue').hidden = paso === 5;
  $('pasoSaltar').hidden = paso !== 1;
  $('pasoSigue').disabled = readOnly;
  ({ 1: paso1, 2: paso2, 3: paso3, 4: paso4, 5: paso5 })[paso](c);
}
$('pasoAtras').onclick = () => irPaso(paso - 1);
$('pasoSaltar').onclick = () => irPaso(2);
$('pasoSigue').onclick = () => {
  if (paso === 2 && !aplicarCamarasPaso()) return;
  if (paso === 3 && !aplicarPlantillasPaso()) return;
  irPaso(paso + 1);
};

// 1. Conectar OBS
async function revisarPaso1() {
  const p = $('pEstado'); if (!p) return;
  p.textContent = 'Revisando…'; p.dataset.ok = '';
  const r = await revisarConexion();
  if (!$('pEstado')) return;
  pasoListo[1] = r.ok; p.dataset.ok = r.ok ? 'si' : 'no';
  p.textContent = r.ok ? '¡Listo! La cabina ya puede hablar con OBS. Presiona Siguiente.' : r.texto;
}
function paso1(c) {
  const clave = h('input', { class: 'campo', type: 'password', autocomplete: 'off', placeholder: 'Pega aquí la contraseña', value: claveActual() });
  const copiar = h('button', { type: 'button', class: 'btn btn-oro', 'data-icon': 'copiar', 'data-icon-size': 15, text: 'Copiar el enlace', disabled: !claveActual() });
  clave.oninput = () => { $('clave').value = clave.value; $('clave').dispatchEvent(new Event('input')); copiar.disabled = !clave.value; };
  copiar.onclick = async () => {
    enlaces();
    copiadoCon = huella(claveActual()); try { localStorage.setItem('camaras-obs-copiado:' + room, copiadoCon); } catch {}
    try { await navigator.clipboard.writeText($('urlCamaras').value); toast('Enlace copiado. Ahora pégalo en OBS.', 'ok'); }
    catch { toast('No se pudo copiar solo. Cópialo desde Completo → Conexión y guía.', 'info'); }
  };
  c.append(
    h('h2', { text: 'Deja que la cabina entre a OBS' }),
    html('p', { class: 'ayuda' }, 'Así la cabina puede mover tus cámaras. Se hace <b>una sola vez</b>, en la laptop donde está OBS.'),
    html('ol', { class: 'pasos-obs' }, `<li>En OBS, en el menú de arriba: <b>Herramientas → Configuración del servidor WebSocket</b>.</li>
      <li>Marca <b>Activar servidor WebSocket</b>.</li>
      <li>Presiona <b>Mostrar información de conexión</b> y copia la <b>Contraseña del servidor</b>.</li>`),
    h('label', { class: 'etiqueta' }, '4. Pega aquí la contraseña', clave),
    html('p', { class: 'chico' }, 'Se queda solo en esta computadora: no se sube a internet.'),
    h('div', {}, h('span', { class: 'etiqueta', text: '5. Copia este enlace' }), copiar),
    html('ol', { class: 'pasos-obs', start: 6 }, `<li>En OBS, en la escena donde están tus cámaras: abajo, en <b>Fuentes</b>, presiona <b>+</b> → <b>Navegador</b>. Ponle de nombre <b>Cámaras</b> y presiona <b>Aceptar</b>.</li>
      <li>Borra lo que dice en <b>URL</b> y pega el enlace. Pon <b>Ancho 1920</b> y <b>Alto 1080</b>. Presiona <b>Aceptar</b>.</li>
      <li>En la lista de Fuentes, arrastra <b>Cámaras</b> hasta abajo, debajo de tus cámaras.</li>`),
    h('button', { type: 'button', class: 'btn btn-sec', text: 'Revisar que funcione', onclick: revisarPaso1 }),
    h('p', { class: 'chico estado-paso', id: 'pEstado', text: pasoListo[1] ? '¡Listo! La cabina ya puede hablar con OBS. Presiona Siguiente.' : '' }));
  if (pasoListo[1]) $('pEstado').dataset.ok = 'si';
}

// 2. Tus cámaras
const PARECE_CAMARA = /c[aá]m|cam|iriun|webcam|video|captur|celular|ndi|droid|obs.?cam|vdo|elgato|usb/i;
async function traerFuentesPaso() {
  fuentesObs = { cargando: true };
  if (paso === 2) pintaPasos();
  try {
    const r = await pregunta('fuentes');
    const todas = [...new Set([...r.nombres, ...(r.todas || [])])].filter(n => n !== 'Cámaras');
    const ya = new Map(cam.fuentes.filter(f => f.obs).map(f => [f.obs, f]));
    fuentesObs = { escena: r.escena, enEscena: new Set(r.nombres), lista: todas.map(n => ({ obs: n, marcada: ya.size ? ya.has(n) : PARECE_CAMARA.test(n), nombre: ya.get(n)?.nombre || n })) };
  } catch (err) { fuentesObs = { error: err.message, lista: cam.fuentes.filter(f => f.obs).map(f => ({ obs: f.obs, marcada: true, nombre: f.nombre })) }; }
  if (paso === 2) pintaPasos();
}
function paso2(c) {
  c.append(h('h2', { text: '¿Cuáles son tus cámaras?' }));
  if (!fuentesObs || fuentesObs.cargando) { c.append(h('p', { class: 'ayuda', text: 'Preguntándole a OBS qué fuentes tienes…' })); return; }
  if (fuentesObs.error) c.append(h('p', { class: 'aviso-paso', text: 'No pude preguntarle a OBS (' + fuentesObs.error + '). Puedes regresar al paso 1, o escribir los nombres a mano, tal cual están en OBS.' }));
  else c.append(html('p', { class: 'ayuda' }, 'Marca las fuentes de OBS que son <b>cámaras</b>. A cada una ponle un nombre fácil para la cabina (por ejemplo: <i>Púlpito</i>, <i>General</i>).'));
  const lista = h('div', { class: 'lista-camaras' });
  const pinta = () => {
    lista.replaceChildren(...fuentesObs.lista.map(f => {
      const chk = h('input', { type: 'checkbox' }); chk.checked = f.marcada;
      chk.onchange = () => { f.marcada = chk.checked; pinta(); };
      const nom = h('input', { class: 'campo', value: f.nombre, maxlength: 30, 'aria-label': 'Nombre en la cabina', disabled: !f.marcada });
      nom.oninput = () => { f.nombre = nom.value; };
      const fuera = fuentesObs.enEscena && !fuentesObs.enEscena.has(f.obs);
      return h('div', { class: 'cam-opcion' + (f.marcada ? ' marcada' : '') },
        h('label', { class: 'fila' }, chk, h('span', {}, h('b', { text: f.obs }), fuera ? h('small', { text: 'Está en otra escena' }) : null)), nom);
    }));
    const fueraMarcadas = fuentesObs.enEscena ? fuentesObs.lista.filter(f => f.marcada && !fuentesObs.enEscena.has(f.obs)) : [];
    $('avisoEscena')?.remove();
    if (fueraMarcadas.length) lista.after(html('p', { class: 'aviso-paso', id: 'avisoEscena' },
      `Para acomodarlas juntas, todas tienen que estar en la escena al aire (<b>${esc(fuentesObs.escena)}</b>). En OBS, en esa escena: <b>+</b> → el tipo de tu cámara → <b>Agregar existente</b> → ${fueraMarcadas.map(f => '<b>' + esc(f.obs) + '</b>').join(', ')}. Es la misma cámara, no una copia.`));
  };
  c.append(lista); pinta();
  const mano = h('input', { class: 'campo', placeholder: 'Nombre exacto de la fuente en OBS' });
  c.append(h('div', { class: 'fila' }, mano, h('button', { type: 'button', class: 'btn btn-sec', text: 'Agregar', onclick: () => {
    const n = mano.value.trim(); if (!n) return;
    fuentesObs.lista.push({ obs: n, marcada: true, nombre: n }); mano.value = ''; pinta();
  } })));
  c.append(h('button', { type: 'button', class: 'btn btn-mini', text: 'Volver a preguntarle a OBS', onclick: traerFuentesPaso }));
}
function aplicarCamarasPaso() {
  const elegidas = (fuentesObs?.lista || []).filter(f => f.marcada);
  if (!elegidas.length) { toast('Marca al menos una cámara.', 'info'); return false; }
  const antes = new Map(cam.fuentes.map(f => [f.obs, f]));
  cam.fuentes = elegidas.slice(0, 8).map((f, i) => ({ id: antes.get(f.obs)?.id || nuevoId('c'), nombre: (f.nombre || f.obs).trim().slice(0, 30) || 'Cámara ' + (i + 1), obs: f.obs }));
  const ids = new Set(cam.fuentes.map(f => f.id));
  for (const a of cam.acomodos) for (const r of a.ranuras) if (!ids.has(r.fuente)) r.fuente = cam.fuentes[0].id;
  changed(); return true;
}

// 3. Cómo se ven
let elegidasPaso = null;
function paso3(c) {
  const n = cam.fuentes.length;
  elegidasPaso ??= new Set(cam.acomodos.map(a => a.plantilla).filter(Boolean));
  c.append(h('h2', { text: '¿Cómo quieres que se vean?' }),
    html('p', { class: 'ayuda' }, `Cada opción será <b>un botón en la cabina</b>. Elige todas las que quieras usar. Tienes ${n} ${n === 1 ? 'cámara' : 'cámaras'}, así que te enseño las que caben.`));
  const caben = Object.entries(PLANTILLAS).filter(([, p]) => Math.max(...p.ranuras.map(r => r[0])) < n);
  const g = h('div', { class: 'plantillas' });
  const pinta = () => g.replaceChildren(...caben.map(([id, p]) => h('button', { type: 'button', class: 'plantilla' + (elegidasPaso.has(id) ? ' elegida' : ''), 'aria-pressed': String(elegidasPaso.has(id)),
    onclick: () => { elegidasPaso.has(id) ? elegidasPaso.delete(id) : elegidasPaso.add(id); pinta(); } }, miniPlantilla(p), h('b', { text: p.nombre }), h('small', { text: p.hint }))));
  pinta(); c.append(g);
  const otros = cam.acomodos.filter(a => !a.plantilla);
  if (otros.length) c.append(h('p', { class: 'chico', text: `También tienes ${otros.length} hecho${otros.length > 1 ? 's' : ''} a mano (${otros.map(a => a.nombre).join(', ')}); se quedan.` }));
}
function aplicarPlantillasPaso() {
  if (!elegidasPaso?.size && !cam.acomodos.some(a => !a.plantilla)) { toast('Elige al menos una.', 'info'); return false; }
  cam.acomodos = cam.acomodos.filter(a => !a.plantilla || elegidasPaso.has(a.plantilla));
  for (const id of elegidasPaso) if (!cam.acomodos.some(a => a.plantilla === id)) cam.acomodos.push(desdePlantilla(id, cam));
  cam.fuentes = cam.fuentes.slice(0, 8);
  actual = 0; sel = 0; changed(); return true;
}

// 4. Ajustar
function paso4(c) {
  const a = ac();
  c.append(h('h2', { text: 'Ajusta cada uno' }));
  if (!a) { c.append(h('p', { class: 'ayuda', text: 'Primero elige en el paso 3 cómo quieres que se vean.' })); return; }
  c.append(h('div', { class: 'fila envuelve' }, ...cam.acomodos.map((x, i) => h('button', { type: 'button', class: 'chip' + (i === actual ? ' activo' : ''), text: x.nombre, onclick: () => { actual = i; sel = 0; todo(); } }))),
    html('p', { class: 'ayuda' }, 'En el cuadro grande, <b>arrastra</b> cada cámara para moverla y <b>jala el círculo dorado</b> para hacerla más grande o más chica. Toca una cámara para ajustarla aquí abajo.'));
  const r = a.ranuras[sel];
  if (r) {
    const cual = h('select', { class: 'campo' }, ...cam.fuentes.map(f => { const o = new Option(f.nombre, f.id); o.selected = f.id === r.fuente; return o; }));
    cual.onchange = () => { r.fuente = cual.value; changed(); };
    const rango = (k, min, max, step, txt) => { const i = h('input', { type: 'range', min, max, step, value: r[k] }); i.oninput = () => { r[k] = Number(i.value); changed(); }; return h('label', { class: 'etiqueta' }, txt, i); };
    c.append(h('div', { class: 'paso-caja' }, h('label', { class: 'etiqueta' }, `Cámara ${sel + 1}: ¿cuál va aquí?`, cual),
      rango('zoom', 1, 4, 0.05, 'Acercar'), rango('fx', 0, 1, 0.01, 'Mover la imagen a los lados'), rango('fy', 0, 1, 0.01, 'Mover la imagen arriba o abajo')));
  }
  const chips = (titulo, valor, ops, alElegir) => h('div', {}, h('span', { class: 'etiqueta', text: titulo }), h('div', { class: 'fila envuelve' },
    ...ops.map(([v, t]) => h('button', { type: 'button', class: 'chip' + (valor === v ? ' activo' : ''), text: t, onclick: () => alElegir(v) }))));
  c.append(chips('Marco', a.marco.tipo, [['ninguno', 'Sin marco'], ['linea', 'Una línea'], ['imagen', 'Mi propia imagen']], v => {
    if (v === 'imagen') return $('marcoFile').click();
    a.marco.tipo = v; changed(); pintaPasos();
  }));
  if (a.marco.tipo === 'linea') { const col = h('input', { type: 'color', class: 'campo', value: a.marco.color }); col.oninput = () => { a.marco.color = col.value; changed(); }; c.append(h('label', { class: 'etiqueta' }, 'Color de la línea', col)); }
  c.append(chips('Lo de atrás (fondo)', a.fondo.tipo, [['ninguno', 'Nada'], ['color', 'Un color'], ['imagen', 'Mi propia imagen']], v => {
    if (v === 'imagen') return $('fondoFile').click();
    a.fondo.tipo = v; changed(); pintaPasos();
  }));
  if (a.fondo.tipo === 'color') { const col = h('input', { type: 'color', class: 'campo', value: a.fondo.color }); col.oninput = () => { a.fondo.color = col.value; changed(); }; c.append(h('label', { class: 'etiqueta' }, 'Color del fondo', col)); }
  c.append(h('div', { class: 'paso-caja' }, html('p', { class: 'chico' }, '<b>Probar en OBS</b> mueve tus cámaras de verdad para que veas cómo queda. Hazlo cuando <b>no</b> estén transmitiendo.'),
    h('button', { type: 'button', class: 'btn btn-oro', 'data-icon': 'play', 'data-icon-size': 15, text: 'Probar en OBS', onclick: () => $('probar').click() }),
    h('p', { class: 'chico', id: 'pProbar', text: $('probarMsg').textContent })));
}
new MutationObserver(() => { const p = $('pProbar'); if (p) p.textContent = $('probarMsg').textContent; }).observe($('probarMsg'), { childList: true, characterData: true, subtree: true });

// 5. Guardar
function paso5(c) {
  c.append(h('h2', { text: 'Guarda y listo' }), h('p', { class: 'ayuda', text: 'Estos serán los botones de la fila Cámaras en la cabina. Puedes cambiarles el nombre:' }));
  cam.acomodos.forEach(a => { const i = h('input', { class: 'campo', value: a.nombre, maxlength: 40 }); i.oninput = () => { a.nombre = i.value.slice(0, 40) || 'Acomodo'; changed(); }; c.append(i); });
  const listo = h('div', { class: 'paso-caja', hidden: JSON.stringify(cam) !== savedJson || !cam.acomodos.length });
  listo.append(html('p', {}, `<b>¡Listo!</b> En la cabina, abajo del video, está la fila <b>Cámaras</b> con: ${cam.acomodos.map(a => '<b>' + esc(a.nombre) + '</b>').join(', ')}. Un clic y OBS acomoda las cámaras.`),
    h('a', { class: 'btn btn-sec', href: withDemo('/control', { sala: qs.get('sala') }), text: 'Ir a la cabina' }));
  c.append(h('button', { type: 'button', class: 'btn btn-primario btn-bloque', text: 'Guardar', disabled: readOnly || JSON.stringify(cam) === savedJson,
    onclick: async () => { await $('btnSave').onclick(); pintaPasos(); } }), listo,
    html('p', { class: 'chico' }, '¿Quieres algo más fino (números exactos, marcos con esquinas, guía de encuadre)? Cámbiate arriba a <b>Completo</b>.'));
}

// ---------- Todo junto ----------
function todo() {
  if (vista === 'acomodo' && !ac()) vista = cam.acomodos.length ? 'acomodo' : 'fuentes';
  actual = Math.min(actual, Math.max(0, cam.acomodos.length - 1));
  const pasos = modo === 'pasos';
  $('pAcomodo').hidden = pasos || vista !== 'acomodo';
  $('pFuentes').hidden = pasos || vista !== 'fuentes';
  $('pConexion').hidden = pasos || vista !== 'conexion';
  $('pPasos').hidden = !pasos;
  $('pasosNav').hidden = !pasos;
  $('camHint').hidden = vista !== 'acomodo';
  box.classList.toggle('con-ejemplos', vista === 'acomodo');
  pintaMenu();
  if (vista === 'acomodo') pintaAcomodo();
  if (vista === 'fuentes') pintaFuentes();
  if (vista === 'conexion') pintaConexion();
  if (pasos) pintaPasos();
  dibuja();
}
function changed() {
  dibuja();
  if (readOnly) return;
  const dirty = JSON.stringify(cam) !== savedJson;
  $('saveBar').classList.toggle('cambios', dirty);
  $('saveMsg').textContent = dirty ? 'Tienes cambios sin guardar' : 'Sin cambios';
  $('btnSave').disabled = !dirty;
  $('btnDiscard').disabled = !dirty;
}
$('btnSave').onclick = async () => {
  const btn = $('btnSave');
  btn.disabled = true; btn.textContent = 'Guardando…';
  try {
    // Se guarda sobre el diseño más nuevo, cambiando solo las cámaras (los letreros no se tocan).
    const fresco = (await loadRoom(room))?.design || {};
    const prueba = normalizar(fresco.camaras).prueba;
    const nuevo = { ...fresco, camaras: { ...clone(cam), prueba } };
    await saveDesign(room, nuevo);
    disenoGuardado = nuevo;
    savedJson = JSON.stringify(cam);
    toast('Listo. La cabina ya tiene los acomodos.', 'ok');
  } catch (err) { toast('No se guardó: ' + err.message); }
  btn.textContent = 'Guardar cambios';
  changed();
};
$('btnDiscard').onclick = () => { cam = normalizar(JSON.parse(savedJson)); sel = 0; todo(); changed(); };
addEventListener('beforeunload', e => { if (JSON.stringify(cam) !== savedJson) { e.preventDefault(); e.returnValue = ''; } });
document.addEventListener('click', async e => {
  const link = e.target.closest('a[href]');
  if (!link || link.target === '_blank' || JSON.stringify(cam) === savedJson) return;
  e.preventDefault();
  if (await modal({ title: 'Tienes cambios sin guardar', text: 'Si te vas ahora, se pierden los cambios de las cámaras.', ok: 'Salir sin guardar', cancel: 'Quedarme', danger: true })) {
    savedJson = JSON.stringify(cam); location.href = link.href;
  }
}, true);

// ---------- Turno (el mismo de Diseño: una sola persona edita a la vez) ----------
function setReadOnly(on, st = {}) {
  readOnly = on;
  document.body.classList.toggle('solo-lectura', on);
  $('turnoBar').hidden = !on;
  if (on) {
    $('turnoTxt').textContent = st.checking ? 'Revisando si alguien más está editando el diseño…'
      : `${st.holder?.name || 'Otra persona'} está editando el diseño. Puedes ver cómo va, pero no mover nada hasta que termine.`;
    $('turnoTomar').hidden = !!st.checking;
  }
  $('saveBar').hidden = on;
  todo();
}
async function recargar() {
  try { const r = await loadRoom(room); disenoGuardado = r?.design || {}; cam = normalizar(disenoGuardado.camaras); savedJson = JSON.stringify(cam); } catch {}
  dibujaLetreros(); todo(); changed();
}
function aplicarRemoto(d) { disenoGuardado = d || {}; dibujaLetreros(); if (readOnly) { cam = normalizar(disenoGuardado.camaras); savedJson = JSON.stringify(cam); todo(); } }

(async () => {
  const session = await requireSession();
  mountNav('diseno');
  sb = await supa();
  userId = session.user.id;
  let sinPapel = false;
  try {
    const r = await loadRoom(room);
    if (!r) { toast('Esa sala no existe. Elige una desde Salas.'); return; }
    { const eq = await miEquipo(r.team_id).catch(() => null); sinPapel = !!eq && !puede(eq, 'diseno'); }
    if ($('navSala')) $('navSala').textContent = r.name || '';
    disenoGuardado = r.design || {};
    cam = normalizar(disenoGuardado.camaras);
    savedJson = JSON.stringify(cam);
    const lugar = r.state?.settings?.location;
    if (lugar) LETREROS.ubicacion.sample = ['Transmitiendo desde', lugar];
  } catch (err) { toast(err.message); }
  vista = cam.acomodos.length ? 'acomodo' : 'fuentes';
  fit(); dibujaLetreros(); verModo(modo); changed();
  try { if (qs.get('sala') && localStorage.getItem(OBS_KEY) === '1') fondoObs(true); } catch {}
  subscribe(room, () => {}, aplicarRemoto);
  if (sinPapel) {
    setReadOnly(true);
    $('turnoTxt').textContent = 'Solo puedes ver las cámaras: tu papel no te deja cambiarlas. Si lo necesitas, pídele a un administrador el papel Diseño (en Equipo).';
    $('turnoTomar').hidden = true;
    return;
  }
  const meta = session.user.user_metadata || {};
  let first = true, tenia = false;
  setReadOnly(true, { checking: true });
  const turno = createTurno('diseno-' + room, { id: session.user.id, name: demo ? 'Otra pestaña' : (meta.name || session.user.email || 'Alguien') }, async st => {
    const eraPrimera = first; first = false;
    if (st.mine) {
      const estaba = readOnly; setReadOnly(false, st);
      if (estaba && !eraPrimera) { await recargar(); toast('Ya es tu turno: puedes editar.', 'ok'); }
      if (eraPrimera && !cam.acomodos.length && modo === 'experto') elegirPlantilla();
      tenia = true;
    } else {
      const perdio = tenia && !readOnly;
      setReadOnly(true, st);
      if (perdio) { await modal({ title: 'Alguien más tomó el diseño', text: `${st.holder?.name || 'Otra persona'} está editando ahora. Lo que no guardaste se descartó.`, ok: 'Entendido', cancel: null }); await recargar(); }
    }
  });
  $('turnoTomar').onclick = async () => {
    if (await modal({ title: 'Entrar de todos modos', text: 'Úsalo solo si la otra persona ya no está editando (por ejemplo, dejó la página abierta). Lo que no haya guardado se perderá.', ok: 'Sí, entrar', danger: true })) turno.take();
  };
  addEventListener('pagehide', () => turno.release());
})();
