// YouTube: entrar con la cuenta del canal (Google), programar el en vivo, sacar la clave para OBS y
// empezar o terminar el en vivo. El permiso de Google se queda solo en este navegador (en esta pestaña,
// una hora); no se guarda en la base. En modo demo se usa un YouTube de mentira.
import { YT_CLIENT_ID } from '../config.js';
import { demo } from './db.js';

const API = 'https://www.googleapis.com/youtube/v3/';
const ALCANCE = 'https://www.googleapis.com/auth/youtube';
const TOKEN_KEY = 'cabina-yt-token';
export const STREAM_TITULO = 'Cabina en Vivo';
export const ytDisponible = () => demo || !!YT_CLIENT_ID;

let token = (() => { try { const t = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null'); return t && t.vence > Date.now() + 60000 ? t : null; } catch { return null; } })();
export const conectado = () => demo ? !!sessionStorage.getItem('yt-demo') : !!token && token.vence > Date.now() + 30000;
export function salir() { token = null; try { sessionStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem('yt-demo'); } catch {} }
// Salir de verdad: además de olvidarlo aquí, le dice a Google que retire el permiso (se vuelve a pedir al entrar).
export async function cerrarSesion() {
  const t = token?.acceso;
  salir();
  if (!t || demo) return;
  try { const google = window.google?.accounts?.oauth2 ? window.google : await cargarGis(); await new Promise(res => google.accounts.oauth2.revoke(t, res)); } catch {}
}

// ---------- Entrar con Google (Google Identity Services) ----------
let gis = null;
function cargarGis() {
  return gis ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(window.google); s.onerror = () => { gis = null; rej(new Error('No se pudo cargar el inicio de sesión de Google (¿hay internet?).')); };
    document.head.append(s);
  });
}
// Se carga al abrir la página: así, al dar clic en Entrar, la ventana de Google abre sin que el navegador la bloquee.
export function precargar() { if (!demo && YT_CLIENT_ID) cargarGis().catch(() => {}); }
// Hay que llamarla desde un clic (abre la ventana de Google).
export async function entrar({ elegirCuenta = false } = {}) {
  if (demo) { sessionStorage.setItem('yt-demo', '1'); return; }
  const google = window.google?.accounts?.oauth2 ? window.google : await cargarGis();
  return new Promise((res, rej) => {
    const cliente = google.accounts.oauth2.initTokenClient({
      client_id: YT_CLIENT_ID, scope: ALCANCE,
      callback: r => {
        if (r.error) return rej(new Error(r.error === 'access_denied' ? 'No se dio permiso en Google.' : 'Google: ' + (r.error_description || r.error)));
        token = { acceso: r.access_token, vence: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
        try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify(token)); } catch {}
        res();
      },
      error_callback: e => rej(new Error(e?.type === 'popup_closed' ? 'Se cerró la ventana de Google.' : e?.type === 'popup_failed_to_open' ? 'El navegador bloqueó la ventana de Google: permite las ventanas emergentes de este sitio.' : 'No se pudo entrar con Google.'))
    });
    cliente.requestAccessToken({ prompt: elegirCuenta ? 'select_account consent' : '' });
  });
}

async function api(ruta, { method = 'GET', body, query = {}, upload } = {}) {
  if (!conectado()) throw Object.assign(new Error('Entra con la cuenta de YouTube (el permiso dura una hora).'), { code: 'sin-sesion' });
  const url = new URL((upload ? 'https://www.googleapis.com/upload/youtube/v3/' : API) + ruta);
  for (const [k, v] of Object.entries(query)) if (v != null) url.searchParams.set(k, v);
  const r = await fetch(url, { method, headers: { Authorization: 'Bearer ' + token.acceso, ...(body && !upload ? { 'Content-Type': 'application/json' } : {}), ...(upload ? { 'Content-Type': upload } : {}) },
    body: upload ? body : body ? JSON.stringify(body) : undefined });
  if (r.status === 204) return {};
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const razon = j.error?.errors?.[0]?.reason || '';
    if (r.status === 401) { salir(); throw Object.assign(new Error('Se venció el permiso de YouTube: vuelve a entrar.'), { code: 'sin-sesion' }); }
    throw Object.assign(new Error(TRADUCE[razon] || j.error?.message || 'YouTube contestó con un error.'), { code: razon });
  }
  return j;
}
const TRADUCE = {
  liveStreamingNotEnabled: 'Este canal todavía no tiene activado el en vivo. En studio.youtube.com → Crear → Emitir en vivo (la primera vez tarda hasta 24 horas).',
  insufficientLivePermissions: 'Esta cuenta no puede hacer en vivos en este canal.',
  invalidTransition: 'YouTube todavía no recibe la señal de OBS. Manda la señal y espera a que diga que llega bien.',
  redundantTransition: 'Ya estaba así.',
  quotaExceeded: 'Se acabó la cuota diaria de YouTube de la app. Mañana se renueva; mientras, hazlo en YouTube Studio.',
  invalidScheduledStartTime: 'La hora del en vivo debe ser en el futuro.',
  userRequestsExceedRateLimit: 'Demasiadas peticiones seguidas a YouTube: espera unos segundos.'
};

// ---------- YouTube de mentira (modo demo y pruebas) ----------
const falso = { canal: { titulo: 'Canal de prueba', foto: '' }, envivos: [], stream: { id: 's1', server: 'rtmps://a.rtmps.youtube.com:443/live2', key: 'demo-abcd-1234', salud: 'noData', estado: 'ready' } };
if (demo) window.ytFalso = falso;

