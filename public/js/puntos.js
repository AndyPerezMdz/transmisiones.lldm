// Subtema y puntos del tema: lo que dice el expositor ("hablaremos de cinco puntos…",
// "el primer punto es…", "el subtema es…") y el renglón que sale debajo del letrero del tema.

const ORD = { primer: 1, primero: 1, primera: 1, segundo: 2, segunda: 2, tercer: 3, tercero: 3, tercera: 3, cuarto: 4, cuarta: 4,
  quinto: 5, quinta: 5, sexto: 6, sexta: 6, septimo: 7, septima: 7, octavo: 8, octava: 8, noveno: 9, novena: 9, decimo: 10, decima: 10 };
const NUM = { uno: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12 };
const ORD_RE = Object.keys(ORD).sort((a, b) => b.length - a.length).join('|');
const NUM_RE = Object.keys(NUM).sort((a, b) => b.length - a.length).join('|');
const aNumero = w => /^\d+$/.test(w) ? Number(w) : NUM[w] ?? ORD[w] ?? null;

// Minúsculas y sin acentos, letra por letra: así las posiciones sirven para recortar el texto original.
const llave = s => [...s].map(c => (c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase() || c)[0]).join('');

// Lo que sigue a "porque", "dice"… ya es la explicación, no el nombre del punto.
const EXPLICA = /\s+(?:porque|ya\s+que|pues|dice|como\s+dice|que\s+dice|vamos\s+a|leamos|leer)\b/i;
function recorta(orig, desde, hasta) {
  let t = orig.slice(desde, hasta);
  const e = llave(t).search(EXPLICA);
  if (e > 0 && t.slice(0, e).trim().split(/\s+/).length >= 2) t = t.slice(0, e);
  t = t.replace(/^[\s:,.;-]+|[\s,;:-]+$/g, '').replace(/\s+y$/i, '').replace(/[.]+$/, '').trim();
  if (t.length > 90) t = t.slice(0, 88).replace(/\s+\S*$/, '') + '…';
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}

