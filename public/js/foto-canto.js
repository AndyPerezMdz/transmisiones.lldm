// Lector de cantos desde fotos (Cantos → Leer de una foto).
// Todo pasa en este navegador: la foto no se sube a ningún lado. Se achica (para leer más rápido)
// y se lee con OCR gratis (Tesseract.js). En partituras, antes se borran las líneas del pentagrama.
// Luego foto-texto.js limpia el texto: notas, sílabas, estrofas.
import { limpiarTexto, quitarEncabezados, encabezadoDe } from './foto-texto.js';
import { cargarVocabulario } from './vocabulario.js';

const LADO_MAX = 2200;
// Todo el lector vive en este sitio (npm run vendor lo copia a public/vendor/tesseract): no depende de un CDN.
const T = '/vendor/tesseract/';
const TESSERACT = T + 'tesseract.esm.min.js';

// Partitura: blanco y negro y sin las líneas del pentagrama (renglones oscuros muy largos),
// para que el lector no las confunda con letras.
function quitarPentagrama(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  const gris = new Uint8Array(w * h);
  let suma = 0;
  for (let i = 0; i < w * h; i++) { const g = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000; gris[i] = g; suma += g; }
  const corte = (suma / (w * h)) * 0.75;
  const oscuro = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) oscuro[i] = gris[i] < corte ? 1 : 0;
  quitarRayas(oscuro, w, h);
  for (let i = 0; i < w * h; i++) { const v = oscuro[i] ? 0 : 255; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; }
  ctx.putImageData(img, 0, 0);
}

// Página del himnario: el papel es delgado y se transparenta la otra cara (letras grises y al revés), la luz
// no es pareja y las fotos de WhatsApp vienen chiquitas. Se compara cada punto con el papel de alrededor
// (una versión muy borrosa de la hoja): solo lo bastante más oscuro que su papel es letra. Lo que se transparenta
// queda blanco. Luego se borran las rayas largas (la línea azul bajo el título).
function limpiarHoja(ctx, w, h) {
  const k = 24, f = document.createElement('canvas');
  f.width = Math.ceil(w / k); f.height = Math.ceil(h / k);
  const fx = f.getContext('2d'); fx.filter = 'blur(2px)'; fx.drawImage(ctx.canvas, 0, 0, f.width, f.height);
  const g = document.createElement('canvas'); g.width = w; g.height = h;
  const gx = g.getContext('2d', { willReadFrequently: true }); gx.drawImage(f, 0, 0, w, h);
  const papel = gx.getImageData(0, 0, w, h).data, img = ctx.getImageData(0, 0, w, h), d = img.data;
  const oscuro = new Uint8Array(w * h);
  for (let i = 0, p = 0; p < w * h; i += 4, p++) {
    const gris = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
    const fondo = (papel[i] * 299 + papel[i + 1] * 587 + papel[i + 2] * 114) / 1000;
    oscuro[p] = gris / Math.max(1, fondo + 8) < 0.7 ? 1 : 0;
  }
  quitarRayas(oscuro, w, h);
  for (let p = 0; p < w * h; p++) { const v = oscuro[p] ? 0 : 255; d[p * 4] = d[p * 4 + 1] = d[p * 4 + 2] = v; }
  ctx.putImageData(img, 0, 0);
}
function quitarRayas(oscuro, w, h) {
  const largo = Math.max(60, w * 0.12);
  for (let y = 0; y < h; y++) for (let x = 0; x < w;) {
    if (!oscuro[y * w + x]) { x++; continue; }
    let f = x; while (f < w && oscuro[y * w + f]) f++;
    if (f - x >= largo) for (let k = x; k < f; k++) oscuro[y * w + k] = 0;
    x = f;
  }
}

