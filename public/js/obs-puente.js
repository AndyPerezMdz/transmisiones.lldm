// Preguntas de la página de Cámaras (y de Transmisión) a la fuente "Cámaras" que está dentro de OBS: si está
// conectada, qué fuentes hay, dónde están acomodadas, una foto de cada cámara y las órdenes de transmitir.
// Mover cámaras va siempre por la base de datos (state de la sala o "Probar en OBS"), que revisa los papeles.
//
// El canal en vivo es público (OBS entra sin sesión), así que:
// - Todo va cifrado (AES-GCM) con una llave sacada de la contraseña de OBS con PBKDF2 (lenta a propósito:
//   quien escuche el canal no puede probar contraseñas a lo bruto).
// - Cada orden lleva un "reto" que la fuente de OBS acaba de dar y que sirve UNA sola vez y por poco tiempo:
//   una orden grabada ("detener transmisión") no se puede volver a mandar después.
// - La respuesta lleva el id de la pregunta: no se puede contestar con una respuesta vieja.
// Solo "hola" y "reto" van sin cifrar, y no dicen nada que sirva para atacar.
import { demo, supa } from './db.js';

export const VERSION_PUENTE = 5;
const nombre = room => 'obs-cmd-' + room;
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = buf => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const deB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const azar = (n = 16) => b64(crypto.getRandomValues(new Uint8Array(n)));
const RETO_VIGENTE = 60_000, RETO_USAR_ANTES = 40_000;

const llaves = new Map();
function llave(room, clave) {
  const k = room + '\n' + clave;
  if (!llaves.has(k)) llaves.set(k, (async () => {
    const base = await crypto.subtle.importKey('raw', enc.encode(clave), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', iterations: 210_000, salt: enc.encode('cabina-camaras|' + room) },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  })());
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
  const retos = new Map(); // reto → cuándo se dio (con el reloj de esta computadora)
  const darReto = () => {
    const ahora = Date.now();
    for (const [r, t] of retos) if (ahora - t > RETO_VIGENTE) retos.delete(r);
    while (retos.size >= 64) retos.delete(retos.keys().next().value);
    const r = azar(); retos.set(r, ahora); return r;
  };
  const gastarReto = r => {
    const t = typeof r === 'string' && retos.get(r);
    retos.delete(r);
    return !!t && Date.now() - t <= RETO_VIGENTE;
  };
  let enviar = null;
  canal(room, async (evento, m) => {
    if (evento !== 'pregunta' || typeof m?.id !== 'string' || !enviar) return;
    if (m.tipo === 'hola') {
      try { enviar('respuesta', { id: m.id, ok: true, datos: await fn('hola', {}) }); } catch {}
      return;
    }
    if (m.tipo === 'reto') { enviar('respuesta', { id: m.id, ok: true, reto: darReto() }); return; }
    if (!m.sobre) return;
    let p;
    try { p = await abrirSobre(await key, m.sobre); } catch { return; } // otra contraseña: no se contesta
    if (!gastarReto(p.reto)) return; // orden repetida, vieja o de otra fuente "Cámaras": no se obedece
    let r;
    try { r = { ok: true, datos: await fn(p.tipo, p.datos || {}) }; } catch (err) { r = { ok: false, error: err.message }; }
    enviar('respuesta', { id: m.id, sobre: await cerrar(await key, { ...r, id: m.id, reto: darReto() }) });
  }).then(f => { enviar = f; });
}

// Lo usa la página de Cámaras. Contesta la primera fuente "Cámaras" que responda.
let enviar = null;
const esperando = new Map();
const guardados = []; // retos que ya dio OBS: { reto, at }
function abrir(room) {
  enviar ??= canal(room, (evento, m) => {
    if (evento !== 'respuesta') return;
    const p = esperando.get(m?.id); if (!p) return;
    esperando.delete(m.id); p.recibir(m);
  });
  return enviar;
}
function esperar(mandar, m, ms, alVencer, recibir) {
  return new Promise((res, rej) => {
    esperando.set(m.id, { recibir: r => recibir(r, res, rej) });
    mandar('pregunta', m);
    setTimeout(() => { if (esperando.delete(m.id)) rej(new Error(alVencer)); }, ms);
  });
}
const NO_CONTESTA = 'No contestó la fuente “Cámaras” de OBS. Revisa que esté agregada en OBS y que la laptop tenga internet (si la acaban de actualizar, dale “Actualizar caché”).';
async function tomarReto(mandar, ms) {
  while (guardados.length) { const g = guardados.shift(); if (Date.now() - g.at < RETO_USAR_ANTES) return g.reto; }
  return esperar(mandar, { id: azar(6), tipo: 'reto' }, ms, NO_CONTESTA,
    (r, res, rej) => typeof r.reto === 'string' ? res(r.reto) : rej(new Error(NO_CONTESTA)));
}
export class FaltaClave extends Error {}
export async function preguntar(room, tipo, datos = {}, { ms = 5000, clave } = {}) {
  if (tipo !== 'hola' && (clave == null || clave === '')) throw new FaltaClave('Escribe la contraseña de OBS (la del servidor WebSocket) para que esta página pueda hablar con OBS.');
  const mandar = await abrir(room);
  const id = azar(6);
  if (tipo === 'hola') return esperar(mandar, { id, tipo }, ms, NO_CONTESTA, (x, res, rej) => x.ok ? res(x.datos) : rej(new Error(x.error)));
  const [key, reto] = await Promise.all([llave(room, clave), tomarReto(mandar, ms)]);
  const sobre = await cerrar(key, { tipo, datos, reto });
  return esperar(mandar, { id, sobre }, ms,
    'OBS no contestó con esa contraseña. Revisa que sea la misma que trae el enlace de la fuente “Cámaras”.',
    async (r, res, rej) => {
      let x;
      try { x = await abrirSobre(key, r.sobre); } catch { return rej(new Error('La respuesta de OBS no se pudo leer.')); }
      if (x.id !== id) return rej(new Error('La respuesta de OBS no se pudo leer.'));
      if (typeof x.reto === 'string') guardados.push({ reto: x.reto, at: Date.now() });
      x.ok ? res(x.datos) : rej(new Error(x.error));
    });
}
