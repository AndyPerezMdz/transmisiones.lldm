// Preguntas de la página de Cámaras a la fuente "Cámaras" que está dentro de OBS:
// si está conectada, qué fuentes hay y dónde están acomodadas. Solo lectura: mover cámaras
// va siempre por la base de datos (state de la sala o "Probar en OBS"), que revisa los papeles.
import { demo, supa } from './db.js';

const nombre = room => 'obs-cmd-' + room;

// Lo usa la fuente "Cámaras" de OBS: contesta cada pregunta con fn(tipo, datos).
export function atender(room, fn) {
  const responder = async (m, enviar) => {
    if (!m?.id || !m.tipo) return;
    try { enviar({ id: m.id, ok: true, datos: await fn(m.tipo, m.datos || {}) }); }
    catch (err) { enviar({ id: m.id, ok: false, error: err.message }); }
  };
  if (demo) {
    const bc = new BroadcastChannel(nombre(room));
    bc.onmessage = e => { if (e.data?.pregunta) responder(e.data.pregunta, r => bc.postMessage({ respuesta: r })); };
    return;
  }
  supa().then(sb => {
    const ch = sb.channel(nombre(room), { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'pregunta' }, ({ payload }) => responder(payload, r => ch.send({ type: 'broadcast', event: 'respuesta', payload: r })))
      .subscribe();
  });
}

// Lo usa la página de Cámaras. Contesta la primera fuente "Cámaras" que responda.
let canal = null;
const esperando = new Map();
function abrir(room) {
  if (canal) return canal;
  const recibir = r => { const p = esperando.get(r?.id); if (!p) return; esperando.delete(r.id); r.ok ? p.res(r.datos) : p.rej(new Error(r.error)); };
  if (demo) {
    const bc = new BroadcastChannel(nombre(room));
    bc.onmessage = e => { if (e.data?.respuesta) recibir(e.data.respuesta); };
    canal = Promise.resolve(m => bc.postMessage({ pregunta: m }));
  } else canal = supa().then(sb => new Promise(res => {
    const ch = sb.channel(nombre(room), { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'respuesta' }, ({ payload }) => recibir(payload))
      .subscribe(st => { if (st === 'SUBSCRIBED') res(m => ch.send({ type: 'broadcast', event: 'pregunta', payload: m })); });
  }));
  return canal;
}
export async function preguntar(room, tipo, datos = {}, ms = 5000) {
  const enviar = await abrir(room);
  const id = Math.random().toString(36).slice(2, 10);
  return new Promise((res, rej) => {
    esperando.set(id, { res, rej });
    enviar({ id, tipo, datos });
    setTimeout(() => { if (esperando.has(id)) { esperando.delete(id); rej(new Error('No contestó la fuente “Cámaras” de OBS. Revisa que esté agregada en OBS y que la laptop tenga internet.')); } }, ms);
  });
}
