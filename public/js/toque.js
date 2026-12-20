// Animación al tocar cualquier botón: al apretar se hunde un poquito y sale una onda suave desde el dedo;
// al soltar regresa con un rebote de resorte. Los botones se ven igual que siempre: solo cambia cómo responden.
// Se carga una vez desde ui.js (todas las páginas de la app). Sin animaciones si la persona las apagó.
const TOCABLE = 'button, a.btn, label.btn, [role=button], [role=tab], [role=radio], [role=menuitem], .chip, .partes li, .orden-pasos .paso, summary, label.opcion, .estilo, .plantilla, .tab, .cam-opcion label';
const NO = '.tirador, [data-sin-gota], .lienzo-stage *, #stage *, input[type=range]';
const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function tocable(t) {
  const el = t?.closest?.(TOCABLE);
  if (!el || el.matches(NO) || el.closest('[data-sin-gota]') || el.disabled || el.getAttribute('aria-disabled') === 'true') return null;
  return el;
}
// Qué tanto se hunde: los botones chicos más, las tarjetas grandes casi nada.
function amplitud(el, r) { el.style.setProperty('--amp', Math.min(0.06, Math.max(0.01, 7 / Math.max(r.width, r.height, 1))).toFixed(3)); }

function onda(el, x, y, r) {
  const estatico = getComputedStyle(el).position === 'static';
  if (estatico) el.style.position = 'relative';
  const caja = document.createElement('span');
  caja.className = 'toque-caja'; caja.setAttribute('aria-hidden', 'true');
  const d = Math.hypot(Math.max(x - r.left, r.right - x), Math.max(y - r.top, r.bottom - y)) * 2;
  const o = document.createElement('span');
  o.className = 'toque-onda';
  o.style.cssText = `left:${x - r.left}px;top:${y - r.top}px;width:${d}px;height:${d}px`;
  caja.append(o); el.append(caja);
  setTimeout(() => { caja.remove(); if (estatico && !el.querySelector('.toque-caja')) el.style.position = ''; }, 650);
}
function soltar(el) {
  el.classList.remove('apretado', 'suelto');
  void el.offsetWidth; // reinicia la animación si se aprieta muy seguido
  el.classList.add('suelto');
}

let apretado = null;
addEventListener('pointerdown', e => {
  if (e.button > 0 || quieto()) return;
  const el = tocable(e.target); if (!el) return;
  const r = el.getBoundingClientRect();
  amplitud(el, r);
  el.classList.remove('suelto');
  el.classList.add('apretado');
  apretado = el;
  onda(el, e.clientX, e.clientY, r);
}, { capture: true, passive: true });
const fin = () => { if (apretado) { soltar(apretado); apretado = null; } };
addEventListener('pointerup', fin, { capture: true, passive: true });
addEventListener('pointercancel', fin, { capture: true, passive: true });
addEventListener('animationend', e => { if (e.animationName === 'suelto') e.target.classList.remove('suelto'); }, true);
// Con el teclado (Enter o espacio) también responde.
addEventListener('keydown', e => {
  if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat || quieto()) return;
  const el = tocable(document.activeElement); if (!el || el !== document.activeElement) return;
  amplitud(el, el.getBoundingClientRect()); soltar(el);
}, true);
