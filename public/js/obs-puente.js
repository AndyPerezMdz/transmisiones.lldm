// Preguntas de la página de Cámaras a la fuente "Cámaras" que está dentro de OBS: si está conectada,
// qué fuentes hay, dónde están acomodadas y una foto de cada cámara. Mover cámaras va siempre por la
// base de datos (state de la sala o "Probar en OBS"), que revisa los papeles.
// El canal en vivo es público, así que todo va cifrado con la contraseña de OBS (la que lleva el enlace
// de la fuente y la que escriben en Conexión): sin ella no se puede preguntar ni leer nada.
// Solo "hola" va sin cifrar, y únicamente dice si la fuente está conectada (para poder dar avisos claros).
import { demo, supa } from './db.js';

const nombre = room => 'obs-cmd-' + room;
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = buf => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const deB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const llaves = new Map();
function llave(room, clave) {
  const k = room + '\n' + clave;
  if (!llaves.has(k)) llaves.set(k, crypto.subtle.digest('SHA-256', enc.encode('cabina-camaras|' + room + '|' + clave))
    .then(d => crypto.subtle.importKey('raw', d, 'AES-GCM', false, ['encrypt', 'decrypt'])));
  return llaves.get(k);
}
async function cerrar(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv: b64(iv), c: b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)))) };
}
async function abrirSobre(key, s) {
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(s.iv) }, key, deB64(s.c))));
}

function canal(room, alRecibir) {
  if (demo) {
    const bc = new BroadcastChannel(nombre(room));
    bc.onmessage = e => alRecibir(e.data?.evento, e.data?.m);
    return Promise.resolve((evento, m) => bc.postMessage({ evento, m }));
  }
  return supa().then(sb => new Promise(res => {
    const ch = sb.channel(nombre(room), { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'pregunta' }, ({ payload }) => alRecibir('pregunta', payload))
      .on('broadcast', { event: 'respuesta' }, ({ payload }) => alRecibir('respuesta', payload))
      .subscribe(st => { if (st === 'SUBSCRIBED') res((evento, m) => ch.send({ type: 'broadcast', event: evento, payload: m })); });
  }));
}

// Lo usa la fuente "Cámaras" de OBS: contesta cada pregunta con fn(tipo, datos).
export function atender(room, clave, fn) {
  const key = llave(room, clave);
  let enviar = null;
  canal(room, async (evento, m) => {
    if (evento !== 'pregunta' || !m?.id || !enviar) return;
    if (m.tipo === 'hola') {
      try { enviar('respuesta', { id: m.id, ok: true, datos: await fn('hola', {}) }); } catch {}
      return;
    }
    if (!m.sobre) return;
    let p;
    try { p = await abrirSobre(await key, m.sobre); } catch { return; } // otra contraseña: no se contesta
    let r;
    try { r = { ok: true, datos: await fn(p.tipo, p.datos || {}) }; } catch (err) { r = { ok: false, error: err.message }; }
    enviar('respuesta', { id: m.id, sobre: await cerrar(await key, r) });
  }).then(f => { enviar = f; });
}

// Lo usa la página de Cámaras. Contesta la primera fuente "Cámaras" que responda.
let enviar = null;
const esperando = new Map();
function abrir(room) {
  enviar ??= canal(room, (evento, m) => {
    if (evento !== 'respuesta') return;
    const p = esperando.get(m?.id); if (!p) return;
    esperando.delete(m.id); p.recibir(m);
  });
  return enviar;
}
export class FaltaClave extends Error {}
export async function preguntar(room, tipo, datos = {}, { ms = 5000, clave } = {}) {
  if (tipo !== 'hola' && (clave == null || clave === '')) throw new FaltaClave('Escribe la contraseña de OBS (la del servidor WebSocket) para que esta página pueda hablar con OBS.');
  const mandar = await abrir(room);
  const id = Math.random().toString(36).slice(2, 10);
  const key = tipo === 'hola' ? null : await llave(room, clave);
  const m = { id };
  if (key) m.sobre = await cerrar(key, { tipo, datos }); else m.tipo = tipo;
  return new Promise((res, rej) => {
    esperando.set(id, { recibir: async r => {
      try {
        const x = r.sobre ? await abrirSobre(key, r.sobre) : r;
        x.ok ? res(x.datos) : rej(new Error(x.error));
      } catch { rej(new Error('La respuesta de OBS no se pudo leer.')); }
    } });
    mandar('pregunta', m);
    setTimeout(() => {
      if (!esperando.has(id)) return;
      esperando.delete(id);
      rej(new Error(tipo === 'hola' ? 'No contestó la fuente “Cámaras” de OBS. Revisa que esté agregada en OBS y que la laptop tenga internet.'
        : 'OBS no contestó con esa contraseña. Revisa que sea la misma que trae el enlace de la fuente “Cámaras”.'));
    }, ms);
  });
}
