// "Vidrio líquido" para todo lo que se toca: al apretar, el botón crece y brilla desde el dedo;
// al soltar, rebota como gota. Encima de los botones, un brillo sigue al mouse.
// Se carga una vez desde ui.js (todas las páginas de la app). Sin animaciones si la persona las apagó.
const TOCABLE = 'button, a.btn, label.btn, [role=button], [role=tab], [role=radio], [role=menuitem], .chip, .partes li, .orden-pasos .paso, summary, label.opcion, .estilo, .plantilla, .tab, .cam-opcion label';
const BRILLO = '.btn, .chip, .nav-boton, .menu-boton';
const NO = '.tirador, [data-sin-gota], .lienzo-stage *, #stage *, input[type=range]';
const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function tocable(t) {
  const el = t?.closest?.(TOCABLE);
  if (!el || el.matches(NO) || el.closest('[data-sin-gota]') || el.disabled || el.getAttribute('aria-disabled') === 'true') return null;
  return el;
}
// Qué tanto se deforma: los botones chicos más, las tarjetas grandes casi nada.
function amplitud(el, r) { el.style.setProperty('--amp', Math.min(0.07, Math.max(0.012, 9 / Math.max(r.width, r.height, 1))).toFixed(3)); }

function luz(el, x, y, r) {
  const cs = getComputedStyle(el);
  const estatico = cs.position === 'static';
  if (estatico) el.style.position = 'relative';
  const caja = document.createElement('span');
  caja.className = 'gota-caja'; caja.setAttribute('aria-hidden', 'true');
  const d = Math.hypot(Math.max(x - r.left, r.right - x), Math.max(y - r.top, r.bottom - y)) * 2;
  const g = document.createElement('span');
  g.className = 'gota-luz';
  g.style.cssText = `left:${x - r.left}px;top:${y - r.top}px;width:${d}px;height:${d}px`;
  caja.append(g); el.append(caja);
  setTimeout(() => { caja.remove(); if (estatico && !el.querySelector('.gota-caja')) el.style.position = ''; }, 700);
}
function soltar(el) {
  el.classList.remove('apretado', 'gota');
  void el.offsetWidth; // reinicia la animación si se aprieta muy seguido
  el.classList.add('gota');
}

let apretado = null;
addEventListener('pointerdown', e => {
  if (e.button > 0 || quieto()) return;
  const el = tocable(e.target); if (!el) return;
  const r = el.getBoundingClientRect();
  amplitud(el, r);
  el.classList.remove('gota');
  el.classList.add('apretado');
  apretado = el;
  luz(el, e.clientX, e.clientY, r);
}, { capture: true, passive: true });
// Si lo jalas sin soltar, el botón se estira hacia el dedo (como goma) y al soltar regresa rebotando.
// En los grupos con burbuja no: ahí la que se mueve es la burbuja (burbuja.js).
let x0 = 0, y0 = 0;
addEventListener('pointerdown', e => { x0 = e.clientX; y0 = e.clientY; }, { capture: true, passive: true });
addEventListener('pointermove', e => {
  const el = apretado; if (!el || el.closest('.con-burbuja') || quieto()) return;
  const r = el.getBoundingClientRect(), dx = e.clientX - x0, dy = e.clientY - y0;
  const jalon = (v, tam) => Math.sign(v) * Math.min(1, Math.abs(v) / (tam * 1.5)); // de -1 a 1, se va frenando
  const jx = jalon(dx, Math.max(r.width, 40)), jy = jalon(dy, Math.max(r.height, 30));
  const amp = parseFloat(el.style.getPropertyValue('--amp')) || 0.04;
  el.classList.add('jalando');
  el.style.translate = `${(jx * Math.min(18, r.width * 0.12)).toFixed(1)}px ${(jy * Math.min(12, r.height * 0.25)).toFixed(1)}px`;
  el.style.scale = `${(1 + amp + Math.abs(jx) * 0.12 - Math.abs(jy) * 0.04).toFixed(3)} ${(1 + amp + Math.abs(jy) * 0.12 - Math.abs(jx) * 0.04).toFixed(3)}`;
}, { passive: true });
const fin = () => { if (apretado) { apretado.classList.remove('jalando'); apretado.style.translate = ''; apretado.style.scale = ''; soltar(apretado); apretado = null; } };
addEventListener('pointerup', fin, { capture: true, passive: true });
addEventListener('pointercancel', fin, { capture: true, passive: true });
addEventListener('animationend', e => { if (e.animationName === 'gota') e.target.classList.remove('gota'); }, true);
// Con el teclado (Enter o espacio) también rebota.
addEventListener('keydown', e => {
  if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat || quieto()) return;
  const el = tocable(document.activeElement); if (!el || el !== document.activeElement) return;
  amplitud(el, el.getBoundingClientRect()); soltar(el);
}, true);

// El brillo sigue al mouse (solo en computadora).
let pend = null, pintando = false;
addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse') return;
  pend = e;
  if (pintando) return;
  pintando = true;
  requestAnimationFrame(() => {
    pintando = false;
    const ev = pend; pend = null;
    const el = ev?.target?.closest?.(BRILLO); if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--gx', (ev.clientX - r.left).toFixed(0) + 'px');
    el.style.setProperty('--gy', (ev.clientY - r.top).toFixed(0) + 'px');
  });
}, { passive: true });
