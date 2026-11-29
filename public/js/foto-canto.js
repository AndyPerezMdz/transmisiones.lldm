// Lector de cantos desde fotos (Cantos → Leer de una foto).
// Todo pasa en este navegador: la foto no se sube a ningún lado. Se achica (para leer más rápido)
// y se lee con OCR gratis (Tesseract.js). En partituras, antes se borran las líneas del pentagrama.
// Luego foto-texto.js limpia el texto: notas, sílabas, estrofas.
import { limpiarTexto, quitarEncabezados } from './foto-texto.js';

const LADO_MAX = 2200;
const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.esm.min.js';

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
  const largo = Math.max(60, w * 0.12);
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      if (!oscuro[y * w + x]) { x++; continue; }
      let f = x; while (f < w && oscuro[y * w + f]) f++;
      if (f - x >= largo) for (let k = x; k < f; k++) oscuro[y * w + k] = 0;
      x = f;
    }
  }
  for (let i = 0; i < w * h; i++) { const v = oscuro[i] ? 0 : 255; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; }
  ctx.putImageData(img, 0, 0);
}

async function prepararImagen(file, tipo) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, LADO_MAX / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d', { willReadFrequently: tipo === 'coro' });
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  if (tipo === 'coro') quitarPentagrama(ctx, c.width, c.height);
  bmp.close?.();
  return new Promise((ok, mal) => c.toBlob(b => b ? ok(b) : mal(new Error('No se pudo preparar la foto.')), 'image/jpeg', 0.9));
}

export const MAX_HOJAS = { coro: 30, himno: 2 };

let worker = null, avance = null;
// files: hojas en orden; tipo: 'coro' (partitura) o 'himno' (texto plano).
// Se preparan y leen de una en una (con 12 fotos del celular no se acaba la memoria).
// Devuelve { numero, titulo, secciones }.
export async function leerFotos({ files, tipo, onEstado }) {
  const hojas = [...files].slice(0, MAX_HOJAS[tipo] || 2);
  if (!worker) {
    onEstado?.('Cargando el lector (la primera vez tarda un poco)…');
    let mod;
    try { mod = await import(TESSERACT); }
    catch { throw new Error('No se pudo cargar el lector. Revisa la conexión a internet e intenta de nuevo.'); }
    const { createWorker } = mod.default || mod;
    worker = await createWorker('spa', 1, { logger: m => { if (m.status === 'recognizing text') avance?.(m.progress); } });
  }
  const textos = [];
  for (let i = 0; i < hojas.length; i++) {
    const de = hojas.length > 1 ? `Hoja ${i + 1} de ${hojas.length}` : 'Leyendo';
    onEstado?.(de + '…');
    const blob = await prepararImagen(hojas[i], tipo);
    avance = p => onEstado?.(`${de}… ${Math.round(p * 100)}%`);
    textos.push((await worker.recognize(blob)).data.text);
  }
  avance = null;
  // En partitura el canto sigue de una hoja a otra; en el himnario cada hoja es aparte.
  return limpiarTexto(quitarEncabezados(textos, tipo).join(tipo === 'coro' ? '\n' : '\n\n'), tipo);
}
