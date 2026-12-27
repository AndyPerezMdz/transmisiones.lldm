// Acomodos de cámara: dónde va cada cámara en la transmisión, con su marco y su fondo.
// - Lo guarda Diseño en design.camaras (papel Diseño).
// - La cabina elige cuál está al aire en state.camaras (papel Cabina).
// - El overlay de OBS dibuja el marco (encima de las cámaras), el fondo (debajo) y la guía de encuadre,
//   y la fuente "Cámaras" mueve las cámaras de verdad por obs-websocket (ver obs-ws.js).
// Todo se mide en un lienzo de 1920 × 1080, igual que los letreros.
export const W = 1920, H = 1080;

// Acomodos base. Cada ranura dice qué cámara va (por orden: 0 = la primera) y su rectángulo.
export const PLANTILLAS = {
  completa: { nombre: 'Una cámara', hint: 'Pantalla completa', ranuras: [[0, 0, 0, 1920, 1080]] },
  recuadro: { nombre: 'Con recuadro', hint: 'Grande y una chica en la esquina', ranuras: [[0, 0, 0, 1920, 1080], [1, 1300, 705, 560, 315]] },
  lado: { nombre: 'Lado a lado', hint: 'Dos cámaras, mitad y mitad', ranuras: [[0, 0, 0, 960, 1080], [1, 960, 0, 960, 1080]] },
  ladoMarco: { nombre: 'Lado a lado con marco', hint: 'Dos cámaras 16:9 con espacio alrededor', ranuras: [[0, 60, 292, 880, 495], [1, 980, 292, 880, 495]],
    marco: { tipo: 'linea' }, fondo: { tipo: 'color' } },
  grandeDos: { nombre: 'Una grande y dos chicas', hint: 'La principal y dos a la derecha', ranuras: [[0, 60, 180, 1260, 709], [1, 1360, 180, 500, 281], [2, 1360, 500, 500, 281]],
    marco: { tipo: 'linea' }, fondo: { tipo: 'color' } },
  cuatro: { nombre: 'Cuatro cuadros', hint: 'Cuatro cámaras en cuadrícula', ranuras: [[0, 0, 0, 960, 540], [1, 960, 0, 960, 540], [2, 0, 540, 960, 540], [3, 960, 540, 960, 540]] },
  conTexto: { nombre: 'Cámara y espacio para texto', hint: 'La cámara a la izquierda; a la derecha caben los letreros', ranuras: [[0, 60, 225, 1120, 630]],
    marco: { tipo: 'linea' }, fondo: { tipo: 'color' } }
};

export const MARCO_BASE = { tipo: 'ninguno', color: '#e6c77d', grosor: 6, radio: 0, sombra: true, imagen: null };
export const FONDO_BASE = { tipo: 'ninguno', color: '#101114', imagen: null };
export const GUIA_BASE = { seguro: true, letreros: true, centro: true, imagen: null, opacidad: 60 };
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const nuevoId = p => p + Math.random().toString(36).slice(2, 8);

