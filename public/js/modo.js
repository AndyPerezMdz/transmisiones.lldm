// Modo de la app, igual en todas las páginas:
//   Sencillo → lo necesario, con todo explicado.
//   Completo → todas las herramientas, sin tantas explicaciones.
// Se guarda en 'cabina-experto' ({ on: true } = Completo; antes se llamaba "modo experto")
// y, como las demás preferencias, sigue a la persona a otras computadoras (perfil-datos.js).
// En HTML: lo que lleva [data-completo] solo se ve en Completo; lo que lleva [data-sencillo], solo en Sencillo.
export const MODO_KEY = 'cabina-experto', ELEGIDO_KEY = 'cabina-modo-elegido';
const leer = () => { try { return JSON.parse(localStorage.getItem(MODO_KEY) || '{}') || {}; } catch { return {}; } };

export const esCompleto = () => !!leer().on;
export const yaEligio = () => { try { return localStorage.getItem(ELEGIDO_KEY) === '1'; } catch { return true; } };

export function aplicarModo() {
  const c = esCompleto(), d = document.documentElement;
  d.classList.toggle('modo-completo', c);
  d.classList.toggle('modo-sencillo', !c);
  document.body?.classList.toggle('experto', c); // la cabina ya escondía explicaciones con esta clase
  return c;
}
export function ponerModo(completo) {
  try {
    localStorage.setItem(MODO_KEY, JSON.stringify({ ...leer(), on: !!completo }));
    localStorage.setItem(ELEGIDO_KEY, '1');
  } catch {}
  aplicarModo();
  dispatchEvent(new CustomEvent('modo', { detail: { completo: !!completo } }));
}
// Si cambió en otra pestaña o llegó del perfil (otra computadora), se aplica sin recargar.
let escuchando = false;
export function escucharModo() {
  if (escuchando) return; escuchando = true;
  const revisa = () => { const antes = document.documentElement.classList.contains('modo-completo'); if (aplicarModo() !== antes) dispatchEvent(new CustomEvent('modo', { detail: { completo: !antes } })); };
  addEventListener('storage', e => { if (e.key === MODO_KEY) revisa(); });
  addEventListener('preferencias', e => { if (e.detail?.cambiadas?.includes(MODO_KEY)) revisa(); });
}
