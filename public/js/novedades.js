// Novedades: al entrar después de una actualización, aparece qué es lo nuevo y dónde está.
// La lista está en js/novedades-lista.js; el número, en js/version.js.
import { VERSION } from './version.js';
import { NOVEDADES } from './novedades-lista.js';
import { el, withDemo } from './ui.js';
import { qs } from './db.js';
import { icon } from './icons.js';


const KEY = 'cabina-novedades-vista';
const comparar = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
const leer = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const marcar = () => { try { localStorage.setItem(KEY, VERSION); } catch {} };

function bloque(v) {
  const sala = qs.get('sala');
  return el('section', { class: 'nov-version' },
    el('div', { class: 'nov-cab' }, el('b', { text: v.titulo }), el('span', { class: 'chico', text: `Versión ${v.version} · ${new Date(v.fecha + 'T12:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })}` })),
    el('ul', { class: 'nov-lista' }, ...v.items.map(it => el('li', {},
      icon(it.icono || 'ok', { size: 18 }),
      el('div', {}, el('b', { text: it.titulo }), el('p', { text: it.texto }),
        el('div', { class: 'nov-donde' }, it.donde ? el('span', { class: 'chico', text: 'Dónde: ' + it.donde }) : null,
          it.ir ? el('a', { class: 'btn btn-mini', href: withDemo(it.ir, { sala }), text: 'Llévame' }) : null))))));
}

// todas: enseña todo el historial (desde el menú). Si no, solo lo nuevo desde la última vez.
export { NOVEDADES };
export function mostrarNovedades({ todas = false } = {}) {
  const vista = leer();
  const nuevas = todas ? NOVEDADES : NOVEDADES.filter(v => !vista || comparar(v.version, vista) > 0).slice(0, vista ? 99 : 2);
  if (!nuevas.length) return;
  const resto = NOVEDADES.filter(v => !nuevas.includes(v));
  const otras = el('div', { class: 'nov-otras', hidden: true }, ...resto.map(bloque));
  const verMas = resto.length ? el('button', { type: 'button', class: 'btn btn-mini', text: 'Ver las novedades anteriores', onclick: () => { otras.hidden = false; verMas.remove(); } }) : null;
  const dlg = el('dialog', { class: 'novedades', 'data-manual': 'novedades' }, el('div', { class: 'dialogo' },
    el('h2', { class: 'titulo', text: todas ? 'Novedades' : 'Lo nuevo en Cabina en Vivo' }),
    el('p', { class: 'ayuda', text: todas ? `Estás en la versión ${VERSION}.` : `Se actualizó a la versión ${VERSION}. Esto es lo que cambió desde la última vez que entraste:` }),
    ...nuevas.map(bloque), otras,
    el('div', { class: 'dialogo-pie' }, verMas, el('button', { type: 'button', class: 'btn btn-primario', text: 'Entendido', onclick: () => dlg.close() }))));
  dlg.addEventListener('close', () => { marcar(); dlg.remove(); });
  document.body.append(dlg);
  dlg.showModal();
}

// Al entrar: quien ya usaba la app ve lo nuevo una vez; quien entra por primera vez no (para él todo es nuevo).
export function revisarNovedades() {
  const vista = leer();
  let usaba = false; try { usaba = !!(localStorage.getItem('cabina-modo-elegido') || localStorage.getItem('cabina-guia-vista')); } catch {}
  if (!usaba) { marcar(); return; }
  if (vista && comparar(vista, VERSION) >= 0) return;
  // Que no se encime con otra ventana (la de elegir modo, una pregunta…): espera a que no haya ninguna.
  const intentar = (n = 0) => { if (document.querySelector('dialog[open]')) { if (n < 20) setTimeout(() => intentar(n + 1), 1500); return; } mostrarNovedades(); };
  setTimeout(intentar, 1500);
}