export function ranuraLimpia(r = {}, fuentes = []) {
  const w = clamp(Math.round(num(r.w, 960)), 40, 3840), h = clamp(Math.round(num(r.h, 540)), 40, 2160);
  return {
    fuente: fuentes.some(f => f.id === r.fuente) ? r.fuente : fuentes[0]?.id || '',
    x: clamp(Math.round(num(r.x, 0)), -1900, 1900), y: clamp(Math.round(num(r.y, 0)), -1060, 1060), w, h,
    zoom: clamp(num(r.zoom, 1), 1, 4), fx: clamp(num(r.fx, 0.5), 0, 1), fy: clamp(num(r.fy, 0.5), 0, 1)
  };
}
export function acomodoLimpio(a = {}, fuentes = []) {
  return {
    id: typeof a.id === 'string' && a.id ? a.id : nuevoId('a'),
    nombre: String(a.nombre || 'Acomodo').slice(0, 40),
    plantilla: PLANTILLAS[a.plantilla] ? a.plantilla : '',
    ranuras: (Array.isArray(a.ranuras) ? a.ranuras : []).slice(0, 8).map(r => ranuraLimpia(r, fuentes)),
    marco: { ...MARCO_BASE, ...(isObj(a.marco) ? a.marco : {}) },
    fondo: { ...FONDO_BASE, ...(isObj(a.fondo) ? a.fondo : {}) },
    ocultarOtras: a.ocultarOtras !== false
  };
}
// Lo guardado (o nada) → un objeto completo y seguro de usar.
export function normalizar(c) {
  const src = isObj(c) ? c : {};
  let fuentes = (Array.isArray(src.fuentes) ? src.fuentes : []).slice(0, 8)
    .map((f, i) => ({ id: typeof f?.id === 'string' && f.id ? f.id : 'c' + (i + 1), nombre: String(f?.nombre || 'Cámara ' + (i + 1)).slice(0, 30), obs: String(f?.obs || '').slice(0, 120) }));
  if (!fuentes.length) fuentes = [{ id: 'c1', nombre: 'Cámara 1', obs: '' }, { id: 'c2', nombre: 'Cámara 2', obs: '' }];
  return {
    fuentes,
    acomodos: (Array.isArray(src.acomodos) ? src.acomodos : []).slice(0, 20).map(a => acomodoLimpio(a, fuentes)),
    guia: { ...GUIA_BASE, ...(isObj(src.guia) ? src.guia : {}) },
    anim: src.anim === 'corte' ? 'corte' : 'suave',
    duracion: clamp(num(src.duracion, 500), 0, 2000),
    escena: String(src.escena || '').slice(0, 120),
    prueba: isObj(src.prueba) ? src.prueba : null
  };
}
// Un acomodo nuevo a partir de una plantilla base (las cámaras que falten se agregan).
export function desdePlantilla(id, camaras) {
  if (!PLANTILLAS[id]) id = 'completa';
  const p = PLANTILLAS[id];
  const faltan = Math.max(...p.ranuras.map(r => r[0])) + 1 - camaras.fuentes.length;
  for (let i = 0; i < faltan; i++) {
    const n = camaras.fuentes.length + 1;
    camaras.fuentes.push({ id: nuevoId('c'), nombre: 'Cámara ' + n, obs: '' });
  }
  return acomodoLimpio({
    nombre: p.nombre, plantilla: id,
    ranuras: p.ranuras.map(([i, x, y, w, h]) => ({ fuente: camaras.fuentes[i].id, x, y, w, h })),
    marco: p.marco, fondo: p.fondo
  }, camaras.fuentes);
}

// ---------- Cuentas para OBS ----------
// Qué parte de la cámara se ve en una ranura: llena el rectángulo sin deformar (recorta lo que sobra),
// con acercamiento (zoom) y el punto que queda al centro (fx, fy).
export function vista(r, src) {
  const a = r.w / r.h;
  let vw = src.w / src.h > a ? src.h * a : src.w, vh = vw / a;
  vw /= r.zoom || 1; vh /= r.zoom || 1;
  const left = clamp((r.fx ?? 0.5) * src.w - vw / 2, 0, src.w - vw);
  const top = clamp((r.fy ?? 0.5) * src.h - vh / 2, 0, src.h - vh);
  return { left, top, vw, vh };
}
// Ranura (en 1920 × 1080) + tamaño real de la cámara + lienzo de OBS → transformación de OBS.
export function transformar(r, src, lienzo = { w: W, h: H }) {
  const kx = lienzo.w / W, ky = lienzo.h / H;
  const { left, top, vw, vh } = vista(r, src);
  const cropLeft = Math.round(left), cropTop = Math.round(top);
  return {
    positionX: Math.round(r.x * kx * 100) / 100, positionY: Math.round(r.y * ky * 100) / 100, rotation: 0,
    alignment: 5, // arriba a la izquierda
    boundsType: 'OBS_BOUNDS_STRETCH', boundsAlignment: 0,
    boundsWidth: Math.max(1, Math.round(r.w * kx * 100) / 100), boundsHeight: Math.max(1, Math.round(r.h * ky * 100) / 100),
    cropLeft, cropTop,
    cropRight: Math.max(0, Math.round(src.w - left - vw)), cropBottom: Math.max(0, Math.round(src.h - top - vh))
  };
}
// Lo contrario: lo que ya acomodaron a mano en OBS → una ranura.
export function desdeTransform(t, lienzo = { w: W, h: H }) {
  const kx = W / lienzo.w, ky = H / lienzo.h;
  const conBounds = t.boundsType && t.boundsType !== 'OBS_BOUNDS_NONE';
  const w = conBounds ? t.boundsWidth : t.width, h = conBounds ? t.boundsHeight : t.height;
  const al = t.alignment ?? 5;
  const x = al & 1 ? t.positionX : al & 2 ? t.positionX - w : t.positionX - w / 2;
  const y = al & 4 ? t.positionY : al & 8 ? t.positionY - h : t.positionY - h / 2;
  const sw = t.sourceWidth || 1920, sh = t.sourceHeight || 1080;
  const cl = t.cropLeft || 0, cr = t.cropRight || 0, ct = t.cropTop || 0, cb = t.cropBottom || 0;
  const vw = Math.max(1, sw - cl - cr), vh = Math.max(1, sh - ct - cb);
  const a = w / h, completo = sw / sh > a ? sh * a : sw;
  return {
    x: Math.round(x * kx), y: Math.round(y * ky), w: Math.round(w * kx), h: Math.round(h * ky),
    zoom: clamp(Math.round(completo / vw * 100) / 100, 1, 4),
    fx: clamp(Math.round((cl + vw / 2) / sw * 1000) / 1000, 0, 1), fy: clamp(Math.round((ct + vh / 2) / sh * 1000) / 1000, 0, 1)
  };
}
// Paso intermedio de una animación entre dos transformaciones (u de 0 a 1).
export function mezclar(a, b, u) {
  const out = { ...b };
  for (const k of ['positionX', 'positionY', 'boundsWidth', 'boundsHeight', 'cropLeft', 'cropTop', 'cropRight', 'cropBottom']) {
    const v = (a[k] ?? b[k]) + (b[k] - (a[k] ?? b[k])) * u;
    out[k] = k.startsWith('crop') ? Math.round(v) : Math.round(v * 100) / 100;
  }
  return out;
}