// modo: 'pentagrama' (partitura sin las líneas), 'gris' (partitura tal cual), 'limpia' (himnario sin lo que se
// transparenta) u 'original'.
async function prepararImagen(file, tipo, modo) {
  const bmp = await createImageBitmap(file);
  // La letra chiquita (capturas de pantalla, fotos de WhatsApp) se lee mucho mejor agrandada a unos 2000 px de
  // ancho (hasta 2.5 veces, sin pasar de 4400 de largo). Las fotos grandes se achican para leer más rápido.
  const k = bmp.width < 1600
    ? Math.min(2.5, 2000 / bmp.width, 4400 / Math.max(bmp.width, bmp.height))
    : Math.min(1, tipo === 'coro' ? 2000 / bmp.width : LADO_MAX / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (modo === 'gris') ctx.filter = 'grayscale(1) contrast(1.3)';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  ctx.filter = 'none';
  if (modo === 'pentagrama') quitarPentagrama(ctx, c.width, c.height);
  if (modo === 'limpia') limpiarHoja(ctx, c.width, c.height);
  bmp.close?.();
  return new Promise((ok, mal) => c.toBlob(b => b ? ok(b) : mal(new Error('No se pudo preparar la foto.')), modo === 'original' || modo === 'gris' ? 'image/jpeg' : 'image/png', 0.9));
}

// Cada hoja se lee de dos formas y se queda la que traiga más palabras conocidas. Tarda el doble, pero en
// fotos de celular la diferencia es grande. [modo de la imagen, cómo acomoda los renglones el lector]
const LECTURAS = {
  coro: [['pentagrama', '3'], ['gris', '6']],
  himno: [['limpia', '3'], ['original', '3']]
};

export const MAX_HOJAS = { coro: 30, himno: 2 };

let worker = null, avance = null;
// files: hojas en orden; tipo: 'coro' (partitura) o 'himno' (texto plano).
// Se preparan y leen de una en una (con 12 fotos del celular no se acaba la memoria).
// Devuelve { numero, titulo, secciones, otros } (otros: más himnos que venían en la misma página).
// ¿Cuántas palabras de verdad trae un texto? Para quedarse con la mejor de dos lecturas.
const puntaje = (texto, voc) => (texto.match(/\p{L}{2,}/gu) || []).filter(w => voc?.tiene(w)).length;

export async function leerFotos({ files, tipo, onEstado }) {
  const hojas = [...files].slice(0, MAX_HOJAS[tipo] || 2);
  // El vocabulario (Biblia + himnario + coros) arregla palabras partidas o pegadas; si no carga, se sigue sin él.
  const vocabulario = cargarVocabulario().catch(() => null);
  if (!worker) {
    onEstado?.('Cargando el lector (la primera vez tarda un poco)…');
    let mod;
    try { mod = await import(TESSERACT); }
    catch { throw new Error('No se pudo cargar el lector. Revisa la conexión a internet e intenta de nuevo.'); }
    const { createWorker } = mod.default || mod;
    worker = await createWorker('spa', 1, {
      workerPath: T + 'worker.min.js', corePath: T, langPath: T.slice(0, -1), workerBlobURL: false,
      logger: m => { if (m.status === 'recognizing text') avance?.(m.progress); }
    });
  }
  const textos = [];
  for (let i = 0; i < hojas.length; i++) {
    const de = hojas.length > 1 ? `Hoja ${i + 1} de ${hojas.length}` : 'Leyendo';
    onEstado?.(de + '…');
    const voc = await vocabulario;
    const formas = LECTURAS[tipo] || LECTURAS.himno, lecturas = [];
    for (let n = 0; n < formas.length; n++) {
      const [modo, psm] = formas[n];
      const blob = await prepararImagen(hojas[i], tipo, modo);
      avance = p => onEstado?.(`${de}… ${Math.round((n + p) / formas.length * 100)}%`);
      await worker.setParameters({ tessedit_pageseg_mode: psm });
      lecturas.push((await worker.recognize(blob)).data.text);
    }
    // La primera forma es la preferida: la otra gana solo si trae claramente más palabras.
    let mejor = puntaje(lecturas[1], voc) > puntaje(lecturas[0], voc) * 1.1 ? lecturas[1] : lecturas[0];
    // A veces una lectura revuelve el encabezado "62.- TÍTULO": se toma de la otra.
    const enc = !encabezadoDe(mejor) && lecturas.map(encabezadoDe).find(Boolean);
    if (enc) mejor = enc + '\n' + mejor;
    textos.push(mejor);
  }
  avance = null;
  onEstado?.('Acomodando la letra…');
  const voc = await vocabulario;
  // En partitura el canto sigue de una hoja a otra; en el himnario cada hoja es aparte.
  return limpiarTexto(quitarEncabezados(textos, tipo).join(tipo === 'coro' ? '\n' : '\n\n'), tipo, { voc });
}
