// Vocabulario en español (de la Biblia y de los cantos base) para arreglar lo que lee el OCR:
// sílabas de partitura separadas ("Cier ta men te" → "Ciertamente") y palabras pegadas
// ("deDios", "Consu poder" → "de Dios", "Con su poder"). Lo usa foto-texto.js.

// Clave sin acentos ni mayúsculas (la ñ se queda): el OCR a veces se come los acentos.
export const clave = w => String(w).toLowerCase().replace(/ñ/g, '\u0001').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0001/g, 'ñ');

// textos: cualquier cantidad de cadenas. Devuelve { costo(palabra) } (más bajo = más común).
export function crearVocabulario(textos) {
  const cuenta = new Map(), formas = new Map();
  let total = 0;
  for (const t of textos) for (const w of String(t).match(/\p{L}+/gu) || []) {
    const k = clave(w); cuenta.set(k, (cuenta.get(k) || 0) + 1); total++;
    // Cómo se escribe (con acentos): la forma en minúsculas más común.
    const f = w.toLowerCase(), fs = formas.get(k) || formas.set(k, new Map()).get(k);
    fs.set(f, (fs.get(f) || 0) + 1);
  }
  const lt = Math.log(total + 1);
  return {
    tiene: w => cuenta.has(clave(w)),
    // -log P(palabra); las desconocidas cuestan mucho, y más entre más largas.
    costo: w => { const c = cuenta.get(clave(w)); return c ? lt - Math.log(c) : 10 + 2 * w.length; },
    // La palabra con sus acentos (el OCR los pierde en los títulos en mayúsculas): "demosle" → "démosle".
    // ¿Esta palabra solo se escribe con acento? ("jesus" → "Jesús"; "esta" no, porque también existe sin acento)
    acento: w => { const fs = formas.get(clave(w)), min = w.toLowerCase(); if (!fs || fs.has(min) || [...fs.keys()].some(f => f === min)) return null; const f = [...fs].sort((a, b) => b[1] - a[1])[0][0]; return f.length === min.length ? f : null; },
    forma: w => { const fs = formas.get(clave(w)); if (!fs) return null; let m = null, n = 0; for (const [f, c] of fs) if (c > n) { m = f; n = c; } return m; },
    tamano: cuenta.size
  };
}

// Toda la letra de una línea, reacomodada en palabras del vocabulario.
// Juntar dos pedazos que estaban separados por espacio no cuesta nada (son sílabas); cortar dentro de lo que el
// OCR leyó junto cuesta un poco (CORTE), salvo de minúscula a mayúscula ("deDios"). La puntuación siempre corta
// y se queda pegada a la palabra de antes. Gana la combinación más probable.
const CORTE = 3, PEGAR = 2, MAX_PALABRA = 22;
export function arreglarLinea(linea, voc) {
  if (!voc) return linea;
  const letras = [], libre = [], punt = [];   // libre[i]: se puede cortar antes de la letra i sin costo
  const espacioAntes = [];                     // había espacio antes de la letra i (otro pedazo del OCR)
  let espacio = true, pend = '', prefijo = '';
  for (const ch of String(linea)) {
    if (/\p{L}/u.test(ch)) {
      const i = letras.length;
      libre[i] = espacio || (i > 0 && /\p{Ll}/u.test(letras[i - 1]) && /\p{Lu}/u.test(ch));
      espacioAntes[i] = espacio && i > 0;
      if (pend) { if (i > 0) punt[i - 1] = (punt[i - 1] || '') + pend; else prefijo += pend; pend = ''; libre[i] = true; }
      letras.push(ch); espacio = false;
    } else if (/\s/.test(ch)) espacio = true;
    else { pend += ch; espacio = true; }
  }
  if (pend) { if (letras.length) punt[letras.length - 1] = (punt[letras.length - 1] || '') + pend; else prefijo += pend; }
  const n = letras.length;
  if (!n) return linea;
  // Pegarle algo a una palabra que ya estaba completa ("Dios" + "es" → "Dioses") cuesta: así solo se juntan
  // sílabas sueltas ("gran" + "de" sí, porque "grande" es mucho más probable).
  const pegar = new Array(n).fill(0);
  const inicios = [0]; for (let i = 1; i < n; i++) if (espacioAntes[i]) inicios.push(i);
  inicios.push(n);
  for (let k = 1; k < inicios.length - 1; k++) {
    const antes = letras.slice(inicios[k - 1], inicios[k]).join(''), despues = letras.slice(inicios[k], inicios[k + 1]).join('');
    if (antes.length >= 3 && voc.tiene(antes)) pegar[inicios[k]] += PEGAR;
    // "Ve a Dios" no es "Vea Dios": una palabra de una letra (a, y, o, e) casi nunca es sílaba de la anterior.
    if (despues.length === 1 && voc.tiene(despues)) pegar[inicios[k]] += 3;
  }
  // La puntuación en medio no se puede cruzar: una palabra no puede tener puntuación adentro.
  const tope = new Array(n).fill(false); for (let i = 0; i < n; i++) if (punt[i]) tope[i] = true;
  const mejor = new Array(n + 1).fill(Infinity), desde = new Array(n + 1).fill(0);
  mejor[0] = 0;
  for (let i = 0; i < n; i++) {
    if (mejor[i] === Infinity) continue;
    const cortar = i === 0 || libre[i] ? 0 : CORTE;
    let w = '';
    let extra = 0;
    for (let j = i; j < Math.min(n, i + MAX_PALABRA); j++) {
      if (j > i) extra += pegar[j];
      w += letras[j];
      const c = mejor[i] + cortar + extra + voc.costo(w);
      if (c < mejor[j + 1]) { mejor[j + 1] = c; desde[j + 1] = i; }
      if (tope[j]) break;
    }
  }
  const palabras = [];
  for (let f = n; f > 0; f = desde[f]) palabras.unshift([desde[f], f]);
  return prefijo + palabras.map(([a, b]) => corregir(letras.slice(a, b).join(''), voc) + (punt[b - 1] || '')).join(' ');
}

