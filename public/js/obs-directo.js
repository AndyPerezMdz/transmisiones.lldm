// Conexión directa con OBS, para que la transmisión siga aunque se vaya el internet.
// La cabina le manda a OBS lo que está al aire por su servidor WebSocket (BroadcastCustomEvent);
// OBS se lo reparte a las fuentes de Navegador de la cabina (gráficos, letra, cámaras), que están
// conectadas a ese mismo OBS. No pasa por internet: va por la red local o dentro de la misma computadora.
// La contraseña del WebSocket se guarda solo en esta computadora (nunca se sube a la base ni al estado).
import { conectarObs } from './obs-ws.js';

const CLAVE_CFG = room => 'cabina-obs-directo:' + room;
const VACIA = { on: false, donde: 'aqui', host: '', puerto: 4455, clave: '' };
export function leerDirecto(room) {
  try { return { ...VACIA, ...JSON.parse(localStorage.getItem(CLAVE_CFG(room)) || '{}') }; } catch { return { ...VACIA }; }
}
export function guardarDirecto(room, cfg) {
  try { localStorage.setItem(CLAVE_CFG(room), JSON.stringify({ ...VACIA, ...cfg })); } catch {}
}
export const hostDe = cfg => cfg.donde === 'otra' ? String(cfg.host || '').trim() : '127.0.0.1';
export const TEXTO_ESTADO = {
  conectado: 'Conectado directo con OBS.',
  'sin-clave': 'OBS pide contraseña: escríbela (la de Herramientas → Ajustes del servidor WebSocket).',
  'clave-mala': 'La contraseña no es la de OBS.',
  desconectado: 'No se pudo conectar con OBS. Revisa que OBS esté abierto con el servidor WebSocket activado, la dirección y el puerto.',
  apagado: 'Apagado.'
};

// En la cabina: manda cada cambio a OBS. onEstado('conectado' | 'desconectado' | 'sin-clave' | 'clave-mala' | 'apagado').
// onEco(eco): lo que contestan las fuentes de OBS a un ping por este camino (revisión del sistema).
export function crearEnvioDirecto(room, { onEstado = () => {}, getState, onEco = () => {} }) {
  let obs = null, estado = 'apagado', firma = '';
  const poner = e => { estado = e; onEstado(e); };
  function configurar(cfg) {
    const host = hostDe(cfg), nueva = cfg.on && host ? JSON.stringify([host, cfg.puerto, cfg.clave]) : '';
    if (nueva === firma) return;
    firma = nueva;
    obs?.cerrar(); obs = null;
    if (!nueva) return poner('apagado');
    poner('desconectado');
    obs = conectarObs({ host, puerto: Number(cfg.puerto) || 4455, clave: cfg.clave || '', eventos: 1,
      onEstado: e => {
        poner(e);
        if (e === 'conectado') enviar(getState()); // lo que esté al aire en este momento
      },
      onEvento: (tipo, d) => { if (tipo === 'CustomEvent' && d?.cabina === 'eco' && d.sala === room && d.eco) onEco({ ...d.eco, via: 'directo' }); } });
  }
  function enviar(state) {
    if (!obs?.listo || !state) return;
    obs.pedir('BroadcastCustomEvent', { eventData: { cabina: 'estado', sala: room, state } }).catch(() => {});
  }
  function ping(id) {
    if (obs?.listo) obs.pedir('BroadcastCustomEvent', { eventData: { cabina: 'ping', sala: room, id } }).catch(() => {});
  }
  return { configurar, enviar, ping, get estado() { return estado; } };
}

// Prueba de una sola vez (para el botón Probar): contesta el estado al que llegó.
export function probarDirecto(cfg, ms = 5000) {
  return new Promise(res => {
    const host = hostDe(cfg);
    if (!host) return res('sin-host');
    let listo = false;
    const fin = e => { if (listo) return; listo = true; clearTimeout(t); obs.cerrar(); res(e); };
    const obs = conectarObs({ host, puerto: Number(cfg.puerto) || 4455, clave: cfg.clave || '', onEstado: e => { if (e !== 'desconectado') fin(e); } });
    const t = setTimeout(() => fin('desconectado'), ms);
  });
}

// En las fuentes de Navegador dentro de OBS: escucha lo que manda la cabina por el WebSocket de este OBS.
// La contraseña viene en el enlace (&clave=) o de la fuente "Cámaras" de este mismo OBS, que la deja
// guardada en el navegador de OBS (es la misma computadora que ya tiene esa contraseña).
const CLAVE_LOCAL = 'cabina-obs-local';
export function recordarClaveLocal(clave, puerto) {
  if (!window.obsstudio || !clave) return;
  try { localStorage.setItem(CLAVE_LOCAL, JSON.stringify({ clave, puerto: Number(puerto) || 4455 })); } catch {}
}
// eco(): lo que contesta a un ping de la cabina por este mismo camino (revisión del sistema).
export function escucharObsLocal(room, onState, { clave = '', puerto = 0, eco = null } = {}) {
  if (!window.obsstudio) return null; // solo dentro de OBS
  let obs = null, usada = null, reintento = null;
  const guardada = () => { try { return JSON.parse(localStorage.getItem(CLAVE_LOCAL) || 'null') || {}; } catch { return {}; } };
  function abrir() {
    clearTimeout(reintento);
    const g = guardada(), c = clave || g.clave || '', p = Number(puerto) || g.puerto || 4455;
    if (obs && usada === c + '|' + p) return;
    obs?.cerrar(); usada = c + '|' + p;
    obs = conectarObs({ clave: c, puerto: p, eventos: 1,
      onEstado: e => {
        // Sin contraseña (o con una vieja): se vuelve a intentar cuando la fuente Cámaras guarde otra.
        if (e === 'sin-clave' || e === 'clave-mala') { obs.cerrar(); obs = null; usada = null; reintento = setTimeout(abrir, 15000); }
      },
      onEvento: (tipo, d) => {
        if (tipo !== 'CustomEvent' || d?.sala !== room) return;
        if (d.cabina === 'estado') onState(d.state);
        else if (d.cabina === 'ping' && eco && d.id) obs.pedir('BroadcastCustomEvent', { eventData: { cabina: 'eco', sala: room, eco: { id: d.id, ...eco() } } }).catch(() => {});
      } });
  }
  addEventListener('storage', e => { if (e.key === CLAVE_LOCAL) abrir(); });
  abrir();
  return { cerrar: () => obs?.cerrar() };
}
