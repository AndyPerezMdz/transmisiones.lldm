// Burbuja de vidrio (como el "Liquid Glass" de Apple) para los grupos de botones donde se elige uno:
// pestañas, segmentos, modos del tema, acomodos de cámara, menús de la izquierda…
// - Una sola burbuja por grupo: cuando cambia lo elegido, se desliza al nuevo botón y se estira en el camino
//   (la orilla de adelante corre más que la de atrás, como una gota).
// - Si aprietas y arrastras sobre el grupo, la burbuja se levanta y sigue al dedo o al mouse;
//   al soltar, elige el botón donde quedó.
// La cargan todas las páginas (ui.js). Lo elegido se sigue marcando igual (.activo, aria-checked):
// la burbuja solo lo dibuja.
const GRUPOS = [
  { sel: '.segmento, .segmento-tema', items: ':scope > button', activo: '.activo, [aria-checked="true"]' },
  { sel: '.modo-tema', items: ':scope > button', activo: '.activo' },
  { sel: '.cam-botones', items: ':scope > button', activo: '[aria-checked="true"]' },
  { sel: '.tabs', items: ':scope > button', activo: '.activo' },
  { sel: '.col-tabs', items: ':scope > .tab', activo: '.activo' },
  { sel: '.subtabs', items: ':scope > button', activo: '.activo' },
  { sel: '.menu-diseno', items: ':scope > button, :scope > a.menu-item-link', activo: '.activo' },
  { sel: '.nav-links', items: ':scope > a', activo: '.activo' },
  { sel: '.pasos-cam', items: ':scope > li > button', activo: '.activo > button' }
];
const SELECTOR = GRUPOS.map(g => g.sel).join(', ');
const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const datos = new WeakMap(); // grupo → { b (elemento), conf, pos: {l,t,r,b}, vel, meta, arrastre }

function conf(g) { return GRUPOS.find(x => g.matches(x.sel)); }
const visible = el => el && el.offsetParent !== null && el.offsetWidth > 0;
function items(g, c) { return [...g.querySelectorAll(c.items)].filter(visible); }
function activoDe(g, c) {
  const a = g.querySelector(c.activo);
  const el = a && (a.matches(c.items) ? a : a.closest('li')?.querySelector('button') || a);
  return visible(el) ? el : null;
}
// Rectángulo del botón dentro del grupo (en px del grupo, aunque el grupo se desplace).
function rect(g, el) {
  const rg = g.getBoundingClientRect(), r = el.getBoundingClientRect();
  const x = r.left - rg.left + g.scrollLeft - g.clientLeft, y = r.top - rg.top + g.scrollTop - g.clientTop;
  return { l: x, t: y, r: x + r.width, b: y + r.height };
}

function preparar(g) {
  let d = datos.get(g);
  if (!d) {
    const c = conf(g); if (!c) return null;
    d = { c, pos: null, vel: { l: 0, t: 0, r: 0, b: 0 }, meta: null, k: { l: 300, t: 300, r: 300, b: 300 }, corriendo: false };
    datos.set(g, d);
  }
  // La burbuja es el ::before del grupo (no un hijo más: así nadie que recorra los botones se la topa).
  // Aquí solo se le pasan su lugar y tamaño en variables de CSS.
  d.b = g;
  if (!g.classList.contains('con-burbuja')) {
    if (getComputedStyle(g).position === 'static') g.style.position = 'relative';
    g.classList.add('con-burbuja');
  }
  return d;
}

// ---------- Resortes: cada orilla es un resorte; la de adelante es más rápida, así se estira ----------
function apuntar(g, d, meta, { brincar = false } = {}) {
  if (!meta) { g.classList.add('burbuja-apagada'); d.meta = null; return; }
  g.classList.remove('burbuja-apagada');
  if (!d.pos || brincar || quieto()) {
    d.pos = { ...meta }; d.vel = { l: 0, t: 0, r: 0, b: 0 }; d.meta = meta; pintar(d); return;
  }
  const rapido = 520, lento = 190;
  const derecha = meta.l > d.pos.l + 1, izquierda = meta.l < d.pos.l - 1;
  const abajo = meta.t > d.pos.t + 1, arriba = meta.t < d.pos.t - 1;
  d.k = { r: derecha ? rapido : izquierda ? lento : 320, l: izquierda ? rapido : derecha ? lento : 320,
          b: abajo ? rapido : arriba ? lento : 320, t: arriba ? rapido : abajo ? lento : 320 };
  d.meta = meta;
  if (!d.corriendo) { d.corriendo = true; d.ultimo = performance.now(); requestAnimationFrame(t => paso(g, d, t)); }
}
function paso(g, d, ahora) {
  const dt = Math.min(0.032, (ahora - d.ultimo) / 1000); d.ultimo = ahora;
  let quieta = true;
  for (const k of ['l', 't', 'r', 'b']) {
    const rigidez = d.k[k], amort = 2 * Math.sqrt(rigidez) * 0.62; // un poco de rebote
    const a = rigidez * (d.meta[k] - d.pos[k]) - amort * d.vel[k];
    d.vel[k] += a * dt; d.pos[k] += d.vel[k] * dt;
    if (Math.abs(d.meta[k] - d.pos[k]) > 0.3 || Math.abs(d.vel[k]) > 3) quieta = false;
  }
  if (quieta) { d.pos = { ...d.meta }; d.vel = { l: 0, t: 0, r: 0, b: 0 }; d.corriendo = false; }
  pintar(d);
  if (!quieta) requestAnimationFrame(t => paso(g, d, t));
}
function pintar(d) {
  const { l, t, r, b } = d.pos;
  const w = Math.max(4, r - l), h = Math.max(4, b - t);
  const st = d.b.style;
  st.setProperty('--bx', l.toFixed(2) + 'px'); st.setProperty('--by', t.toFixed(2) + 'px');
  st.setProperty('--bw', w.toFixed(2) + 'px'); st.setProperty('--bh', h.toFixed(2) + 'px');
}

