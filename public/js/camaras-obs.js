// Lo que hace la fuente "Cámaras" dentro de OBS: mover cada cámara a su ranura (con animación),
// prender las que se usan y apagar las demás; y contestar qué hay en OBS para la página de Cámaras.
import { conectarObs } from './obs-ws.js';
import { transformar, desdeTransform, mezclar } from './camaras.js';

// Sube cada vez que la fuente aprende algo nuevo: la página avisa si la de OBS es vieja (le falta Actualizar caché).
export const VERSION_CAMARAS = 5; // 5: puente con retos de un solo uso y PBKDF2 (obs-puente.js)
const ease = u => u * u * (3 - 2 * u);
// Dónde está ahora la cámara, como caja de arriba a la izquierda (aunque la hayan acomodado a mano, sin "bounds"),
// para que la animación salga de su lugar real.
function cajaActual(t) {
  const conBounds = t.boundsType && t.boundsType !== 'OBS_BOUNDS_NONE' && t.boundsWidth > 0;
  const w = conBounds ? t.boundsWidth : t.width, h = conBounds ? t.boundsHeight : t.height;
  const al = t.alignment ?? 5;
  return {
    positionX: al & 1 ? t.positionX : al & 2 ? t.positionX - w : t.positionX - w / 2,
    positionY: al & 4 ? t.positionY : al & 8 ? t.positionY - h : t.positionY - h / 2,
    boundsWidth: w, boundsHeight: h,
    cropLeft: t.cropLeft || 0, cropTop: t.cropTop || 0, cropRight: t.cropRight || 0, cropBottom: t.cropBottom || 0
  };
}
const espera = ms => new Promise(r => setTimeout(r, ms));