// Devuelve lo que encontró en una frase: { total, puntos: [{ n, texto }], subtema }
// esperando: ya anunció cuántos puntos son (en una frase anterior), así que "primero…", "en segundo lugar…"
// o "número tres…" también cuentan aunque no diga la palabra "punto".
export function detectarPuntos(texto, { esperando = false } = {}) {
  const orig = [...String(texto || '').normalize('NFC')].join('');
  const k = llave(orig);
  // menciones: números de punto dichos, aunque no venga el nombre ("pasemos al segundo punto").
  const out = { total: null, puntos: [], subtema: '', menciones: [] };

  const tot = k.match(new RegExp(`\\b(\\d{1,2}|${NUM_RE})\\s+puntos\\b`));
  if (tot) { const n = aNumero(tot[1]); if (n >= 2 && n <= 12) out.total = n; }

  const sub = k.match(/\bsubtema\b(?:\s+(?:de\s+hoy\s+)?(?:es|sera|se\s+llama|lleva\s+por\s+nombre))?[\s:,]+/);
  if (sub) {
    const desde = sub.index + sub[0].length;
    const fin = k.slice(desde).search(new RegExp(`[.!?]|\\b(?:(?:el|la)\\s+)?(?:${ORD_RE})\\s+punto\\b|\\b\\d{1,2}\\s+puntos\\b|\\b(?:${NUM_RE})\\s+puntos\\b`));
    out.subtema = recorta(orig, desde, fin < 0 ? undefined : desde + fin);
  }

  // Marcas de punto: "el primer punto (es) …", "punto número dos …", y si anunció cuántos, también "primero …, segundo …".
  const marcas = [];
  const conPunto = new RegExp(`\\b(?:(?:el|la)\\s+)?(${ORD_RE})\\s+punto\\b(?:\\s+(?:es|sera|se\\s+llama|trata\\s+(?:de|sobre)|habla\\s+de))?[\\s:,]*`, 'g');
  const numerado = new RegExp(`\\bpunto\\s+(?:numero\\s+)?(\\d{1,2}|${NUM_RE})\\b(?:\\s+(?:es|sera|se\\s+llama|trata\\s+(?:de|sobre)))?[\\s:,]*`, 'g');
  // Los libros de la Biblia con número ("segunda de Corintios", "el primer libro de Reyes") no son puntos.
  const LIBRO = '(?!\\s+(?:(?:libro|carta|epistola)\\s+)?(?:(?:de|a)\\s+)?(?:(?:los|las|la)\\s+)?(?:reyes|samuel|cronicas|corintios|tesalonicenses|timoteo|pedro|juan)\\b)';
  const suelto = new RegExp(`(?:^|[\\s,;:.])(?:(?:el|la|en)\\s+)?(${ORD_RE})${LIBRO}(?:\\s+(?:es|sera|lugar))?[\\s:,]+`, 'g');
  const numero = new RegExp(`(?:^|[\\s,;:.])(?:el\\s+)?numero\\s+(\\d{1,2}|${NUM_RE})\\b[\\s:,]*`, 'g');
  for (const re of [conPunto, numerado, ...(out.total || esperando ? [suelto, numero] : [])]) {
    for (const m of k.matchAll(re)) {
      const n = aNumero(m[1]);
      if (n && n <= 12 && !marcas.some(x => Math.abs(x.i - m.index) < 4)) marcas.push({ n, i: m.index, fin: m.index + m[0].length });
    }
  }
  marcas.sort((a, b) => a.i - b.i);
  out.menciones = [...new Set(marcas.map(m => m.n))];
  marcas.forEach((m, j) => {
    // Hasta el siguiente punto o hasta que termine la oración ("…el amor. Leamos Juan 3:16" → "El amor").
    let hasta = j + 1 < marcas.length ? marcas[j + 1].i : k.length;
    const punto = k.slice(m.fin, hasta).search(/[.!?;]\s|[.!?]$/);
    if (punto >= 0) hasta = m.fin + punto;
    const texto = recorta(orig, m.fin, hasta);
    if (texto.length >= 3 && !out.puntos.some(p => p.n === m.n)) out.puntos.push({ n: m.n, texto });
  });
  return out;
}

// Junta lo que se va escuchando: el anuncio y los puntos pueden llegar en frases distintas.
export function juntarPropuesta(prev, nuevo) {
  const p = { total: prev?.total || null, puntos: [...(prev?.puntos || [])], subtema: prev?.subtema || '' };
  if (nuevo.total) p.total = nuevo.total;
  if (nuevo.subtema) p.subtema = nuevo.subtema;
  // Un punto que ya tiene texto no se cambia (la frase siguiente suele ser la explicación).
  for (const x of nuevo.puntos) if (!p.puntos.some(y => y.n === x.n)) p.puntos.push(x);
  p.puntos.sort((a, b) => a.n - b.n);
  return p;
}
export const propuestaVacia = p => !p || (!p.total && !p.subtema && !p.puntos.length);

// Lista de puntos para la cabina, a partir de la propuesta: los que faltan quedan vacíos.
export function puntosDePropuesta(p) {
  const n = Math.max(p.total || 0, ...p.puntos.map(x => x.n), 0);
  return Array.from({ length: n }, (_, i) => p.puntos.find(x => x.n === i + 1)?.texto || '');
}

// Renglón debajo del letrero del tema: "Subtema · Punto 2: La fe"
export function notaTema(tema) {
  if (!tema) return '';
  const partes = [];
  if (tema.subtema) partes.push(tema.subtema);
  const i = tema.punto ?? -1;
  if (i >= 0 && i < (tema.puntos?.length || 0)) partes.push(`Punto ${i + 1}${tema.puntos[i] ? ': ' + tema.puntos[i] : ''}`);
  return partes.join(' · ');
}

// Para el editor: un punto por renglón; se quitan "1." o "1)" al inicio.
export function leerListaPuntos(texto) {
  return String(texto || '').split('\n').map(l => l.replace(/^\s*(?:\d{1,2}\s*[.)-]|[-•*])\s*/, '').trim()).filter(Boolean).slice(0, 12).map(l => l.slice(0, 120));
}
