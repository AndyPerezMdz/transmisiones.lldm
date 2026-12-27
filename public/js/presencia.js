// Semáforo: las páginas de gráficos que están abiertas en OBS avisan "aquí estoy" (con su versión)
// y la cabina cuenta cuántas hay. Con Supabase usa Presence; en modo demo, BroadcastChannel.
// También sirve para la revisión del sistema: la cabina manda un "ping" y cada fuente contesta "eco"
// con lo último que recibió (rev), sin que salga nada en pantalla.
import { demo, supa } from './db.js';
import { VERSION_APP } from './version.js';

const nombre = room => 'vivo-' + room;

// Lo llama el overlay (solo el de OBS, no la vista previa de la cabina).
// eco(): lo que contesta a un ping (por ejemplo, { rev } de lo último que recibió).
export function anunciar(room, info, eco = () => ({})) {
  const id = Math.random().toString(36).slice(2, 10);
  info = { ...info, version: VERSION_APP, obs: !!window.obsstudio };
  const contestar = (p, mandar) => { if (p?.id) mandar({ id: p.id, de: id, tipo: info.tipo, solo: info.solo || '', version: VERSION_APP, ...eco() }); };
  if (demo) {
    const bc = new BroadcastChannel(nombre(room));
    const decir = () => bc.postMessage({ id, ...info, at: Date.now() });
    decir(); setInterval(decir, 3000);
    bc.onmessage = e => {
      if (e.data?.pregunta) decir();
      if (e.data?.ping) contestar(e.data.ping, eco => bc.postMessage({ eco }));
    };
    return;
  }
  supa().then(sb => {
    const ch = sb.channel(nombre(room), { config: { presence: { key: id } } });
    ch.on('broadcast', { event: 'ping' }, ({ payload }) => contestar(payload, eco => ch.send({ type: 'broadcast', event: 'eco', payload: eco })));
    ch.subscribe(st => { if (st === 'SUBSCRIBED') ch.track({ ...info, at: Date.now() }); });
  });
}

// Lo llama la página de Transmisión: cuenta a las cabinas de la sala cómo va el en vivo de YouTube
// (estado, desde cuándo, salud de la señal, título). Nada secreto: ni clave ni permiso de Google.
export function avisarYoutube(room) {
  if (demo) { const bc = new BroadcastChannel(nombre(room)); return datos => bc.postMessage({ youtube: { ...datos, at: Date.now() } }); }
  const ch = supa().then(sb => { const c = sb.channel(nombre(room)); c.subscribe(); return c; });
  return datos => ch.then(c => c.send({ type: 'broadcast', event: 'youtube', payload: { ...datos, at: Date.now() } }));
}

// Lo llama la cabina: avisa con la lista de fuentes de OBS conectadas cada vez que cambia.
// onYoutube(datos): cómo va el en vivo de YouTube (si alguien tiene abierta la página de Transmisión).
// Devuelve ping(): pregunta a todas las fuentes y junta lo que contesten en ms milisegundos.
export function vigilar(room, onCambio, { onYoutube = () => {} } = {}) {
  const ecos = new Map(); // id del ping → lista de ecos
  const recibir = e => { if (e?.id && ecos.has(e.id)) ecos.get(e.id).push(e); };
  let mandarPing = () => {};
  if (demo) {
    const vistos = new Map();
    const bc = new BroadcastChannel(nombre(room));
    const avisa = () => { for (const [k, v] of vistos) if (Date.now() - v.at > 8000) vistos.delete(k); onCambio([...vistos.values()]); };
    bc.onmessage = e => {
      if (e.data?.eco) return recibir(e.data.eco);
      if (e.data?.youtube) return onYoutube(e.data.youtube);
      if (e.data?.id) { vistos.set(e.data.id, { ...e.data, at: Date.now() }); avisa(); }
    };
    bc.postMessage({ pregunta: true });
    setInterval(avisa, 3000);
    mandarPing = p => bc.postMessage({ ping: p });
  } else {
    const listo = supa().then(sb => {
      const ch = sb.channel(nombre(room));
      ch.on('presence', { event: 'sync' }, () => onCambio(Object.values(ch.presenceState()).flat()))
        .on('broadcast', { event: 'eco' }, ({ payload }) => recibir(payload))
        .on('broadcast', { event: 'youtube' }, ({ payload }) => onYoutube(payload || {}))
        .subscribe();
      return ch;
    });
    mandarPing = p => listo.then(ch => ch.send({ type: 'broadcast', event: 'ping', payload: p }));
  }
  return {
    // tambien(id): para mandar el mismo ping por otro camino (la conexión directa con OBS).
    ping(ms = 4000, tambien = () => {}) {
      const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      ecos.set(id, []);
      mandarPing({ id });
      tambien(id);
      return new Promise(res => setTimeout(() => { const l = ecos.get(id) || []; ecos.delete(id); res(l); }, ms));
    },
    // Para los ecos que llegan por otro camino (la conexión directa con OBS).
    recibir
  };
}