// Letras que el OCR confunde ("pucrta" → "puerta", "rn" → "m"): si la palabra no existe y cambiando una de esas
// sale una palabra conocida, se usa la más común (respetando la mayúscula del principio).
const CONFUSIONES = [['c', 'e'], ['e', 'c'], ['u', 'n'], ['n', 'u'], ['i', 'l'], ['l', 'i'], ['í', 'i'], ['rn', 'm'], ['m', 'rn'], ['cl', 'd'], ['1', 'l'], ['0', 'o']];
function corregir(w, voc) {
  if (w.length >= 4 && voc.tiene(w)) {
    // Bien escrita pero sin su acento (el lector los pierde): se le pone si esa palabra siempre lo lleva.
    const a = voc.acento?.(w);
    return a ? (/^\p{Lu}/u.test(w) ? a.charAt(0).toUpperCase() + a.slice(1) : a) : w;
  }
  if (w.length < 4) return w;
  let mejor = null, costo = Infinity;
  const min = w.toLowerCase();
  for (const [a, b] of CONFUSIONES) for (let i = min.indexOf(a); i >= 0; i = min.indexOf(a, i + 1)) {
    const c = min.slice(0, i) + b + min.slice(i + a.length);
    if (voc.tiene(c) && voc.costo(c) < costo) { costo = voc.costo(c); mejor = c; }
  }
  if (!mejor) return w;
  mejor = voc.forma(mejor) || mejor;
  return /^\p{Lu}/u.test(w) ? mejor.charAt(0).toUpperCase() + mejor.slice(1) : mejor;
}

let cargado = null;
// En el navegador: la Biblia y los cantos base (se guardan en el navegador después de la primera vez).
export function cargarVocabulario() {
  let himnos = [];
  const base = [];
  return cargado ??= Promise.all([
    fetch('/data/rv1909.json').then(r => r.json()).then(b => b.books.flatMap(x => x.chapters.flat())),
    ...['himnario', 'coros'].map(f => fetch(`/data/catalogo-base/${f}.json`).then(r => r.json())
      .then(l => {
        if (f === 'himnario') himnos = l.map(s => ({ numero: s.number, titulo: s.title }));
        base.push(...l.map(s => ({ kind: f === 'himnario' ? 'hymn' : 'coro', number: s.number, title: s.title, sections: s.sections || [] })));
        return l;
      })
      .then(l => l.map(s => (s.sections || []).map(x => (x.lines || []).join(' ')).join(' ') + ' ' + s.title)))
  ]).then(partes => Object.assign(crearVocabulario(partes.flat()), { himnos, base })).catch(() => { cargado = null; return null; });
}