export function crearControlObs({ clave, puerto, onEstado }) {
  const obs = conectarObs({ clave, puerto, onEstado });
  let turno = Promise.resolve(); // un acomodo a la vez

  async function escena(camaras) {
    if (camaras.escena) return camaras.escena;
    const r = await obs.pedir('GetCurrentProgramScene');
    return r.sceneName || r.currentProgramSceneName;
  }
  async function lienzo() {
    const v = await obs.pedir('GetVideoSettings');
    return { w: v.baseWidth || 1920, h: v.baseHeight || 1080 };
  }
  async function itemsDe(sceneName) {
    const { sceneItems = [] } = await obs.pedir('GetSceneItemList', { sceneName });
    return sceneItems;
  }

  async function aplicarYa(acomodo, camaras) {
    const sceneName = await escena(camaras);
    const [items, canvas] = await Promise.all([itemsDe(sceneName), lienzo()]);
    const porNombre = new Map(items.map(i => [i.sourceName, i]));
    const usadas = new Set(), faltan = [], sinNombre = [], movs = [];
    for (const r of acomodo.ranuras) {
      const f = camaras.fuentes.find(x => x.id === r.fuente);
      const it = f?.obs && porNombre.get(f.obs);
      if (!f?.obs) { sinNombre.push(f?.nombre || 'Cámara'); continue; }
      if (!it) { faltan.push(f.obs); continue; }
      usadas.add(it.sceneItemId);
      const { sceneItemTransform: t } = await obs.pedir('GetSceneItemTransform', { sceneName, sceneItemId: it.sceneItemId });
      const src = { w: t.sourceWidth || 1920, h: t.sourceHeight || 1080 };
      movs.push({ it, desde: cajaActual(t), hacia: transformar(r, src, canvas), estaba: it.sceneItemEnabled });
    }
    const otras = [];
    if (acomodo.ocultarOtras) for (const f of camaras.fuentes) {
      const it = f.obs && porNombre.get(f.obs);
      if (it && !usadas.has(it.sceneItemId) && it.sceneItemEnabled) otras.push(it);
    }
    const poner = (m, t) => ({ requestType: 'SetSceneItemTransform', requestData: { sceneName, sceneItemId: m.it.sceneItemId, sceneItemTransform: t } });
    const prender = (it, on) => ({ requestType: 'SetSceneItemEnabled', requestData: { sceneName, sceneItemId: it.sceneItemId, sceneItemEnabled: on } });
    // Las que estaban apagadas aparecen ya en su lugar; las que estaban prendidas se deslizan.
    const nuevas = movs.filter(m => !m.estaba), visibles = movs.filter(m => m.estaba);
    if (nuevas.length) { await obs.lote(nuevas.map(m => poner(m, m.hacia))); await obs.lote(nuevas.map(m => prender(m.it, true))); }
    const pasos = camaras.anim === 'corte' ? 1 : Math.max(1, Math.round((camaras.duracion || 0) / 33));
    for (let i = 1; i <= pasos; i++) {
      const t0 = performance.now();
      if (visibles.length) await obs.lote(visibles.map(m => poner(m, i === pasos ? m.hacia : mezclar(m.desde, m.hacia, ease(i / pasos)))));
      if (i < pasos) await espera(Math.max(0, 33 - (performance.now() - t0)));
    }
    if (otras.length) await obs.lote(otras.map(it => prender(it, false)));
    return { escena: sceneName, movidas: movs.length, faltan, sinNombre, enEscena: items.filter(i => !i.isGroup).map(i => i.sourceName) };
  }

  return {
    obs,
    aplicar(acomodo, camaras) {
      const p = turno.then(() => aplicarYa(acomodo, camaras));
      turno = p.catch(() => {});
      return p;
    },
    // Contesta a la página de Cámaras.
    async responder(tipo, datos, camaras) {
      if (tipo === 'estado') {
        const out = { version: VERSION_CAMARAS, conectado: obs.listo, error: obs.listo ? '' : obs.error, codigo: obs.listo ? '' : obs.codigo, conClave: obs.conClave };
        if (obs.listo) { out.escena = await escena(camaras).catch(() => ''); const c = await lienzo().catch(() => null); if (c) out.lienzo = c; }
        return out;
      }
      if (!obs.listo) throw new Error(obs.error || 'La fuente “Cámaras” no está conectada a OBS.');
      if (tipo === 'fuentes') {
        const sceneName = await escena(camaras);
        const items = await itemsDe(sceneName);
        // Todas las fuentes de OBS (aunque estén en otra escena), sin las de puro audio.
        const { inputs = [] } = await obs.pedir('GetInputList').catch(() => ({}));
        const audio = /wasapi|coreaudio|pulse|alsa|jack|audio_line|sck_audio/i;
        return { escena: sceneName, nombres: items.filter(i => !i.isGroup).map(i => i.sourceName),
          todas: inputs.filter(i => !audio.test(i.inputKind || '')).map(i => i.inputName) };
      }
      if (tipo === 'foto') {
        // Una imagen chica de la cámara, para verla en la página de Cámaras mientras se acomoda.
        const r = await obs.pedir('GetSourceScreenshot', { sourceName: datos.nombre, imageFormat: 'jpg', imageWidth: 480, imageCompressionQuality: 55 });
        return { url: r.imageData };
      }
      if (tipo === 'leer') {
        const sceneName = await escena(camaras);
        const [items, canvas] = await Promise.all([itemsDe(sceneName), lienzo()]);
        const ranuras = [];
        for (const f of camaras.fuentes) {
          const it = f.obs && items.find(i => i.sourceName === f.obs);
          if (!it || !it.sceneItemEnabled) continue;
          const { sceneItemTransform: t } = await obs.pedir('GetSceneItemTransform', { sceneName, sceneItemId: it.sceneItemId });
          ranuras.push({ fuente: f.id, ...desdeTransform(t, canvas) });
        }
        return { escena: sceneName, ranuras };
      }
      if (tipo === 'obs') {
        // Transmisión a YouTube desde la página Transmisión: solo estas órdenes de OBS (la clave viaja cifrada).
        const PERMITIDAS = ['GetStreamStatus', 'StartStream', 'StopStream', 'SetStreamServiceSettings', 'GetStreamServiceSettings'];
        if (!PERMITIDAS.includes(datos?.req)) throw new Error('Esa orden de OBS no está permitida.');
        return obs.pedir(datos.req, datos.data || {});
      }
      throw new Error('Pregunta desconocida: ' + tipo);
    }
  };
}
