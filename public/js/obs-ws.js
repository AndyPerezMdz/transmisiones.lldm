// Cliente mínimo de obs-websocket 5 (viene dentro de OBS 28 o más nuevo).
// Se usa desde la fuente de Navegador "Cámaras" que está dentro de OBS: ahí localhost es la misma
// computadora, así que el navegador sí deja conectarse aunque la página sea https.
async function sha256b64(texto) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return btoa(String.fromCharCode(...new Uint8Array(h)));
}

// eventos: qué avisos de OBS se quieren (1 = generales, donde llegan los CustomEvent); onEvento(tipo, datos).
export function conectarObs({ puerto = 4455, clave = '', host = '127.0.0.1', onEstado = () => {}, eventos = 0, onEvento = () => {} } = {}) {
  let ws = null, listo = false, n = 0, reintento = null, cerrado = false, ultimoError = '', codigo = '';
  const pendientes = new Map();
  const estado = (e, extra) => { onEstado(e, extra); };

  function abrir() {
    clearTimeout(reintento);
    try { ws = new WebSocket(`ws://${host}:${puerto}`); } catch (err) { ultimoError = err.message; return programar(); }
    ws.onmessage = async ev => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.op === 0) { // Hello
        const ident = { rpcVersion: 1, eventSubscriptions: eventos };
        if (m.d.authentication) {
          if (!clave) { ultimoError = 'OBS pide contraseña y el enlace no la trae'; codigo = 'sin-clave'; estado('sin-clave'); ws.close(); return; }
          const { challenge, salt } = m.d.authentication;
          ident.authentication = await sha256b64(await sha256b64(clave + salt) + challenge);
        }
        ws.send(JSON.stringify({ op: 1, d: ident }));
      } else if (m.op === 2) { listo = true; ultimoError = ''; codigo = ''; estado('conectado'); }
      else if (m.op === 5) { try { onEvento(m.d.eventType, m.d.eventData || {}); } catch (err) { console.warn(err); } }
      else if (m.op === 7) {
        const p = pendientes.get(m.d.requestId); if (!p) return;
        pendientes.delete(m.d.requestId);
        if (m.d.requestStatus?.result) p.res(m.d.responseData || {});
        else p.rej(new Error(m.d.requestStatus?.comment || 'OBS no aceptó: ' + m.d.requestType));
      } else if (m.op === 9) {
        const p = pendientes.get(m.d.requestId); if (!p) return;
        pendientes.delete(m.d.requestId); p.res(m.d.results || []);
      }
    };
    ws.onclose = ev => {
      listo = false;
      for (const p of pendientes.values()) p.rej(new Error('Se cerró la conexión con OBS'));
      pendientes.clear();
      if (ev.code === 4009) { ultimoError = 'La contraseña del servidor WebSocket no coincide'; codigo = 'clave-mala'; estado('clave-mala'); }
      else if (codigo !== 'sin-clave') { ultimoError = 'No se pudo conectar con OBS (¿está activado el servidor WebSocket?)'; codigo = 'sin-obs'; }
      if (ev.code !== 4009) estado('desconectado');
      programar();
    };
    ws.onerror = () => {};
  }
  function programar() { if (!cerrado) reintento = setTimeout(abrir, 4000); }
  abrir();

  function enviar(op, d, id) {
    if (!listo) return Promise.reject(new Error(ultimoError || 'OBS no está conectado'));
    return new Promise((res, rej) => {
      pendientes.set(id, { res, rej });
      ws.send(JSON.stringify({ op, d }));
      setTimeout(() => { if (pendientes.has(id)) { pendientes.delete(id); rej(new Error('OBS no respondió')); } }, 6000);
    });
  }
  return {
    get listo() { return listo; },
    get error() { return ultimoError; },
    get codigo() { return codigo; },
    conClave: !!clave,
    pedir(requestType, requestData = {}) { const id = 'r' + ++n; return enviar(6, { requestType, requestId: id, requestData }, id); },
    // Varias órdenes de un jalón (más rápido para animar).
    lote(reqs) {
      const id = 'b' + ++n;
      return enviar(8, { requestId: id, haltOnFailure: false, executionType: 0, requests: reqs.map((r, i) => ({ requestId: 'x' + i, ...r })) }, id);
    },
    cerrar() { cerrado = true; ws?.close(); }
  };
}