// Dónde debe estar la burbuja según lo elegido (un poquito más chica que el botón, como en iOS).
function metaDe(g, d) {
  const a = activoDe(g, d.c);
  if (!a) return null;
  const r = rect(g, a), m = d.c.sel.includes('nav-links') || d.c.sel.includes('menu-diseno') ? 0 : 2;
  const radio = parseFloat(getComputedStyle(a).borderTopLeftRadius) || 0;
  d.b.style.setProperty('--br', (radio ? Math.max(4, radio - m) : Math.min(10, (r.b - r.t) / 2)) + 'px');
  d.b.dataset.burbujaDe = a.dataset.modo || a.dataset.tab || '';
  return { l: r.l + m, t: r.t + m, r: r.r - m, b: r.b - m };
}

function actualizar({ brincar = false } = {}) {
  for (const g of document.querySelectorAll(SELECTOR)) {
    if (!visible(g)) continue;
    const d = preparar(g); if (!d || d.arrastre) continue;
    const meta = metaDe(g, d);
    if (meta && d.meta && ['l', 't', 'r', 'b'].every(k => Math.abs(meta[k] - d.meta[k]) < 0.5) && !brincar) continue;
    apuntar(g, d, meta, { brincar });
  }
}

// ---------- Arrastrar: la burbuja sigue al dedo y elige al soltar ----------
let arr = null;
addEventListener('pointerdown', e => {
  if (e.button > 0) return;
  const g = e.target.closest?.(SELECTOR); if (!g) return;
  const d = datos.get(g); if (!d) return;
  const it = e.target.closest(d.c.items.replaceAll(':scope > ', '').replaceAll(':scope >', ''));
  if (!it || !g.contains(it) || it.disabled) return;
  arr = { g, d, x0: e.clientX, y0: e.clientY, desde: it, movio: false, id: e.pointerId };
}, true);
addEventListener('pointermove', e => {
  if (!arr || e.pointerId !== arr.id) return;
  const { g, d } = arr;
  if (!arr.movio && Math.hypot(e.clientX - arr.x0, e.clientY - arr.y0) < 8) return;
  if (!arr.movio) { arr.movio = true; d.arrastre = true; g.classList.add('burbuja-levantada'); try { g.setPointerCapture?.(e.pointerId); } catch {} }
  const rg = g.getBoundingClientRect();
  const x = e.clientX - rg.left + g.scrollLeft, y = e.clientY - rg.top + g.scrollTop;
  const bajo = cercano(g, d, e.clientX, e.clientY);
  if (!bajo) return;
  const r = rect(g, bajo), w = r.r - r.l, h = r.b - r.t;
  // Centrada en el dedo, del tamaño del botón de abajo, sin salirse del grupo.
  const l = Math.max(0, Math.min(g.scrollWidth - w, x - w / 2)), t = Math.max(0, Math.min(g.scrollHeight - h, y - h / 2));
  apuntar(g, d, { l, t, r: l + w, b: t + h });
  arr.sobre = bajo;
}, { passive: true });
function cercano(g, d, x, y) {
  let mejor = null, dist = Infinity;
  for (const it of items(g, d.c)) {
    if (it.disabled) continue;
    const r = it.getBoundingClientRect();
    const dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom);
    const dd = dx * dx + dy * dy;
    if (dd < dist) { dist = dd; mejor = it; }
  }
  return mejor;
}
function soltar(e, cancelado) {
  if (!arr || (e && e.pointerId !== arr.id)) return;
  const { d, movio, sobre, desde } = arr; arr = null;
  if (!movio) return;
  d.arrastre = false; d.b.classList.remove('burbuja-levantada');
  // Al arrastrar, el navegador no da clic: se elige aquí el botón donde quedó la burbuja.
  if (!cancelado && sobre) { if (sobre !== desde || !sobre.matches(d.c.activo)) sobre.click(); }
  requestAnimationFrame(() => actualizar());
}
addEventListener('pointerup', e => soltar(e, false), true);
addEventListener('pointercancel', e => soltar(e, true), true);
// Si se arrastró, el clic que manda el navegador al soltar (en el grupo) no debe hacer nada más.
addEventListener('click', e => { if (e.target.matches?.('.con-burbuja') && e.detail) e.stopPropagation(); }, true);

// ---------- Vigilar cambios ----------
let pendiente = false;
const pedir = () => { if (!pendiente) { pendiente = true; requestAnimationFrame(() => { pendiente = false; actualizar(); }); } };
new MutationObserver(pedir).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-checked', 'aria-selected', 'hidden'] });
addEventListener('resize', () => actualizar({ brincar: true }));
document.fonts?.ready.then(() => actualizar({ brincar: true }));
addEventListener('load', () => actualizar({ brincar: true }));
setTimeout(() => actualizar({ brincar: true }), 50);