// "Probar en OBS" se apaga sola a los 20 minutos: si nadie la quita, no se queda en la transmisión del culto.
export const PRUEBA_DURA = 20 * 60 * 1000;
export const pruebaVigente = (p, ahora = Date.now()) => !!p?.acomodo && ahora - (p.at || 0) < PRUEBA_DURA;
// ¿Manda la prueba sobre lo que se eligió en la cabina? (la cabina siempre elige con una hora posterior a la prueba)
export const mandaLaPrueba = (state, camaras, ahora = Date.now()) => {
  const s = state?.camaras, p = camaras?.prueba;
  return pruebaVigente(p, ahora) && (!s?.at || (p.at || 0) > s.at);
};

// Cuál acomodo está al aire: el último que se eligió, ya sea desde la cabina o con "Probar en OBS".
export function acomodoActivo(state, camaras, ahora = Date.now()) {
  const s = state?.camaras, p = camaras?.prueba;
  const usarPrueba = mandaLaPrueba(state, camaras, ahora);
  if (usarPrueba) {
    // "Probar en OBS" trae sus propias cámaras (pueden ser cambios que aún no se guardan).
    const fuentes = Array.isArray(p.fuentes) && p.fuentes.length ? normalizar({ fuentes: p.fuentes }).fuentes : camaras.fuentes;
    return { acomodo: acomodoLimpio(p.acomodo, fuentes), seq: 'p' + p.at, at: p.at || 0, fuentes };
  }
  const a = camaras?.acomodos.find(x => x.id === s?.acomodo);
  return a ? { acomodo: a, seq: 's' + s.at, at: s.at || 0 } : null;
}

// ---------- Dibujo (overlay, editor y guía) ----------
const css = (node, o) => { for (const [k, v] of Object.entries(o)) node.style[k] = typeof v === 'number' ? v + 'px' : v; return node; };
const div = (cls, estilo = {}) => css(Object.assign(document.createElement('div'), { className: cls }), estilo);
const esc = s => String(s).replace(/[<&"]/g, c => ({ '<': '&lt;', '&': '&amp;', '"': '&quot;' }[c]));

// Esquinas redondeadas: OBS dibuja la cámara cuadrada, así que el marco tapa las esquinas con el fondo.
function mascaraEsquinas(w, h, r) {
  const d = `M0 0H${w}V${h}H0Z M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'><path fill-rule='evenodd' d='${d}'/></svg>`)}")`;
}
function pintaFondo(node, fondo, x = 0, y = 0) {
  if (fondo?.tipo === 'imagen' && fondo.imagen?.url) css(node, { background: `#000 url("${fondo.imagen.url}") ${-x}px ${-y}px / ${W}px ${H}px no-repeat` });
  else css(node, { background: fondo?.tipo === 'color' ? fondo.color : '#000' });
}

