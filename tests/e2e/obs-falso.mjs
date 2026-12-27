// Un OBS de mentira que habla obs-websocket 5, para probar la fuente "Cámaras" sin OBS de verdad.
// Tiene una escena "Culto" con dos cámaras y los gráficos; guarda cada orden que recibe.
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
const { WebSocketServer } = createRequire(import.meta.url)('ws');

const b64sha = s => createHash('sha256').update(s).digest('base64');

export function obsFalso({ puerto, clave }) {
  const ordenes = [];
  let transmite = false, servicio = { streamServiceType: 'rtmp_common', streamServiceSettings: { service: 'Twitch', key: '' } };
  const items = [
    { sceneItemId: 1, sourceName: 'Iriun 1', sceneItemEnabled: true, isGroup: false, t: { sourceWidth: 1280, sourceHeight: 720, positionX: 0, positionY: 0, alignment: 5, scaleX: 1.5, scaleY: 1.5, width: 1920, height: 1080, boundsType: 'OBS_BOUNDS_NONE', boundsWidth: 0, boundsHeight: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } },
    { sceneItemId: 2, sourceName: 'Iriun 2', sceneItemEnabled: false, isGroup: false, t: { sourceWidth: 1920, sourceHeight: 1080, positionX: 1300, positionY: 705, alignment: 5, scaleX: 0.29, scaleY: 0.29, width: 560, height: 315, boundsType: 'OBS_BOUNDS_NONE', boundsWidth: 0, boundsHeight: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } },
    { sceneItemId: 3, sourceName: 'Gráficos', sceneItemEnabled: true, isGroup: false, t: { sourceWidth: 1920, sourceHeight: 1080, positionX: 0, positionY: 0, alignment: 5, width: 1920, height: 1080, boundsType: 'OBS_BOUNDS_NONE' } }
  ];
  const resp = (type, data) => {
    ordenes.push({ type, data });
    const it = data?.sceneItemId && items.find(i => i.sceneItemId === data.sceneItemId);
    switch (type) {
      case 'GetCurrentProgramScene': return { sceneName: 'Culto', currentProgramSceneName: 'Culto' };
      case 'GetVideoSettings': return { baseWidth: 1920, baseHeight: 1080, outputWidth: 1280, outputHeight: 720 };
      case 'GetSourceScreenshot': return { imageData: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAASCAIAAAC1qksFAAAALElEQVR4XmM8YWPDQEvAREvDQWDUAoJgNIgIgtEgIghGg4ggGA0igoDmQQQABqkBZPnMcr4AAAAASUVORK5CYII=' };
      case 'GetInputList': return { inputs: [...items.filter(i => i.sourceName !== 'Gráficos').map(i => ({ inputName: i.sourceName, inputKind: 'dshow_input' })), { inputName: 'Cámara del coro', inputKind: 'dshow_input' }, { inputName: 'Mic/Aux', inputKind: 'wasapi_input_capture' }] };
      case 'GetSceneItemList': return { sceneItems: items.map(({ t, ...i }) => ({ ...i })) };
      case 'GetSceneItemTransform': return { sceneItemTransform: { ...it.t } };
      case 'SetSceneItemTransform': Object.assign(it.t, data.sceneItemTransform); return {};
      case 'GetStreamStatus': return { outputActive: transmite };
      case 'StartStream': if (transmite) throw new Error('Ya está transmitiendo'); transmite = true; return {};
      case 'StopStream': transmite = false; return {};
      case 'GetStreamServiceSettings': return servicio;
      case 'SetStreamServiceSettings': if (transmite) throw new Error('Output is active'); servicio = { streamServiceType: data.streamServiceType, streamServiceSettings: { ...data.streamServiceSettings } }; return {};
      case 'BroadcastCustomEvent': // como OBS: se reparte a todos los que pidieron avisos generales
        for (const c of wss.clients) if (c.subs & 1) c.send(JSON.stringify({ op: 5, d: { eventType: 'CustomEvent', eventIntent: 1, eventData: data.eventData } }));
        return {};
      case 'SetSceneItemEnabled': it.sceneItemEnabled = data.sceneItemEnabled; return {};
      default: throw new Error('No sé hacer ' + type);
    }
  };
  const wss = new WebSocketServer({ port: puerto, host: '127.0.0.1' });
  wss.on('connection', ws => {
    const salt = randomBytes(8).toString('base64'), challenge = randomBytes(8).toString('base64');
    ws.send(JSON.stringify({ op: 0, d: { obsWebSocketVersion: '5.5.0', rpcVersion: 1, authentication: { salt, challenge } } }));
    let ok = false;
    ws.on('message', raw => {
      const m = JSON.parse(raw);
      if (m.op === 1) {
        if (m.d.authentication !== b64sha(b64sha(clave + salt) + challenge)) return ws.close(4009, 'Authentication failed');
        ok = true; ws.subs = m.d.eventSubscriptions || 0; ws.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }));
      } else if (!ok) ws.close(4007);
      else if (m.op === 6) {
        const d = m.d;
        try { ws.send(JSON.stringify({ op: 7, d: { requestType: d.requestType, requestId: d.requestId, requestStatus: { result: true, code: 100 }, responseData: resp(d.requestType, d.requestData) } })); }
        catch (err) { ws.send(JSON.stringify({ op: 7, d: { requestType: d.requestType, requestId: d.requestId, requestStatus: { result: false, code: 600, comment: err.message } } })); }
      } else if (m.op === 8) {
        const results = m.d.requests.map(r => {
          try { return { requestType: r.requestType, requestId: r.requestId, requestStatus: { result: true, code: 100 }, responseData: resp(r.requestType, r.requestData) }; }
          catch (err) { return { requestType: r.requestType, requestId: r.requestId, requestStatus: { result: false, code: 600, comment: err.message } }; }
        });
        ws.send(JSON.stringify({ op: 9, d: { requestId: m.d.requestId, results } }));
      }
    });
  });
  return { ordenes, items, get transmite() { return transmite; }, get servicio() { return servicio; }, cerrar: () => new Promise(r => { for (const c of wss.clients) c.terminate(); wss.close(() => r()); }) };
}
