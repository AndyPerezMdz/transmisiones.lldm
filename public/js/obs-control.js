// Órdenes a OBS desde una página de la app (la de Transmisión): primero por la conexión directa
// (misma computadora o red local), y si no se puede, por la fuente "Cámaras" de OBS (por internet, cifrado
// con la contraseña de OBS). La contraseña es la de Ajustes → Sin internet (solo vive en esta computadora).
import { conectarObs } from './obs-ws.js';
import { leerDirecto, hostDe } from './obs-directo.js';
import { preguntar } from './obs-puente.js';

let directo = null, firma = '';
function conexionDirecta(room) {
  const cfg = leerDirecto(room);
  const host = cfg.donde === 'otra' ? hostDe(cfg) : '127.0.0.1';
  const f = JSON.stringify([host, cfg.puerto, cfg.clave]);
  if (f !== firma) { directo?.cerrar(); directo = host ? conectarObs({ host, puerto: Number(cfg.puerto) || 4455, clave: cfg.clave || '' }) : null; firma = f; }
  return directo;
}
const esperar = (obs, ms) => new Promise(res => { const t0 = Date.now(); const v = () => obs.listo || Date.now() - t0 > ms ? res(obs.listo) : setTimeout(v, 150); v(); });

// Pide algo a OBS. Devuelve { datos, via: 'directo' | 'internet' }.
export async function pedirObs(room, req, data = {}) {
  const obs = conexionDirecta(room);
  if (obs && await esperar(obs, 2500)) return { datos: await obs.pedir(req, data), via: 'directo' };
  const clave = leerDirecto(room).clave;
  if (!clave) throw new Error('No se pudo hablar con OBS: escribe la contraseña de OBS en esta página (o en Ajustes → Sin internet) y revisa que OBS esté abierto.');
  return { datos: await preguntar(room, 'obs', { req, data }, { clave, ms: 8000 }), via: 'internet' };
}