// capa: un div de 1920 × 1080. modo: 'marco' | 'fondo' | 'guia' | 'editor'.
// En 'editor' se ven las cámaras de ejemplo (con su acercamiento) en lugar del hueco real.
export function crearCapa(stage, modo) {
  const capa = div('cam-capa cam-' + modo);
  stage.append(capa);
  let firma = '';
  function pintar(acomodo, camaras, { foto = '/img/ejemplo-camara.jpg', sel = -1, letreros = null, contorno = false } = {}) {
    // contorno: solo la orilla de cada cámara (con OBS en vivo de fondo se ven las cámaras de verdad).
    const f = JSON.stringify([acomodo, camaras?.fuentes, camaras?.guia, sel, modo === 'guia' ? 0 : 1, foto, contorno]);
    if (f === firma) return; firma = f;
    capa.replaceChildren();
    capa.classList.toggle('vacia', !acomodo);
    if (!acomodo) return;
    const { marco, fondo, ranuras } = acomodo;
    if (modo === 'fondo' || (modo === 'editor' && !contorno)) {
      if (fondo.tipo !== 'ninguno') pintaFondo(capa.appendChild(div('cam-fondo', { position: 'absolute', inset: 0 })), fondo);
    }
    if (modo === 'editor') {
      ranuras.forEach((r, i) => {
        const nombre = camaras.fuentes.find(c => c.id === r.fuente)?.nombre || 'Sin cámara';
        const cam = div('cam-ejemplo' + (i === sel ? ' sel' : '') + (contorno ? ' contorno' : ''), { position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h });
        ponerImagen(cam, r, contorno ? null : { url: foto, w: 1600, h: 900 });
        cam.dataset.ranura = i;
        cam.append(Object.assign(document.createElement('span'), { className: 'cam-nombre', textContent: nombre }));
        capa.append(cam);
      });
    }
    if (modo === 'marco' || (modo === 'editor' && !contorno)) {
      if (marco.tipo === 'linea') for (const r of ranuras) {
        const g = num(marco.grosor, 6), rad = clamp(num(marco.radio, 0), 0, Math.min(r.w, r.h) / 2);
        if (rad > 0) {
          const esq = div('cam-esquinas', { position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h });
          pintaFondo(esq, fondo, r.x, r.y);
          esq.style.webkitMaskImage = esq.style.maskImage = mascaraEsquinas(r.w, r.h, rad);
          capa.append(esq);
        }
        capa.append(div('cam-linea', { position: 'absolute', left: r.x - g, top: r.y - g, width: r.w + 2 * g, height: r.h + 2 * g,
          border: `${g}px solid ${marco.color}`, borderRadius: rad ? rad + g + 'px' : 0, boxSizing: 'border-box',
          boxShadow: marco.sombra ? '0 18px 50px rgb(0 0 0 / .55)' : 'none' }));
      }
      if (marco.tipo === 'imagen' && marco.imagen?.url) {
        const img = Object.assign(document.createElement('img'), { src: marco.imagen.url, alt: '', className: 'cam-marco-img' });
        capa.append(css(img, { position: 'absolute', left: 0, top: 0, width: W, height: H }));
      }
    }
    if (modo === 'guia' || (modo === 'editor' && letreros)) {
      const g = camaras.guia;
      if (modo === 'guia' && g.imagen?.url) capa.append(css(Object.assign(document.createElement('img'), { src: g.imagen.url, alt: '' }),
        { position: 'absolute', left: 0, top: 0, width: W, height: H, opacity: num(g.opacidad, 60) / 100 }));
      if (g.seguro) capa.append(div('guia-seguro', { position: 'absolute', left: 96, top: 54, width: W - 192, height: H - 108 }));
      if (g.centro) capa.append(div('guia-centro'));
      if (modo === 'guia') ranuras.forEach(r => {
        const nombre = camaras.fuentes.find(c => c.id === r.fuente);
        const caja = div('guia-ranura', { position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h });
        caja.innerHTML = `<b>${esc(nombre?.nombre || 'Cámara')}</b>${nombre?.obs ? `<small>${esc(nombre.obs)}</small>` : ''}<i></i>`;
        capa.append(caja);
      });
    }
  }
  // Imagen en vivo de cada cámara (la manda OBS): se pone dentro de su caja con su acercamiento y enfoque.
  function fotos(acomodo, porFuente) {
    if (!acomodo) return;
    acomodo.ranuras.forEach((r, i) => {
      const f = porFuente[r.fuente]; if (!f) return;
      const cam = capa.querySelector(`.cam-ejemplo[data-ranura="${i}"]`);
      if (cam) { ponerImagen(cam, r, f); cam.classList.add('en-vivo'); }
    });
  }
  return { capa, pintar, fotos };
}
function ponerImagen(cam, r, img) {
  if (!img) { cam.style.background = 'transparent'; return; }
  const s = vista(r, { w: img.w, h: img.h }), k = r.w / s.vw;
  cam.style.background = `#222 url("${img.url}") ${-s.left * k}px ${-s.top * k}px / ${img.w * k}px ${img.h * k}px no-repeat`;
}
