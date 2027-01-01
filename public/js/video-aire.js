// Video de YouTube en pantalla completa (Cabina → Video). Sale en los Gráficos de OBS y en las TVs.
// state.video = { id, titulo, inicio, seq } o null.
//   inicio: a qué hora empieza (ms). Si ya pasó, cada pantalla entra en el segundo que va (si OBS se recarga a la
//   mitad, sigue donde iba); si todavía no llega, espera y arranca sola a esa hora.
// Solo se aceptan ids de YouTube (11 letras, números, - y _): nada de lo que se pegue llega al HTML.

const ID = /^[A-Za-z0-9_-]{11}$/;
// Lo que se pegue: el enlace (watch?v=, youtu.be/, /embed/, /live/, /shorts/) o el código de inserción completo.
export function idDeYoutube(texto) {
  const t = String(texto || '').trim();
  if (ID.test(t)) return t;
  const src = t.match(/src\s*=\s*["']([^"']+)["']/i)?.[1] || t;
  let u;
  try { u = new URL(src.startsWith('http') ? src : 'https://' + src); } catch { return null; }
  if (!/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/i.test(u.hostname)) return null;
  const id = u.hostname.endsWith('youtu.be') ? u.pathname.slice(1).split('/')[0]
    : u.searchParams.get('v') || u.pathname.match(/\/(?:embed|live|shorts|v)\/([^/?#]+)/)?.[1];
  return ID.test(id || '') ? id : null;
}
// El título, si viene en el código de inserción (title="…").
export const tituloDeCodigo = texto => (String(texto || '').match(/title\s*=\s*["']([^"']{1,200})["']/i)?.[1] || '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

// "23:09" → la próxima vez que sea esa hora (hoy; si ya pasó hace más de 6 horas, mañana).
export function horaAInicio(hhmm, ahora = Date.now()) {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const d = new Date(ahora); d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (ahora - d.getTime() > 6 * 3600e3) d.setDate(d.getDate() + 1);
  return d.getTime();
}

// silencio: sin sonido (las TVs y las vistas previas; el sonido sale por OBS).
// arriba: encima de todo (TVs); si no, hasta abajo, y los logos de OBS siguen encima (los letreros se esconden).
export function crearCapaVideo(contenedor, { silencio = false, arriba = false } = {}) {
  const capa = document.createElement('div');
  capa.className = 'capa-video' + (arriba ? ' arriba' : '');
  if (arriba) contenedor.append(capa); else contenedor.prepend(capa);
  let clave = null, espera = null, terminado = null;

  function quitar() { clearTimeout(espera); clave = null; capa.replaceChildren(); capa.classList.remove('on'); contenedor.classList?.remove('con-video'); }
  function arrancar(v) {
    const seg = Math.max(0, Math.floor((Date.now() - v.inicio) / 1000));
    const f = document.createElement('iframe');
    f.allow = 'autoplay; encrypted-media; picture-in-picture';
    f.title = v.titulo || 'Video';
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    f.src = `https://www.youtube.com/embed/${v.id}?autoplay=1&controls=0&rel=0&modestbranding=1&playsinline=1&iv_load_policy=3&enablejsapi=1`
      + `&origin=${encodeURIComponent(location.origin)}&start=${seg}${silencio ? '&mute=1' : ''}`;
    // Para saber cuándo termina (y quitar la pantalla final de YouTube con sus sugerencias).
    f.addEventListener('load', () => { try { f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*'); } catch {} });
    capa.replaceChildren(f);
    capa.classList.add('on'); contenedor.classList?.add('con-video');
  }
  addEventListener('message', e => {
    if (!/youtube(-nocookie)?\.com$/.test(new URL(e.origin || 'http://x').hostname)) return;
    let d; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
    const estado = d?.event === 'onStateChange' ? d.info : d?.event === 'infoDelivery' ? d.info?.playerState : undefined;
    if (estado === 0 && clave) { terminado = clave; quitar(); } // 0 = terminó
  });

  return {
    capa,
    pintar(v) {
      if (!v?.id || !ID.test(v.id) || typeof v.inicio !== 'number') return quitar();
      const k = v.id + '|' + v.inicio + '|' + (v.seq || 0);
      if (k === clave || k === terminado) return;
      quitar(); clave = k;
      const falta = v.inicio - Date.now();
      if (falta > 0) {
        // Todavía no es hora: se revisa seguido (un setTimeout muy largo se puede atrasar si la computadora se duerme).
        const revisar = () => { if (clave !== k) return; if (Date.now() >= v.inicio) arrancar(v); else espera = setTimeout(revisar, Math.min(1000, v.inicio - Date.now())); };
        espera = setTimeout(revisar, Math.min(1000, falta));
      } else arrancar(v);
    }
  };
}
