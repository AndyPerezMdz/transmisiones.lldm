// Lo que comparten la cabina (control.js) y sus partes (cabina/*.js): la sala, lo que está al aire (state)
// y unas cuantas cosas que cambian mientras la cabina está abierta (cab).
// state se importa "en vivo": cuando control.js lo reemplaza con setState(), todos ven el nuevo.
import { roomId, qs } from '../db.js';
import { normalizar as normalizarCamaras } from '../camaras.js';

// el('li', 'clase', 'texto'): un elemento con su clase y su texto.
export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export const room = roomId();
export const practica = qs.has('practica');
export const DEFAULT_SETTINGS = { bannerSeconds: 25, speakerSeconds: 0, location: '', showBanner: true, voiceLang: 'es-MX' };

// Lo que está al aire. Se guarda en la sala (rooms.state) y lo leen TVs y OBS.
export let state = { rev: 0, item: null, index: 0, blank: false, theme: '', tema: { subtema: '', puntos: [], punto: -1 }, letreros: {}, cola: [],
  speaker: { visible: false, tag: '', title: '', seq: 0, until: 0 }, speakers: [], cargos: [], avisos: [], orden: { pasos: [] },
  settings: { ...DEFAULT_SETTINGS }, history: [], subtitulos: { on: false, texto: '' } };
export function setState(nuevo) { state = nuevo; }

export const cab = {
  catalog: null,           // cantos y Biblia (se arma al abrir)
  soloVer: false,          // sin el papel Cabina: se ve, pero no se pone nada
  yoNombre: '',            // quien tiene la sesión abierta
  listening: false,        // ¿el micrófono de esta computadora está escuchando?
  oidoVisto: 0, oidoNombre: '', oidoVersion: '', ultimaVoz: 0, // el Oído en otra computadora
  registro: null,          // registro del culto de hoy
  envioDirecto: null,      // conexión directa con OBS (sin internet)
  sync: { status: '', message: '' }, // cómo va la subida a la nube
  saladeEquipo: null,      // equipo de la sala (para revisar sus cantos)
  results: [], sel: 0,      // lo que encontró el buscador y cuál está marcado
  fuentesCam: 0,
  fuentesObs: 0, obsVistoEn: 0, // fuentes de Gráficos de OBS abiertas y la última vez que hubo alguna           // cuántas fuentes "Cámaras" hay abiertas en OBS
  camCfg: normalizarCamaras(null) // acomodos de cámara (se diseñan en la página Cámaras)
};

// Funciones y constantes de control.js que usan las partes (para no importarse en círculo).
// control.js las conecta con getters: se leen cuando se usan, no al importar.
export const g = {};
export function conectar(cosas) { Object.defineProperties(g, Object.getOwnPropertyDescriptors(cosas)); }
