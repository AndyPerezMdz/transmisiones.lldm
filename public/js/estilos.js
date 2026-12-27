// Estilos del sistema: cada persona elige cómo se ve la app (Mi perfil). Solo cambia el aspecto,
// no el acomodo. Las reglas están en css/estilos.css; aquí, la lista para elegir.
// Para agregar uno: su bloque en estilos.css y una entrada aquí (con su muestra de colores).
export const ESTILOS = {
  actual:  { name: 'Actual', hint: 'Como OBS: compacto, oscuro con dorado.', modo: null,
    muestra: { fondo: '#101014', panel: '#18181d', texto: '#f1ece1', acento: '#c9ab6a', redondo: 8 } },
  noche:   { name: 'Noche y oro', hint: 'Elegante: versalitas espaciadas, títulos en Playfair y tarjetas con sombra.', modo: 'oscuro',
    muestra: { fondo: '#0d0d10', panel: '#17171c', texto: '#f6f1e6', acento: '#d8bd7e', redondo: 14, serif: true } },
  atril:   { name: 'Atril', hint: 'Claro y cálido: papel crema, títulos en Fraunces y botones redondos.', modo: 'claro',
    muestra: { fondo: '#f3efe4', panel: '#fffefb', texto: '#1f3b32', acento: '#1f4d3f', redondo: 20, serif: true } },
  consola: { name: 'Consola oscura', hint: 'Plano y directo, sin letras de adorno; esquinas casi cuadradas.', modo: 'oscuro',
    muestra: { fondo: '#0b100e', panel: '#131917', texto: '#e4e8e6', acento: '#6fc7a0', redondo: 6 } }
};
const KEY = 'cabina-estilo';
export function estiloActual() { try { const e = localStorage.getItem(KEY); return ESTILOS[e] ? e : 'actual'; } catch { return 'actual'; } }
export function aplicarEstilo(id = estiloActual()) {
  const d = document.documentElement;
  if (!ESTILOS[id] || id === 'actual') delete d.dataset.estilo; else d.dataset.estilo = id;
}
// Al elegir uno, se pone también su tema natural (claro u oscuro); luego se puede cambiar con el sol/luna.
export function ponerEstilo(id) {
  if (!ESTILOS[id]) return;
  try { localStorage.setItem(KEY, id); } catch {}
  const modo = ESTILOS[id].modo;
  if (modo) {
    try { localStorage.setItem('tema', modo); } catch {}
    document.documentElement.classList.toggle('dark', modo === 'oscuro');
  }
  aplicarEstilo(id);
  dispatchEvent(new CustomEvent('estilo', { detail: id }));
}
// Si cambia en otra pestaña o llega de otra computadora (preferencias del perfil).
addEventListener('storage', e => { if (e.key === KEY) aplicarEstilo(); });
addEventListener('preferencias', e => { if (e.detail?.cambiadas?.includes(KEY)) aplicarEstilo(); });
