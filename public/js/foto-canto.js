// Lector de cantos desde fotos (Cantos → Leer de una foto).
// 1. Achica la foto en el navegador (para subir rápido y no llenar el almacenamiento).
// 2. La sube al bucket privado "capturas" y pide a la función "leer-canto" (IA de Claude) que la lea.
// 3. Si la función no está configurada o falla, la lee aquí mismo con OCR gratis (Tesseract).
// Las fotos se borran cuando el canto se guarda o se descarta.
import { limpiarTexto } from './foto-texto.js';

const LADO_MAX = 2200;
const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.esm.min.js';

export async function prepararImagen(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, LADO_MAX / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return new Promise((ok, mal) => c.toBlob(b => b ? ok(b) : mal(new Error('No se pudo preparar la foto.')), 'image/jpeg', 0.85));
}

async function subir(sb, teamId, blobs) {
  const paths = [];
  for (const b of blobs) {
    const path = `${teamId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.jpg`;
    const { error } = await sb.storage.from('capturas').upload(path, b, { contentType: 'image/jpeg', upsert: false });
    if (error) { await borrarCapturas(sb, paths); throw new Error('No se pudo subir la foto: ' + error.message); }
    paths.push(path);
  }
  return paths;
}

export async function borrarCapturas(sb, paths) {
  if (!sb || !paths?.length) return;
  await sb.storage.from('capturas').remove(paths).catch(() => {});
}

// Fotos que se quedaron olvidadas (se cerró la página antes de guardar): más de 2 horas.
export async function limpiarCapturasViejas(sb, teamId) {
  if (!sb || !teamId) return;
  const { data } = await sb.storage.from('capturas').list(teamId, { limit: 100, sortBy: { column: 'created_at', order: 'asc' } }).catch(() => ({ data: null }));
  const viejas = (data || []).filter(f => f.created_at && Date.now() - new Date(f.created_at).getTime() > 2 * 3600e3).map(f => `${teamId}/${f.name}`);
  await borrarCapturas(sb, viejas);
}

async function leerConIA(sb, paths, tipo) {
  const { data, error } = await sb.functions.invoke('leer-canto', { body: { paths, tipo } });
  if (!error) return data;
  let detalle = '';
  try { detalle = (await error.context?.json?.())?.error || ''; } catch {}
  const e = new Error(detalle || error.message);
  e.sinIA = detalle === 'sin-llave' || error.name === 'FunctionsFetchError' || error.context?.status === 404;
  throw e;
}

let worker = null;
async function leerConOCR(blobs, tipo, onEstado) {
  onEstado?.('Cargando el lector gratis (la primera vez tarda un poco)…');
  if (!worker) {
    const mod = await import(TESSERACT);
    const { createWorker } = mod.default || mod;
    worker = await createWorker('spa', 1, { logger: m => { if (m.status === 'recognizing text') onEstado?.(`Leyendo… ${Math.round(m.progress * 100)}%`); } });
  }
  let texto = '';
  for (const b of blobs) texto += (await worker.recognize(b)).data.text + '\n\n';
  return { ...limpiarTexto(texto, tipo), motor: 'ocr' };
}

// files: fotos elegidas; tipo: 'coro' (partitura) o 'himno' (texto plano).
// Devuelve { res: { numero, titulo, secciones, dudas, motor }, paths, aviso }.
export async function leerFotos({ sb, teamId, files, tipo, onEstado }) {
  onEstado?.('Preparando la foto…');
  const blobs = await Promise.all([...files].slice(0, 4).map(prepararImagen));
  if (!sb) return { res: await leerConOCR(blobs, tipo, onEstado), paths: [], aviso: 'Modo de prueba: se leyó con el lector gratis.' };
  onEstado?.('Subiendo la foto…');
  const paths = await subir(sb, teamId, blobs);
  try {
    onEstado?.('Leyendo con la IA… (unos segundos)');
    const res = await leerConIA(sb, paths, tipo);
    if (!res?.secciones?.length) throw new Error('No se encontró letra en la foto.');
    return { res, paths, aviso: '' };
  } catch (err) {
    const aviso = err.sinIA ? 'La lectura con IA no está configurada; se usó el lector gratis. Revisa con cuidado.'
      : 'La IA no pudo leerla (' + err.message + '); se usó el lector gratis. Revisa con cuidado.';
    const res = await leerConOCR(blobs, tipo, onEstado);
    return { res, paths, aviso };
  }
}
