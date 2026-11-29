// Enlace entre el "oído" (la computadora que tiene el micrófono) y la cabina.
// No viaja audio: solo el texto que reconoció y el nivel del micrófono.
// Con Supabase usa un canal de Realtime (broadcast); en modo de prueba, BroadcastChannel
// entre pestañas del mismo navegador.
import { demo, supa } from './db.js';

export function createOidoLink(room, onMessage) {
  const name = 'oido-' + room;
  if (demo) {
    const bc = new BroadcastChannel(name);
    bc.onmessage = e => onMessage(e.data || {});
    return { send: msg => bc.postMessage(msg), close: () => bc.close(), ready: Promise.resolve() };
  }
  // Canal privado: solo los miembros del equipo de la sala pueden mandar o recibir (reglas en realtime.messages).
  let channel = null, queue = [], reintento = null;
  const conectar = () => supa().then(async sb => {
    await sb.realtime.setAuth?.();
    const viejo = channel; channel = null;
    if (viejo) sb.removeChannel(viejo);
    const ch = channel = sb.channel(name, { config: { private: true, broadcast: { self: false, ack: false } } });
    ch.on('broadcast', { event: 'm' }, ({ payload }) => onMessage(payload || {}))
      .subscribe(status => {
        if (ch !== channel) return;
        if (status === 'SUBSCRIBED') { for (const m of queue) ch.send({ type: 'broadcast', event: 'm', payload: m }); queue = []; }
        else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) { clearTimeout(reintento); reintento = setTimeout(conectar, 5000); }
      });
  });
  const ready = conectar();
  addEventListener('online', conectar);
  return {
    send(msg) {
      if (channel?.state === 'joined') channel.send({ type: 'broadcast', event: 'm', payload: msg });
      else if (msg.t === 'voz') queue.push(msg); // lo importante no se pierde mientras conecta
    },
    close() { channel?.unsubscribe(); },
    ready
  };
}
