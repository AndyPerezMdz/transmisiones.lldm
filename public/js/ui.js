// Piezas de interfaz compartidas: tema claro/oscuro, barra de navegación y avisos.
import { demo, supa, qs, myTeams, pickTeam, MANUAL_RUTA } from './db.js';
import { VERSION } from './version.js';
import { mostrarNovedades, revisarNovedades } from './novedades.js';
import { SUPABASE_URL } from '../config.js';
import './errores.js';
import './toque.js';
import './estilos.js';
import { olvidarDatosGuardados } from './sin-red.js';
import { icon, hydrateIcons } from './icons.js';
import { miPerfil, iniciarPreferencias } from './perfil-datos.js';
import { esCompleto, yaEligio, ponerModo, aplicarModo, escucharModo } from './modo.js';
export { icon };

export const $ = id => document.getElementById(id);
export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  if (attrs?.['data-icon']) { e.prepend(icon(attrs['data-icon'], { size: Number(attrs['data-icon-size']) || 18 })); e.setAttribute('data-icon-ok', ''); }
  return e;
}

let toastTimer;
export function toast(text, kind = 'error') {
  let t = $('toast');
  if (!t) { t = el('div', { id: 'toast', class: 'toast', role: 'status' }); document.body.append(t); }
  t.textContent = text; t.className = 'toast show ' + kind;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = 'toast ' + kind, kind === 'error' ? 5000 : 3200);
}

// ---------- Tema ----------
export const isDark = () => document.documentElement.classList.contains('dark');
const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
// Botón del menú ⋯ para cambiar entre Sencillo y Completo.
function modoButton() {
  const b = el('button', { type: 'button', class: 'nav-boton nav-modo' });
  const paint = () => {
    const c = esCompleto();
    b.replaceChildren(icon('capas', { size: 17 }), el('span', { text: c ? 'Cambiar a modo Sencillo' : 'Cambiar a modo Completo' }));
    b.dataset.tip = c ? 'Sencillo: lo necesario, con todo explicado' : 'Completo: todas las herramientas';
  };
  b.onclick = () => { const c = !esCompleto(); ponerModo(c); toast(c ? 'Modo Completo: ya ves todas las herramientas.' : 'Modo Sencillo: solo lo necesario, con todo explicado.', 'ok'); };
  addEventListener('modo', paint);
  paint();
  return b;
}
// La primera vez (en cualquier computadora), se pregunta cómo quiere ver la app.
export function elegirModo({ forzar = false } = {}) {
  if (!forzar && (yaEligio() || document.querySelector('dialog[open]'))) return;
  const sugerido = esCompleto();
  const opcion = (completo, titulo, texto) => el('button', { type: 'button', class: sugerido === completo ? 'sugerido' : '', value: completo ? 'completo' : 'sencillo',
    onclick: () => { ponerModo(completo); dlg.close(); } }, el('b', { text: titulo }), el('small', { text: texto }));
  const dlg = el('dialog', { class: 'dialogo-modo' }, el('div', { class: 'dialogo' },
    el('h2', { class: 'titulo', text: '¿Cómo quieres ver la app?' }),
    el('p', { class: 'ayuda', text: 'Lo puedes cambiar cuando quieras en el menú ⋯ de arriba a la derecha.' }),
    el('div', { class: 'modo-elegir' },
      opcion(false, 'Sencillo', 'Solo lo necesario para el culto, con cada paso explicado. Ideal para empezar o para quien ayuda de vez en cuando.'),
      opcion(true, 'Completo', 'Todas las herramientas: orden del culto, Previo, mensajes, diseño fino, bitácora, respaldos…'))));
  dlg.addEventListener('close', () => { if (!yaEligio()) ponerModo(sugerido); dlg.remove(); });
  document.body.append(dlg);
  dlg.showModal();
}

export function themeButton(extraClass = '') {
  const b = el('button', { type: 'button', class: 'nav-boton ' + extraClass });
  const paint = () => {
    b.innerHTML = isDark() ? SUN : MOON;
    b.title = isDark() ? 'Tema claro' : 'Tema oscuro';
    b.setAttribute('aria-label', b.title);
  };
  b.onclick = () => {
    const dark = !isDark();
    document.documentElement.classList.toggle('dark', dark);
    try { localStorage.setItem('tema', dark ? 'oscuro' : 'claro'); } catch {}
    paint();
  };
  // El tema elegido en otra computadora llega con las preferencias del perfil.
  addEventListener('preferencias', e => {
    if (!e.detail.cambiadas.includes('tema')) return;
    let t = 'oscuro'; try { t = localStorage.getItem('tema') || 'oscuro'; } catch {}
    document.documentElement.classList.toggle('dark', t === 'oscuro'); paint();
  });
  paint();
  return b;
}

