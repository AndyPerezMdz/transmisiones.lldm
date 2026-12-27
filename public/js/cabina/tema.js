// Tema del culto: subtema y puntos. La voz propone los puntos (puntos.js), la cita pregunta de qué punto es
// y el letrero del tema sale solo cuando se pide.
import { icon } from '../icons.js';
import { detectarPuntos, juntarPropuesta, propuestaVacia, puntosDePropuesta } from '../puntos.js';
import { $, modal, toast } from '../ui.js';
import { el, g, state } from './nucleo.js';
import { marcarPunto } from './registro.js';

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
  if (!x) { g.hideLetrero('subtema'); return false; }
  g.showLetrero('subtema', x[0], x[1], { punto: x[2] || 0 });
  return true;
}
export function mostrarTema() {
  if (!state.theme) return;
  g.showLetrero('tema', 'Tema', state.theme);
}
// Cambió el tema, el subtema o el punto: se actualiza lo que YA está al aire.
// Marcar un punto nunca saca nada nuevo a la pantalla.
function refrescarLetreroTema() {
  if (g.ltOn('tema')) { if (state.theme) g.showLetrero('tema', 'Tema', state.theme); else g.hideLetrero('tema'); }
  if (g.ltOn('subtema')) showSubtema();
}
function setPunto(i, { label } = {}) {
  state.tema.punto = i;
  if (label) marcarPunto(label, i);
  refrescarLetreroTema();
  g.commit();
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
  if (!g.ltOn('subtema')) return g.ltOn('tema') ? 'tema' : 'nada';
  if (g.ltOn('tema')) return 'tema-sub';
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
export function confirmarTema(texto, que = 'el tema') {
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
  if (modo === 'nada') { g.hideLetrero('tema'); g.hideLetrero('subtema'); return g.commit(); }
  if (modo === modoTema()) return;
  const falta = faltaParaModo(modo);
  if (falta) { toast(falta, 'info'); g.setTab('tema'); return; }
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
  if (m.tema) g.showLetrero('tema', 'Tema', state.theme); else g.hideLetrero('tema');
  if (m.ver) { state.tema.ver = m.ver; showSubtema(); } else g.hideLetrero('subtema');
  g.commit();
}
for (const b of $('temaModo').children) b.onclick = () => setModoTema(b.dataset.modo);

export function pintaTema(forzar = false) {
  const t = state.tema;
  if (forzar || document.activeElement !== $('theme')) $('theme').value = state.theme || '';
  if (forzar || document.activeElement !== $('subtema')) $('subtema').value = t.subtema || '';
  // La lista no se redibuja mientras escribes en un punto (no pierdes el cursor); solo se mueve la marca.
  const lista = $('puntosLista');
  if (forzar || !lista.contains(document.activeElement) || lista.children.length !== t.puntos.length) lista.replaceChildren(...t.puntos.map(filaPunto));
  [...lista.children].forEach((li, i) => { li.classList.toggle('actual', i === t.punto); li.querySelector('.punto-sel').setAttribute('aria-pressed', String(i === t.punto)); });
  // En pantalla
  const modo = modoTema();
  for (const b of $('temaModo').children) {
    const m = b.dataset.modo;
    b.classList.toggle('activo', m === modo); b.setAttribute('aria-checked', String(m === modo));
    // No se deshabilita: si falta algo, al picarle te dice qué (y en el punto te deja escogerlo).
    b.classList.toggle('falta', m !== 'nada' && m !== modo && !!faltaParaModo(m));
  }
  const tema = g.ltOn('tema'), sub = g.ltOn('subtema') ? leerSubtema(textoSubtema()) : null;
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
  temaTimer = setTimeout(() => { refrescarLetreroTema(); g.commit(); }, redibujar ? 0 : 450);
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
  g.hideLetrero('tema'); g.hideLetrero('subtema');
  pintaTema(true); g.commit();
  $('theme').focus();
};

// Pregunta discreta: no tapa nada, se va sola y propone el punto en el que iban.
let preguntaTimer;
export function preguntarPunto({ label = '', cambio = null } = {}) {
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
export function oirPuntos(text) {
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
      if (g.ltOn('tema') || g.ltOn('subtema')) refrescarLetreroTema();
      g.commit();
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
  g.pintaPlegar();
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
  if (g.ltOn('tema') || g.ltOn('subtema')) refrescarLetreroTema();
  g.commit(); toast('Listo: subtema y puntos del tema actualizados.', 'ok');
};
$('propDescartar').onclick = () => { propuesta = null; pintaPropuesta(); };
