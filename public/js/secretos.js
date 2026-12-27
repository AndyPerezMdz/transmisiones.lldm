// Lo que se manda a la tabla de errores no debe llevar secretos: el enlace de la fuente de OBS trae la
// contraseña (&clave=) y otros enlaces traen códigos de acceso.
const SEGUROS = new Set(['sala', 'demo', 'modo', 'preview', 'guia', 'practica', 'previo', 'capa']);
const PARAMS = /([?&#](?:clave|password|pass|token|access_token|refresh_token|code|key)=)[^&#\s]*/gi;

// Texto libre (mensaje, pila de llamadas): se tapan los valores de esos parámetros.
export const sinSecretos = t => String(t || '').replace(PARAMS, '$1…');

// La página: solo los nombres de los parámetros (y el valor de los que no son secretos, como la sala).
export function paginaSinSecretos({ pathname = '', search = '' } = {}) {
  const partes = [];
  for (const [k, v] of new URLSearchParams(search)) partes.push(SEGUROS.has(k) ? `${k}=${v.slice(0, 40)}` : k);
  return pathname + (partes.length ? '?' + partes.join('&') : '');
}

// ?volver= al iniciar sesión: solo una página de este mismo sitio ("//otro.com" o "/\\otro.com" no pasan).
export function destinoSeguro(v, origen) {
  if (!v || !/^\/(?![\/\\])/.test(v)) return null;
  try { const u = new URL(v, origen); return u.origin === origen ? u.pathname + u.search + u.hash : null; } catch { return null; }
}