// ---------- Paleta de colores del equipo ----------
// Toda la app se pinta con dos colores: principal y acento.
export const PALETTES = {
  bosque:  { name: 'Bosque', hint: 'verde profundo y latón', p: '#1f4d3f', a: '#c2a15a' },
  vino:    { name: 'Vino', hint: 'vino tinto y cobre', p: '#6b1e2e', a: '#b8763e' },
  oceano:  { name: 'Océano', hint: 'azul petróleo y miel', p: '#1d4e6b', a: '#e0a458' },
  grafito: { name: 'Grafito', hint: 'carbón y ámbar', p: '#2b2f36', a: '#e8a33d' },
  ciruela: { name: 'Ciruela', hint: 'morado y durazno', p: '#4a2a5a', a: '#d4a373' },
  terra:   { name: 'Terracota', hint: 'barro y salvia', p: '#8a3b26', a: '#8fae8b' }
};
export function themeColors(theme = {}) {
  if (theme.preset === 'propia' && /^#[0-9a-f]{6}$/i.test(theme.p || '') && /^#[0-9a-f]{6}$/i.test(theme.a || '')) return { p: theme.p, a: theme.a };
  const preset = PALETTES[theme.preset] || PALETTES.bosque;
  return { p: preset.p, a: preset.a };
}
export function applyTheme(theme) {
  const { p, a } = themeColors(theme);
  document.documentElement.style.setProperty('--p', p);
  document.documentElement.style.setProperty('--a', a);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', p);
  try { localStorage.setItem('cabina-colores', JSON.stringify({ p, a })); } catch {}
}

// ---------- Navegación ----------
export function withDemo(path, params = {}) {
  const parts = Object.entries(params).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
  if (demo) parts.push('demo');
  return path + (parts.length ? '?' + parts.join('&') : '');
}
export const absolute = (path, params) => location.origin + withDemo(path, params);

// Listas que se deslizan de lado (menú, pestañas): se desvanece la orilla donde hay más.
export function marcarDesliz(box) {
  if (!box) return;
  box.classList.add('desliza');
  const pintar = () => {
    const max = box.scrollWidth - box.clientWidth;
    box.classList.toggle('mas-izq', box.scrollLeft > 4);
    box.classList.toggle('mas-der', max > 4 && box.scrollLeft < max - 4);
  };
  box.addEventListener('scroll', pintar, { passive: true });
  addEventListener('resize', pintar);
  if ('ResizeObserver' in window) new ResizeObserver(pintar).observe(box);
  requestAnimationFrame(pintar);
  // Que la pestaña activa quede a la vista.
  requestAnimationFrame(() => box.querySelector('.activo')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
}

// Teléfono o tableta: ahí el reconocimiento de voz del navegador se corta o no funciona bien.
export const esCelular = matchMedia('(pointer: coarse)').matches && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

export function mountNav(active, { roomName = '' } = {}) {
  const sala = qs.get('sala');
  const links = [
    { id: 'salas', n: 'Salas', icon: 'capas', href: withDemo('/') },
    ...(sala ? [
      { id: 'cabina', n: 'Cabina', icon: 'mic', href: withDemo('/control', { sala }) },
      { id: 'diseno', n: 'Diseño', icon: 'paleta', href: withDemo('/diseno', { sala }) }
    ] : []),
    { id: 'cantos', n: 'Cantos', icon: 'himno', href: withDemo('/cantos', { sala }) },
    { id: 'equipo', n: 'Equipo', icon: 'personas', href: withDemo('/equipo', { sala }) }
  ];
  const salir = el('button', { type: 'button', class: 'nav-boton', title: 'Cerrar sesión', 'aria-label': 'Cerrar sesión' }, icon('salir', { size: 18 }));
  salir.onclick = async () => { const sb = await supa(); await sb?.auth.signOut(); olvidarDatosGuardados(); location.href = '/'; };
  const help = el('button', { type: 'button', class: 'nav-boton', id: 'navAyuda', title: 'Cómo se usa', 'aria-label': 'Cómo se usa' }, icon('ayuda', { size: 18 }));
  const manual = el('button', { type: 'button', class: 'nav-boton', title: 'Manual de usuario (PDF)', 'aria-label': 'Manual de usuario' }, icon('texto', { size: 17 }), el('span', { class: 'nav-manual', text: 'Manual' }));
  manual.onclick = () => { window.open(MANUAL_RUTA + '?v=' + VERSION, '_blank', 'noopener'); };
  // Sin title: en el menú, el title se pinta como texto y saldría dos veces.
  const novedades = el('button', { type: 'button', class: 'nav-boton nav-novedades', 'aria-label': 'Novedades' },
    icon('aviso', { size: 17 }), el('span', { text: 'Novedades' }));
  novedades.onclick = () => mostrarNovedades({ todas: true });
  help.hidden = true;
  // Mi perfil: la inicial (o la foto) de quien tiene la sesión abierta.
  const perfil = el('a', { class: 'nav-boton nav-perfil' + (active === 'perfil' ? ' activo' : ''), href: withDemo('/perfil'), title: 'Mi perfil', 'aria-label': 'Mi perfil' },
    el('span', { class: 'nav-avatar', text: '·' }));
  pintarAvatar(perfil.firstChild);
  // Lo que se usa poco va en el menú ⋯: manual, guía, tema claro u oscuro y salir.
  const menu = el('div', { class: 'menu nav-menu' },
    el('button', { type: 'button', class: 'menu-boton', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': 'Más opciones', title: 'Más opciones', 'data-icon': 'mas-opciones', 'data-icon-size': 18 }),
    el('div', { class: 'menu-pop', role: 'menu', hidden: true }, manual, novedades, help, modoButton(), themeButton(), demo ? null : salir));
  const sala_ = sala ? el('span', { class: 'nav-sala', id: 'navSala', text: roomName || '…' }) : el('span', { class: 'nav-sala', id: 'navSala', hidden: true });
  const linkList = () => el('nav', { class: 'nav-links' }, links.map(l => el('a', { href: l.href, class: l.id === active ? 'activo' : null },
    icon(l.icon, { size: 16 }), el('span', { text: l.n }))));
  const header = el('header', { class: 'nav' },
    el('div', { class: 'nav-in' },
      el('a', { class: 'nav-marca', href: withDemo('/') },
        el('img', { src: '/img/antorcha-clara.png', alt: '' }),
        el('span', {}, el('b', { text: 'Cabina en Vivo' }), el('small', { text: 'La Luz del Mundo' }))),
      linkList(),
      el('div', { class: 'nav-der' }, sala_, perfil,
        demo ? el('span', { class: 'nav-boton', title: 'Sin base de datos', text: 'Demo' }) : null, menu)));
  document.body.prepend(header);
  iniciarPreferencias();
  aplicarModo(); escucharModo();
  setTimeout(() => elegirModo(), 700);
  revisarNovedades();
  marcarDesliz(header.querySelector('.nav-links'));
  // Modo de prueba: que nadie lo confunda con la cabina real.
  if (demo && SUPABASE_URL) {
    const sin = new URL(location.href); sin.searchParams.delete('demo');
    header.after(el('div', { class: 'aviso-demo' },
      el('span', { text: 'Estás en el modo de prueba: no se guarda nada y no sale a la transmisión real.' }),
      el('a', { href: sin.pathname + sin.search, text: 'Salir del modo de prueba' })));
  }
  // Pinta la app con la paleta del equipo (ya se aplicó la última conocida antes de dibujar).
  myTeams().then(ts => { const t = pickTeam(ts); if (t) applyTheme(t.theme); }).catch(() => {});
  return header;
}

// La foto de la persona, o su inicial si no tiene.
export async function pintarAvatar(nodo, p) {
  p ??= await miPerfil();
  if (!p) return;
  const nombre = p.nombre || p.email || '';
  nodo.title = nombre;
  if (p.fotoUrl) { nodo.textContent = ''; nodo.style.backgroundImage = `url("${p.fotoUrl}")`; nodo.classList.add('con-foto'); }
  else { nodo.style.backgroundImage = ''; nodo.classList.remove('con-foto'); nodo.textContent = (nombre.trim().charAt(0) || '?').toUpperCase(); }
}

// ---------- Menús ⋯ ----------
export function cerrarMenus(excepto) {
  for (const m of document.querySelectorAll('.menu')) {
    if (m === excepto) continue;
    const pop = m.querySelector('.menu-pop'), b = m.querySelector('.menu-boton');
    if (pop) pop.hidden = true; b?.setAttribute('aria-expanded', 'false');
  }
}
document.addEventListener('click', e => {
  const b = e.target.closest?.('.menu-boton');
  if (b) {
    const m = b.closest('.menu'), pop = m.querySelector('.menu-pop'), abrir = pop.hidden;
    cerrarMenus(m); pop.hidden = !abrir; b.setAttribute('aria-expanded', String(abrir));
    return;
  }
  if (e.target.closest?.('.menu-pop button, .menu-pop a') || !e.target.closest?.('.menu')) cerrarMenus();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrarMenus(); });

// Evita que Enter o Espacio repitan el último botón que se presionó con el mouse.
document.addEventListener('click', e => { const b = e.target.closest?.('button'); if (b && e.detail > 0) b.blur(); });

// ---------- Ventanas propias (en lugar de confirm/prompt del navegador) ----------
// Devuelve true/false, o el texto escrito si se pide un campo (null si cancelan).
export function modal({ title, text = '', ok = 'Aceptar', cancel = 'Cancelar', danger = false, input = null }) {
  return new Promise(resolve => {
    const field = input ? el('input', { class: 'campo', value: input.value ?? '', placeholder: input.placeholder || '', maxlength: input.maxLength || 200 }) : null;
    const okBtn = el('button', { class: 'btn ' + (danger ? 'btn-rojo' : 'btn-primario'), value: 'ok', text: ok });
    const form = el('form', { method: 'dialog', class: 'dialogo' },
      el('h2', { class: 'titulo', style: 'font-size:21px', text: title }),
      text ? el('p', { class: 'ayuda', style: 'font-size:15px', text }) : null,
      field ? el('label', { class: 'etiqueta' }, input.label || '', field) : null,
      el('div', { class: 'dialogo-pie' },
        cancel ? el('button', { class: 'btn btn-sec', value: 'cancel', formnovalidate: true, text: cancel }) : null, okBtn));
    const dlg = el('dialog', {}, form);
    document.body.append(dlg);
    dlg.addEventListener('close', () => {
      const yes = dlg.returnValue === 'ok';
      dlg.remove();
      resolve(field ? (yes ? field.value.trim() : null) : yes);
    });
    dlg.showModal();
    (field || okBtn).focus();
    if (field) field.select();
  });
}

// Íconos declarados en el HTML con data-icon="nombre".
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => hydrateIcons());
else hydrateIcons();

// ---------- Manual en cada ventana ----------
// Toda ventana (dialog) trae abajo un enlace a su parte del manual. Qué parte: por el id de la ventana
// (o su data-manual), y si no, por la página. Las páginas del manual salen de /manual/paginas.json
// (lo arma docs/manual/armar-pdf.mjs junto con el PDF).
const MANUAL_DE = {
  guia: '3. La cabina', settings: 'Sin internet', micTest: 'Escuchar', notaDlg: 'Nota para el siguiente turno', turnoDlg: 'Nota para el siguiente turno',
  obsDlg: 'Ver lo de OBS', oidoDlg: 'El Oído', ordenDlg: '4. Antes del culto', registroDlg: 'Resumen del culto', resumenDlg: 'Resumen del culto',
  revisionDlg: 'Revisar el sistema', historialDlg: 'Historial y respaldos', plantillasDlg: '13. Cámaras', fotoDlg: '9. Cantos', novedades: '17. Novedades'
};
const MANUAL_PAGINA = { control: '3. La cabina', diseno: '8. Diseño', cantos: '9. Cantos', equipo: '10. Equipo', perfil: '11. Mi perfil', '': '2. Entrar y Salas',
  index: '2. Entrar y Salas', camaras: '13. Cámaras', oido: 'El Oído', arranque: 'Arranque de un clic', transmision: 'Transmitir en YouTube' };
let paginasManual = null;
const cargarPaginas = () => paginasManual ??= fetch('/manual/paginas.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));
function paginaDe(tema, paginas) {
  if (!tema) return 0;
  const k = Object.keys(paginas).find(h => h.toLowerCase().startsWith(tema.toLowerCase()));
  return k ? paginas[k] : 0;
}
function ponerManual(dlg) {
  if (dlg.querySelector('.manual-link') || dlg.classList.contains('sin-manual')) return;
  const tema = MANUAL_DE[dlg.dataset.manual] || MANUAL_DE[dlg.id] || MANUAL_PAGINA[location.pathname.replace(/^\/|\.html$/g, '')] || '';
  const a = el('a', { class: 'manual-link', href: MANUAL_RUTA + '?v=' + VERSION, target: '_blank', rel: 'noopener', title: 'Abre el manual en esta parte' },
    icon('texto', { size: 14 }), el('span', { text: 'Ver en el manual' }));
  cargarPaginas().then(p => { const n = paginaDe(tema, p); if (n) a.href = MANUAL_RUTA + '?v=' + VERSION + '#page=' + n; });
  const pie = dlg.querySelector('.dialogo-pie');
  if (pie) pie.prepend(a);
  else (dlg.querySelector('.dialogo') || dlg).append(el('div', { class: 'manual-pie' }, a));
}
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal.conManual) {
  const original = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () { try { ponerManual(this); } catch {} return original.apply(this, arguments); };
  HTMLDialogElement.prototype.showModal.conManual = true;
}
