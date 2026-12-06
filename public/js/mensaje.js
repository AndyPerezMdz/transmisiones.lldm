// Mensajes en pantalla completa (por ejemplo, un saludo que llegó por WhatsApp).
// Se pega el texto tal cual; aquí se respeta el formato de WhatsApp (*negritas*, _cursivas_,
// ~tachado~ y ```código``` se quitan) y se parte en diapositivas que se lean bien en las TVs.

export const MAX_TEXTO = 6000;
const POR_DIAPOSITIVA = 360;   // letras por diapositiva, aprox. (a 1920×1080 se lee cómodo)
const MAX_PARRAFOS = 5;

// "Hola *hermanos* _queridos_" → [{ t: 'Hola ' }, { t: 'hermanos', b: true }, { t: ' ' }, { t: 'queridos', i: true }]
export function segmentos(texto) {
  const limpio = String(texto).replace(/```([\s\S]*?)```/g, '$1').replace(/~([^~\n]+)~/g, '$1');
  const out = [];
  const re = /(^|[\s(¡¿"'“])([*_])(?=\S)([^\n]*?\S)\2(?=$|[\s.,;:!?)"'”…])/g;
  let pos = 0, m;
  const push = (t, fmt = {}) => {
    if (!t) return;
    // Lo que queda adentro también puede traer el otro formato: "*_hola_*"
    if (fmt.b || fmt.i) {
      const inner = t.match(/^([*_])(\S[^\n]*?\S|\S)\1$/);
      if (inner) return push(inner[2], { ...fmt, [inner[1] === '*' ? 'b' : 'i']: true });
    }
    const prev = out[out.length - 1];
    if (prev && !!prev.b === !!fmt.b && !!prev.i === !!fmt.i) prev.t += t;
    else out.push({ t, ...(fmt.b ? { b: true } : {}), ...(fmt.i ? { i: true } : {}) });
  };
  while ((m = re.exec(limpio))) {
    push(limpio.slice(pos, m.index) + m[1]);
    push(m[3], m[2] === '*' ? { b: true } : { i: true });
    pos = m.index + m[0].length;
  }
  push(limpio.slice(pos));
  return out;
}

const largo = segs => segs.reduce((n, s) => n + s.t.length, 0);

// Párrafo demasiado largo → trozos por oraciones (y por palabras si una oración no cabe).
function partirParrafo(p) {
  if (p.length <= POR_DIAPOSITIVA) return [p];
  const oraciones = p.match(/[^.!?…]+(?:[.!?…]+["'”)]*\s*|$)/g)?.map(s => s.trim()).filter(Boolean) || [p];
  const trozos = [];
  let cur = '';
  const meter = s => { if (cur && (cur + ' ' + s).length > POR_DIAPOSITIVA) { trozos.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s; };
  for (const o of oraciones) {
    if (o.length <= POR_DIAPOSITIVA) { meter(o); continue; }
    for (const w of o.split(/\s+/)) meter(w);
  }
  if (cur) trozos.push(cur);
  return trozos;
}

// Texto → diapositivas: cada una con sus párrafos (cada párrafo, una lista de segmentos con formato).
export function partirMensaje(texto) {
  const parrafos = String(texto || '').replace(/\r\n?/g, '\n').slice(0, MAX_TEXTO)
    .split(/\n\s*\n/).map(p => p.split('\n').map(l => l.trim()).filter(Boolean).join('\n')).filter(Boolean)
    .flatMap(partirParrafo);
  const diapos = [];
  let cur = [], n = 0;
  for (const p of parrafos) {
    if (cur.length && (n + p.length > POR_DIAPOSITIVA || cur.length >= MAX_PARRAFOS)) { diapos.push(cur); cur = []; n = 0; }
    cur.push(p); n += p.length;
  }
  if (cur.length) diapos.push(cur);
  // Los saltos de renglón dentro de un párrafo se respetan (firmas, listas).
  return diapos.map(ps => ps.map(p => p.split('\n').map(segmentos)));
}

// Para títulos y la lista de la cabina: sin asteriscos ni guiones bajos.
export const textoPlano = t => segmentos(t).map(s => s.t).join('');

export function armarMensaje({ titulo = '', texto = '' } = {}) {
  titulo = textoPlano(String(titulo).trim()).slice(0, 120);
  const partes = partirMensaje(texto);
  if (!partes.length) return null;
  const plano = textoPlano(String(texto)).replace(/\s+/g, ' ').trim();
  const resumen = plano.length > 48 ? plano.slice(0, 46).replace(/\s+\S*$/, '') + '…' : plano;
  const label = 'Mensaje: ' + (titulo || resumen);
  // La clave cambia con el texto: si lo corrigen y lo vuelven a poner, se ve el cambio.
  let h = 0; for (const c of titulo + '|' + texto) h = (h * 31 + c.charCodeAt(0)) | 0;
  return {
    kind: 'mensaje', key: 'm|' + (h >>> 0).toString(36), label,
    banner: { tag: 'Mensaje', title: titulo || resumen },
    slides: partes.map((parrafos, i) => ({
      header: titulo, parrafos, corto: partes.length === 1 && largo(parrafos.flat(2)) < 140,
      parte: partes.length > 1 ? `${i + 1} de ${partes.length}` : '',
      text: parrafos.map(p => p.map(l => l.map(s => s.t).join('')).join(' / ')).join(' · '),
    })),
  };
}