// ---------- Lo que usa la página ----------
export async function miCanal() {
  if (demo) return falso.canal;
  const j = await api('channels', { query: { part: 'snippet', mine: 'true' } });
  const c = j.items?.[0];
  if (!c) throw new Error('Esa cuenta no tiene canal de YouTube.');
  return { titulo: c.snippet.title, foto: c.snippet.thumbnails?.default?.url || '' };
}

// La "transmisión" de YouTube a la que manda OBS (una fija para el canal: la clave nunca cambia).
const streamDe = s => ({ id: s.id, server: s.cdn?.ingestionInfo?.rtmpsIngestionAddress || s.cdn?.ingestionInfo?.ingestionAddress,
  key: s.cdn?.ingestionInfo?.streamName, salud: s.status?.healthStatus?.status || 'noData', estado: s.status?.streamStatus || '' });
export async function streamFijo() {
  if (demo) return { ...falso.stream };
  const j = await api('liveStreams', { query: { part: 'id,snippet,cdn,status,contentDetails', mine: 'true', maxResults: 50 } });
  const s = (j.items || []).find(x => x.snippet?.title === STREAM_TITULO && x.contentDetails?.isReusable);
  if (s) return streamDe(s);
  const nuevo = await api('liveStreams', { method: 'POST', query: { part: 'snippet,cdn,contentDetails,status' },
    body: { snippet: { title: STREAM_TITULO, description: 'Clave fija de Cabina en Vivo (no la borres).' },
      cdn: { ingestionType: 'rtmp', resolution: 'variable', frameRate: 'variable' }, contentDetails: { isReusable: true } } });
  return streamDe(nuevo);
}
export async function saludStream(id) {
  if (demo) return { ...falso.stream };
  const j = await api('liveStreams', { query: { part: 'id,cdn,status', id } });
  return j.items?.[0] ? streamDe(j.items[0]) : null;
}

const envivoDe = b => ({ id: b.id, titulo: b.snippet?.title || '', descripcion: b.snippet?.description || '', inicio: b.snippet?.scheduledStartTime || '',
  empezo: b.snippet?.actualStartTime || '', estado: b.status?.lifeCycleStatus || '', privacidad: b.status?.privacyStatus || '',
  stream: b.contentDetails?.boundStreamId || '', foto: b.snippet?.thumbnails?.medium?.url || '', terminarSolo: !!b.contentDetails?.enableAutoStop });
// Los en vivo programados y el que está al aire.
export async function proximos() {
  if (demo) return falso.envivos.filter(e => e.estado !== 'complete').map(e => ({ ...e }));
  const [a, b] = await Promise.all(['active', 'upcoming'].map(st => api('liveBroadcasts', { query: { part: 'id,snippet,status,contentDetails', broadcastStatus: st, maxResults: 25 } })));
  return [...(a.items || []), ...(b.items || [])].map(envivoDe).sort((x, y) => String(x.inicio).localeCompare(String(y.inicio)));
}
export async function envivo(id) {
  if (demo) { const e = falso.envivos.find(x => x.id === id); return e ? { ...e } : null; }
  const j = await api('liveBroadcasts', { query: { part: 'id,snippet,status,contentDetails', id } });
  return j.items?.[0] ? envivoDe(j.items[0]) : null;
}

// Programa un en vivo y lo engancha a la transmisión fija. Empieza con el botón (no solo).
// terminarSolo: YouTube termina el en vivo cuando OBS deja de mandar la señal (aunque se haya vencido el permiso de Google).
export async function programar({ titulo, descripcion = '', inicio, privacidad = 'public', terminarSolo = true }, streamId) {
  if (demo) {
    const e = { id: 'v' + (falso.envivos.length + 1), titulo, descripcion, inicio, empezo: '', estado: 'ready', privacidad, stream: streamId, foto: '', terminarSolo };
    falso.envivos.push(e); return { ...e };
  }
  const b = await api('liveBroadcasts', { method: 'POST', query: { part: 'snippet,status,contentDetails' },
    body: { snippet: { title: titulo.slice(0, 100), description: descripcion.slice(0, 4900), scheduledStartTime: new Date(inicio).toISOString() },
      status: { privacyStatus: privacidad, selfDeclaredMadeForKids: false },
      contentDetails: { enableAutoStart: false, enableAutoStop: !!terminarSolo, enableDvr: true, recordFromStart: true, monitorStream: { enableMonitorStream: false } } } });
  const enganchado = await api('liveBroadcasts/bind', { method: 'POST', query: { id: b.id, part: 'id,snippet,status,contentDetails', streamId } });
  return envivoDe(enganchado);
}
export async function miniatura(id, archivo) {
  if (demo) return;
  await api('thumbnails/set', { method: 'POST', query: { videoId: id }, upload: archivo.type || 'image/jpeg', body: archivo });
}
// estado: 'live' (empezar) o 'complete' (terminar).
export async function cambiar(id, estado) {
  if (demo) {
    const e = falso.envivos.find(x => x.id === id);
    if (estado === 'live' && falso.stream.estado !== 'active') throw Object.assign(new Error(TRADUCE.invalidTransition), { code: 'invalidTransition' });
    e.estado = estado; if (estado === 'live') e.empezo = new Date().toISOString();
    return { ...e };
  }
  const b = await api('liveBroadcasts/transition', { method: 'POST', query: { broadcastStatus: estado, id, part: 'id,snippet,status,contentDetails' } });
  return envivoDe(b);
}
export const enlaceVer = id => 'https://www.youtube.com/watch?v=' + id;
export const enlaceStudio = id => 'https://studio.youtube.com/video/' + id + '/livestreaming';
