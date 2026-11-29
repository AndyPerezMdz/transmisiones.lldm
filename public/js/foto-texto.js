// Convierte lo que se leyó de una foto en un canto: número, título y partes.
// Lo usa el lector de fotos de Cantos. Con la IA llega ya acomodado; con el OCR gratis
// (Tesseract) llega texto crudo y aquí se limpia: sílabas partidas, notas, números de estrofa.

const CORO = /^(coro|estribillo)\b[\s:.\-–—]*/i;
const LETRA = /\p{L}/gu;

// "a - le - lu - ya", "a- le- lu- ya", "a_le_lu_ya" → "aleluya"
export function juntarSilabas(linea) {
  return String(linea)
    .replace(/(\p{L})\s*(?:[-‐‑–—]\s*|_(?=\p{L}))+(?=\p{L})/gu, '$1')
    // Línea de prolongación ("vi-ve___ en"): fin de palabra
    .replace(/_+|[-–—]{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ¿Parece letra y no notas, acordes o basura del OCR?
function pareceLetra(linea, tipo) {
  const letras = (linea.match(LETRA) || []).length;
  const visibles = linea.replace(/\s/g, '').length;
  if (letras < 3) return false;
  // Créditos: "Letra y música: …", "Arreglo de …", "© 2020"
  if (/^(letra|m[uú]sica|autor|arr(eglo|\.)|compositor|adaptaci[oó]n|traducci[oó]n)\b.*|©|copyright/i.test(linea)) return false;
  // Cabezas de nota leídas como letras: "alalal", "ooooo"
  if (tipo === 'coro' && linea.split(/\s+/).some(w => /(\p{L}{1,2})\1\1/u.test(w))) return false;
  // Notas sueltas leídas como letras: "e a e a e", "Le o a a", "J J J" (ninguna palabra de 4 letras o más)
  if (tipo === 'coro') {
    const pals = (linea.match(/\p{L}+/gu) || []);
    if (!pals.some(w => w.length >= 4) && pals.reduce((n, w) => n + w.length, 0) / pals.length < 2.5) return false;
  }
  if (tipo === 'coro' && letras / visibles < 0.7) return false;
  // Acordes sueltos: "Do Sol Re7", "C G Am D7"
  if (/^(?:\s*(?:do|re|mi|fa|sol|la|si|[A-G])(?:#|b|m|maj|min|sus|dim|aug|\d)*\s*)+$/i.test(linea)) return false;
  return true;
}

// Texto crudo (OCR) → { numero, titulo, secciones: [{ tipo: 'estrofa'|'coro', lineas }] }
export function limpiarTexto(texto, tipo = 'himno') {
  let lineas = String(texto || '').replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/[|¦]/g, ' ').replace(/\s+/g, ' ').trim());
  // Palabra partida al final del renglón: "ale-" + "luya"
  for (let i = 0; i < lineas.length - 1; i++) {
    const m = lineas[i].match(/^(.*\p{L})\s*[-‐‑]$/u);
    if (m && /^\p{Ll}/u.test(lineas[i + 1])) { lineas[i] = m[1] + lineas[i + 1]; lineas[i + 1] = ''; }
  }
  lineas = lineas.map(juntarSilabas);

  let numero = null, titulo = '';
  const secciones = [];
  let actual = null, corte = false;
  const nueva = t => { actual = { tipo: t, lineas: [] }; secciones.push(actual); };

  for (const crudo of lineas) {
    let l = crudo;
    if (!l) { if (actual?.lineas.length) corte = true; continue; }
    // Número y título: lo primero que aparece
    if (!titulo) {
      const m = l.match(/^(\d{1,4})\s*[.\-–—]?\s*(.*)$/);
      if (m && numero == null) { numero = Number(m[1]); l = m[2]; if (!l) continue; }
      if (pareceLetra(l, 'himno')) { titulo = l.replace(/[.,;:]+$/, ''); continue; }
      continue;
    }
    // Número suelto: en el himnario suele ser de estrofa (empieza otra); en partitura, de página (se ignora).
    if (/^\d{1,4}$/.test(l)) { if (tipo !== 'coro') { actual = null; corte = false; } continue; }
    const coro = l.match(CORO);
    if (coro) { nueva('coro'); corte = false; l = l.slice(coro[0].length); if (!l) continue; }
    const est = l.match(/^(\d{1,2})\s*[.)]\s*(.+)$/) || (tipo === 'himno' && l.match(/^(\d{1,2})\s+(\p{Lu}.+)$/u));
    if (est) { nueva('estrofa'); corte = false; l = est[2]; }
    if (!pareceLetra(l, tipo)) continue;
    // Tras un renglón en blanco empieza otra parte, salvo que siga en minúscula (el OCR parte bloques).
    // Se decide aquí, ya descartada la basura, para que una línea de notas no corte la estrofa.
    if (corte) { corte = false; if (!/^\p{Ll}/u.test(l)) actual = null; }
    if (!actual) nueva('estrofa');
    actual.lineas.push(l.slice(0, 200));
  }
  // El coro se escribe una vez: quita repeticiones idénticas.
  const vistos = new Set();
  const unicas = secciones.filter(s => {
    if (!s.lineas.length) return false;
    if (s.tipo !== 'coro') return true;
    const k = s.lineas.join('\n').toLowerCase();
    if (vistos.has(k)) return false;
    vistos.add(k); return true;
  });
  return { numero, titulo, secciones: unicas };
}

const soloLetras = t => String(t).toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');

// Partitura de varias hojas: arriba de cada hoja (después de la primera) se repite el título,
// a veces con el número de página. Se quita solo de los primeros renglones de cada hoja.
export function quitarEncabezados(textos, tipo = 'coro') {
  if (textos.length < 2) return textos;
  const titulo = soloLetras(limpiarTexto(textos[0], tipo).titulo);
  if (!titulo) return textos;
  return textos.map((t, i) => {
    if (!i) return t;
    const ls = t.split('\n');
    let vistos = 0;
    for (let k = 0; k < ls.length && vistos < 3; k++) {
      if (!ls[k].trim()) continue;
      vistos++;
      if (soloLetras(ls[k]) === titulo) { ls[k] = ''; break; }
    }
    return ls.join('\n');
  });
}

// Al formato del editor de Cantos: [Estrofa 1] / [Coro]
export function aTextoEditor(secciones) {
  let n = 0;
  return (secciones || []).map(s => {
    const etiqueta = s.tipo === 'coro' ? 'Coro' : 'Estrofa ' + (++n);
    return `[${etiqueta}]\n${s.lineas.join('\n')}`;
  }).join('\n\n');
}
