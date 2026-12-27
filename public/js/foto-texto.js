// Convierte lo que se leyó de una foto en un canto: número, título y partes.
// Lo usa el lector de fotos de Cantos. Con la IA llega ya acomodado; con el OCR gratis
// (Tesseract) llega texto crudo y aquí se limpia: sílabas partidas, notas, números de estrofa.

import { arreglarLinea } from './vocabulario.js';

const CORO = /^(coro|estribillo)\b[\s:.\-–—]*/i;
const LETRA = /\p{L}/gu;

// "a - le - lu - ya", "a- le- lu- ya", "a_le_lu_ya" → "aleluya"
export function juntarSilabas(linea) {
  return String(linea)
    .replace(/(\p{L})_+(?=\p{L})/gu, '$1')     // "san_to" → "santo"
    // Línea de prolongación ("vi-ve___ en", "nom_— bre"): un espacio (si era sílaba, el vocabulario la vuelve a juntar)
    .replace(/\s*(?:_+[-–—]*|[-–—]{2,}|_*[–—]_*)\s*/g, ' ')
    .replace(/(\p{L})\s*(?:[-‐‑]\s*)+(?=\p{L})/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

// ¿Parece letra y no notas, acordes o basura del OCR?
function pareceLetra(linea, tipo) {
  const letras = (linea.match(LETRA) || []).length;
  const visibles = linea.replace(/\s/g, '').length;
  if (letras < 3) return false;
  if (esRuido(linea)) return false;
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

// ---------- Lo que no es letra en una página ----------
// Encabezado de un canto: "142. DÉMOSLE GRACIAS", "62.- CIERTAMENTE CASA DE DIOS", "143... ¿DE PESAR…?"
// (número y título casi todo en mayúsculas). El OCR a veces pone coma o dos puntos en lugar del punto.
const ENCABEZADO = /^\W{0,3}(\d{1,4})\s*[.,:;…\-–—]+\s*[:;.,'"“”«»]*\s*(.+)$/u;
function esEncabezado(l) {
  const m = l.match(ENCABEZADO); if (!m) return null;
  const letras = m[2].match(/\p{L}/gu) || [], mayus = m[2].match(/\p{Lu}/gu) || [];
  return letras.length >= 4 && mayus.length / letras.length >= 0.7 ? { numero: Number(m[1]), titulo: m[2] } : null;
}
// Renglones que nunca son letra: pie y cabeza de página del himnario, citas bíblicas de referencia,
// créditos de la partitura, subtítulos entre paréntesis y lo que se lee de la pantalla del celular.
const RUIDO = [
  /HIM\S{0,3}ARIO|LUZ\W+DEL\W+MUNDO/i,                              // pie: "224 • HIMNARIO LA LUZ DEL MUNDO"
  /\b\d{1,3}\s*[:.]\s*\d{1,3}\b.*\p{Lu}{4,}/u,                       // "Sal. 9:3 ALABANZA / Gá. 6:9 LUCHAR"
  /^\(.*\)$/,                                                        // "(Inauguración)"
  /^(?:(letra|m[uú]sica|autor[a]?|arreglo|compositor|adaptaci[oó]n|traducci[oó]n|ldm)\b|arr\.)|©|copyright|partitura\s+oficial|ministerio\s+de|comisi[oó]n\s+de/i,
  /^\W*\d{1,2}:\d{2}\b/, /^\W*archivos\b|libreta\s*de\s*coros?/i,   // hora y botones del celular
  /^\p{Lu}\p{Ll}{0,2}\.\s*\p{Lu}\p{Ll}+\s*\p{Lu}\p{Ll}+\.?$/u        // nombre con inicial: "Ma. Luisa Tellez"
];
// "Autora:" sola en su renglón: el nombre viene en el siguiente.
const CREDITO_SOLO = /^\W*(letra|m[uú]sica|autor[a]?|arr(eglo)?|compositor|adaptaci[oó]n|traducci[oó]n)\W*$/i;
// ¿Trae el texto un encabezado "62.- TÍTULO"? (para tomarlo de otra lectura si a la mejor le faltó)
export const encabezadoDe = texto => unirEncabezado(String(texto).split('\n').map(l => l.trim())).find(l => esEncabezado(l)) || null;
// A veces el lector separa "62.-" del título (y mete basura en medio): se vuelven a juntar si a pocos
// renglones viene uno todo en mayúsculas.
const NUMERO_SOLO = /^\W{0,3}(\d{1,4})\s*[.\-–—]+\s*$/;
function esTituloMayus(l) {
  const letras = l.match(/\p{L}/gu) || [], mayus = l.match(/\p{Lu}/gu) || [];
  return letras.length >= 6 && mayus.length / letras.length >= 0.85 && /\p{L}{2,}\s+\p{L}{2,}/u.test(l) && !esRuido(l);
}
function unirEncabezado(lineas) {
  lineas = [...lineas];
  for (let i = 0; i < lineas.length; i++) {
    const m = lineas[i].match(NUMERO_SOLO); if (!m) continue;
    for (let j = i + 1, vistos = 0; j < lineas.length && vistos < 6; j++) {
      if (!lineas[j]) continue;
      vistos++;
      if (esTituloMayus(lineas[j])) { lineas[i] = m[1] + '. ' + lineas[j]; lineas[j] = ''; break; }
    }
  }
  return lineas;
}
const esRuido = l => RUIDO.some(r => r.test(l));
// "CORO" en su renglón (a veces con basura del OCR alrededor: "os CORO", "CORO we").
const SOLO_CORO = /^(?:\S{0,2}\s+)?(coro|estribillo)\b[\s:.\-–—]*(?:\S{0,3})?$/i;
// Título en mayúsculas → como oración, con los nombres de Dios en mayúscula.
const MAYUS_SIEMPRE = new Set(['dios', 'jesús', 'jesus', 'cristo', 'jesucristo', 'jehová', 'jehova', 'señor', 'espíritu', 'espiritu', 'sion', 'israel', 'emmanuel']);
export function tituloBonito(t, voc = null) {
  t = String(t).replace(/^[\s:;.,'"“”«»\-–—]+|[\s.,;:'"“”«»]+$/g, '').replace(/\s+/g, ' ');
  const letras = t.match(/\p{L}/gu) || [], mayus = t.match(/\p{Lu}/gu) || [];
  if (letras.length && mayus.length / letras.length < 0.7) return t;
  let primera = true;
  return t.toLowerCase().replace(/\p{L}+/gu, w => {
    // Los acentos que se perdieron en las mayúsculas (si la palabra es conocida y solo cambia en acentos).
    const f = !/[áéíóúü]/.test(w) && voc?.forma(w); if (f && f.length === w.length) w = f;
    const r = primera || MAYUS_SIEMPRE.has(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w;
    primera = false; return r;
  });
}
// Puntos y dos puntos que el OCR mete entre palabras ("Todos.debemos", "al. enemigo", "patria:eterna").
// También comillas sueltas ("Tu' oración", "tempes»"), dos puntos pegados ("a:Dios") y letras dobles al empezar
// la palabra que el español no tiene ("ddesmaye").
const quitarPuntosSueltos = l => l.replace(/(\p{L})\s*[.:](?:\s*)(?=\p{Ll})/gu, '$1 ').replace(/(\p{L}):(?=\p{L})/gu, '$1 ')
  .replace(/[‘’'"»«“”]/g, '').replace(/(^|\s)([b-df-hj-km-npqs-tv-zB-DF-HJ-KM-NPQS-TV-Z])\2(?=\p{L})/gu, '$1$2');
// Mayúscula a media línea que en realidad es minúscula (C/c, V/v, P/p… se ven igual en la foto): "estás Cansado".
const LETRAS_IGUALES = 'CKOPSUVWXZ';
const corregirMayusculas = l => l.replace(/(\p{Ll}[,;]?\s+)(\p{Lu})(\p{Ll}{2,})/gu, (m, a, M, resto) =>
  LETRAS_IGUALES.includes(M.normalize('NFD')[0]) && !MAYUS_SIEMPRE.has((M + resto).toLowerCase()) ? a + M.toLowerCase() + resto : m);
// ¿Tiene palabras de verdad? (con el vocabulario: descarta "Oria, ..." y otras sobras del OCR)
function conPalabras(l, voc) {
  if (!voc) return true;
  const ps = l.match(/\p{L}{2,}/gu) || [];
  const conocidas = ps.filter(w => voc.tiene(w));
  const letras = ps.join('').length, buenas = conocidas.join('').length;
  // Por palabras y por letras: "DE Asai" tiene una palabra conocida, pero casi todas sus letras son basura.
  return conocidas.length >= 1 && conocidas.length / ps.length >= 0.4 && buenas / letras >= 0.5;
}

// Un canto: { numero, titulo, secciones: [{ tipo: 'estrofa'|'coro', lineas }] }
function leerCanto(lineas, tipo, voc, titulo = '') {
  let secciones = [];
  let actual = null, corte = false, nombre = false;
  const nueva = t => { actual = { tipo: t, lineas: [] }; secciones.push(actual); };
  // Si las estrofas vienen numeradas (como en el himnario), los renglones en blanco del OCR no parten nada.
  const numeradas = tipo !== 'coro' && lineas.some(l => /^\d{1,2}$/.test(l));
  for (let l of lineas) {
    if (!l) { if (actual?.lineas.length) corte = true; continue; }
    if (CREDITO_SOLO.test(l)) { nombre = true; continue; }
    if (nombre) { nombre = false; if (l.split(/\s+/).length <= 4) continue; }
    // Número suelto (o un renglón de uno o dos caracteres, como el 3 leído "E"): en el himnario es el
    // número de la estrofa que empieza; en partitura, de página o de compás (se ignora).
    if (/^\d{1,4}$/.test(l) || (l.replace(/\s/g, '').length <= 2 && (l.match(/\p{L}/gu) || []).length <= 2)) {
      if (tipo !== 'coro') { actual = null; corte = false; }
      continue;
    }
    if (SOLO_CORO.test(l)) { nueva('coro'); corte = false; continue; }
    const coro = l.match(CORO);
    if (coro && /^(CORO|ESTRIBILLO)\b|:/u.test(l)) { nueva('coro'); corte = false; l = l.slice(coro[0].length); if (!l) continue; }
    const est = l.match(/^(\d{1,2})\s*[.)]\s*(.+)$/) || (tipo === 'himno' && l.match(/^(\d{1,2})\s+(\p{Lu}.+)$/u));
    if (est) { nueva('estrofa'); corte = false; l = est[2]; }
    if (!pareceLetra(l, tipo)) continue;
    if (voc) l = arreglarLinea(l, voc);
    if (!conPalabras(l, voc)) continue;
    l = corregirMayusculas(l).replace(/([,;.!?:])[\s.,;:!?\-–—_]+$/u, '$1').replace(/\s*[\-–—_]+$/u, '');
    // Tras un renglón en blanco empieza otra parte, salvo que siga en minúscula (el OCR parte bloques).
    // Se decide aquí, ya descartada la basura, para que una línea de notas no corte la estrofa.
    // En partitura los renglones en blanco separan sistemas, no estrofas: no parten nada.
    if (corte) { corte = false; if (!/^\p{Ll}/u.test(l) && !numeradas && tipo !== 'coro') actual = null; }
    // Título repetido arriba de otra hoja de la partitura ("Ciertamente Casa de Dios"): fuera.
    if (tipo === 'coro' && titulo && soloLetras(l) === soloLetras(titulo) && (l.match(/(?:^|\s)\p{Lu}/gu) || []).length >= 2) continue;
    if (!actual) nueva('estrofa');
    actual.lineas.push(l.slice(0, 200));
  }
  // Si el lector no vio un número de estrofa, dos estrofas quedan pegadas: en el himnario todas miden lo mismo,
  // así que una sección del doble (o más) se parte en pedazos de ese tamaño.
  if (numeradas) {
    const largos = secciones.filter(s => s.tipo === 'estrofa' && s.lineas.length).map(s => s.lineas.length);
    const cuenta = new Map(); largos.forEach(n => cuenta.set(n, (cuenta.get(n) || 0) + 1));
    const [L, veces] = [...cuenta].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0] || [0, 0];
    // Un renglón de más con una sola palabra al final de una estrofa es basura de la orilla ("Orla,").
    if (L >= 2 && veces >= 2) for (const s of secciones) if (s.lineas.length === L + 1 && s.lineas[L].split(/\s+/).length === 1) s.lineas.pop();
    if (L >= 2 && veces >= 2) secciones = secciones.flatMap(s => {
      if (s.lineas.length < 2 * L || s.lineas.length % L) return [s];
      const partes = [];
      for (let i = 0; i < s.lineas.length; i += L) partes.push({ tipo: i ? 'estrofa' : s.tipo, lineas: s.lineas.slice(i, i + L) });
      return partes;
    });
  }
  // El coro se escribe una vez: quita repeticiones idénticas.
  const vistos = new Set();
  return secciones.filter(s => {
    if (!s.lineas.length) return false;
    if (s.tipo !== 'coro') return true;
    const k = s.lineas.join('\n').toLowerCase();
    if (vistos.has(k)) return false;
    vistos.add(k); return true;
  });
}

// Texto crudo (OCR) → { numero, titulo, secciones, otros }
// Una página del himnario trae varios himnos (el final del anterior, uno completo, el principio del siguiente):
// se separan por su encabezado. El principal es el primero con encabezado; los demás van en "otros".
// voc (opcional, de vocabulario.js) junta sílabas sueltas y separa palabras pegadas.
export function limpiarTexto(texto, tipo = 'himno', { voc = null } = {}) {
  let lineas = String(texto || '').replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/[|¦]/g, ' ').replace(/\s+/g, ' ').trim());
  // Palabra partida al final del renglón: "ale-" + "luya"
  for (let i = 0; i < lineas.length - 1; i++) {
    const m = lineas[i].match(/^(.*\p{L})\s*[-‐‑]$/u);
    if (m && /^\p{Ll}/u.test(lineas[i + 1])) { lineas[i] = m[1] + lineas[i + 1]; lineas[i + 1] = ''; }
  }
  lineas = unirEncabezado(lineas).map(l => esRuido(l) ? '' : quitarPuntosSueltos(juntarSilabas(l)));

  // Partes por encabezado
  const cantos = [];
  let cur = { numero: null, titulo: '', lineas: [], previo: true };
  for (const l of lineas) {
    const e = l && esEncabezado(l);
    if (e) { cantos.push(cur); cur = { numero: e.numero, titulo: tituloBonito(e.titulo, voc), lineas: [] }; continue; }
    cur.lineas.push(l);
  }
  cantos.push(cur);
  const conEncabezado = cantos.filter(c => !c.previo);
  if (!conEncabezado.length) return limpiarSinEncabezado(lineas, tipo, voc);
  const leidos = conEncabezado.map(c => ({ numero: c.numero, titulo: c.titulo, secciones: partirLargas(leerCanto(c.lineas, tipo, voc, c.titulo), tipo) }));
  // Himnario: si el título coincide con uno del himnario base, su número manda (el lector confunde 1 con 7).
  if (tipo === 'himno' && voc?.himnos) for (const c of leidos) c.numero = numeroDelHimnario(c.numero, c.titulo, voc.himnos);
  // ¿Ya viene en el himnario o los coros base? Entonces su letra (sin errores del lector) está a un clic.
  if (voc?.base) for (const c of leidos) c.enBase = buscarEnBase(c, voc.base, tipo === 'coro' ? 'coro' : 'hymn');
  const [principal, ...otros] = leidos;
  return { ...principal, otros: otros.filter(o => o.secciones.length || o.titulo) };
}

// El canto de la foto en el himnario o los coros base: se comparan las palabras (sin acentos) de lo que se
// leyó con las de cada canto. Tiene que coincidir casi todo lo leído y buena parte del canto, y ganarle
// claro al segundo lugar; si no, no se propone nada.
const palabrasDe = t => new Set((String(t).match(/\p{L}{3,}/gu) || []).map(w => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')));
const palabrasBase = new WeakMap();
export function buscarEnBase(canto, base, kind) {
  const leidas = palabrasDe([canto.titulo, ...(canto.secciones || []).flatMap(s => s.lineas)].join(' '));
  if (leidas.size < 8) return null;
  const puntos = [];
  for (const s of base) {
    if (kind && s.kind !== kind) continue;
    let p = palabrasBase.get(s);
    if (!p) palabrasBase.set(s, p = palabrasDe([s.title, ...s.sections.flatMap(x => x.lines || [])].join(' ')));
    let comun = 0; for (const w of leidas) if (p.has(w)) comun++;
    const precision = comun / leidas.size, cobertura = comun / Math.max(1, p.size);
    puntos.push({ s, precision, cobertura, total: precision * cobertura });
  }
  puntos.sort((a, b) => b.total - a.total);
  const [uno, dos] = puntos;
  if (!uno) return null;
  const segundo = dos?.total || 0;
  // Casi todo lo leído está en ese canto y es buena parte de él; o (si la foto trae solo un pedazo, porque el
  // himno sigue en la otra página) todo lo leído está ahí y ningún otro se le acerca.
  const completo = uno.precision >= 0.6 && uno.cobertura >= 0.35 && uno.total > segundo * 1.3;
  const pedazo = uno.precision >= 0.85 && uno.cobertura >= 0.15 && uno.total > segundo * 3;
  if (!completo && !pedazo) return null;
  return uno.s;
}

export function numeroDelHimnario(numero, titulo, himnos) {
  const k = soloLetras(titulo);
  if (k.length < 6) return numero;
  const iguales = himnos.filter(h => {
    const t = soloLetras(h.titulo);
    return t === k || (t.length >= 8 && k.startsWith(t)) || (k.length >= 8 && t.startsWith(k));
  });
  if (iguales.some(h => h.numero === numero)) return numero;
  return iguales.length === 1 ? iguales[0].numero : numero;
}

// En partitura los renglones son sistemas del pentagrama y a veces cortan la frase donde caiga.
// Un pedazo suelto ("Ciertamente") o un renglón que acaba en "y", "de", "que"… se pega al siguiente;
// luego los renglones muy largos se parten en la puntuación.
const ENLACE = /\s(y|e|o|u|de|del|que|tu|su|mi|el|la|los|las|en|a|al|con|por|para|es)$/i;
function partirLargas(secciones, tipo) {
  if (tipo !== 'coro') return secciones;
  const juntar = ls => {
    const out = [];
    for (const l of ls) {
      const ult = out[out.length - 1];
      if (ult != null && !/[,;.!?:]$/.test(ult) && (ult.split(' ').length <= 2 || ENLACE.test(ult))) out[out.length - 1] = ult + ' ' + l;
      else out.push(l);
    }
    return out;
  };
  // Renglones largos: en pedazos por la puntuación; los que terminan en coma se reagrupan hasta unos 40 caracteres.
  const partir = ls => ls.flatMap(l => {
    if (l.length <= 48) return [l];
    const out = [];
    for (const p of l.split(/(?<=[,;.!?])\s+(?=\p{L}|¿|¡)/u).map(x => x.trim()).filter(Boolean)) {
      const ult = out[out.length - 1];
      if (ult != null && /,$/.test(ult) && (ult + ' ' + p).length <= 40) out[out.length - 1] = ult + ' ' + p; else out.push(p);
    }
    return out;
  });
  return secciones.map(s => ({ ...s, lineas: juntar(partir(juntar(s.lineas))).flatMap(l => l.length <= 70 ? [l] : partirMitad(l)) }));
}
function partirMitad(l) {
  const ps = l.split(' '); let mejor = 1, dif = Infinity, acum = 0;
  for (let k = 1; k < ps.length; k++) { acum += ps[k - 1].length + 1; const d = Math.abs(acum - l.length / 2); if (d < dif) { dif = d; mejor = k; } }
  return [ps.slice(0, mejor).join(' '), ps.slice(mejor).join(' ')];
}

// Sin encabezado reconocible: lo primero que parece número y título, y lo demás es letra.
function limpiarSinEncabezado(lineas, tipo, voc) {
  let numero = null, titulo = '', i = 0;
  for (; i < lineas.length; i++) {
    let l = lineas[i]; if (!l) continue;
    const m = l.match(/^(\d{1,4})\s*[.\-–—]?\s*(.*)$/);
    if (m && numero == null) { numero = Number(m[1]); l = m[2]; if (!l) continue; }
    if (pareceLetra(l, 'himno') && conPalabras(l, voc)) { titulo = tituloBonito(l.replace(/[.,;:]+$/, ''), voc); i++; break; }
  }
  return { numero, titulo, secciones: partirLargas(leerCanto(lineas.slice(i), tipo, voc, titulo), tipo), otros: [] };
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
