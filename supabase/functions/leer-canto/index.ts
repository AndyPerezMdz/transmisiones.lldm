// Lee un canto desde fotos (partitura de coro o página del himnario) con la IA de Claude.
// La app sube las fotos al bucket privado "capturas" y manda aquí sus rutas.
// Las fotos se descargan con el token de quien llama, así que las reglas del bucket deciden
// quién puede leer qué. La app borra las fotos cuando el canto se guarda o se descarta.
//
// Secretos (Supabase → Edge Functions → Secrets):
//   ANTHROPIC_API_KEY  obligatorio
//   ANTHROPIC_MODEL    opcional (por defecto claude-sonnet-5-5)
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const INSTRUCCIONES = {
  coro: `Es una PARTITURA de un coro (canto corto). La letra está debajo de los pentagramas, partida en sílabas.
- Ignora notas, claves, compases, acordes, indicaciones de tempo o dinámica, números de compás, autor, arreglista, derechos y números de página.
- Junta las sílabas en palabras: "a - le - lu - ya", "a- le- lu- ya" o "a_le_lu_ya" es "aleluya". Quita guiones bajos y líneas de prolongación.
- Si hay varias estrofas apiladas bajo el mismo pentagrama (marcadas 1., 2., 3.), sepáralas en estrofas en ese orden.
- Si dice Coro, Estribillo o se repite igual, márcalo como coro. No escribas las repeticiones (signos de repetición, D.C., D.S.) más de una vez.
- Corta las líneas en frases musicales cortas, como se cantan (máximo unas 45 letras por línea).`,
  himno: `Es una PÁGINA DE HIMNARIO con texto plano: número, título y estrofas.
- Copia el texto tal cual, respetando cada renglón.
- Los números al inicio de estrofa (1, 2, 3…) solo indican el orden: no los copies en la letra.
- "Coro" o "Estribillo" marca el coro; escríbelo una sola vez aunque el libro lo repita.
- Ignora encabezados, pies de página, números de página y referencias bíblicas al margen.`,
};

const PROMPT = (tipo: 'coro' | 'himno') => `Transcribe la letra de este canto cristiano en español a partir de la(s) imagen(es).
${INSTRUCCIONES[tipo]}
Reglas generales:
- No inventes ni "corrijas" palabras; respeta acentos y ortografía. Si algo no se lee, escribe […].
- Si hay varias imágenes, son páginas seguidas del mismo canto.
Responde SOLO con JSON válido, sin texto antes ni después, con esta forma:
{"numero": número o null, "titulo": "texto", "secciones": [{"tipo": "estrofa" | "coro", "lineas": ["…", "…"]}], "dudas": "texto corto con lo que no se leyó bien, o vacío"}`;

function aBase64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function sacarJson(texto: string) {
  const limpio = texto.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  const a = limpio.indexOf('{'), b = limpio.lastIndexOf('}');
  return JSON.parse(a >= 0 && b > a ? limpio.slice(a, b + 1) : limpio);
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder({ error: 'Usa POST.' }, 405);

  const llave = Deno.env.get('ANTHROPIC_API_KEY');
  if (!llave) return responder({ error: 'sin-llave', detalle: 'Falta el secreto ANTHROPIC_API_KEY en Supabase.' }, 501);

  const auth = req.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return responder({ error: 'Inicia sesión.' }, 401);

  let cuerpo: { paths?: string[]; tipo?: string };
  try { cuerpo = await req.json(); } catch { return responder({ error: 'Cuerpo inválido.' }, 400); }
  const tipo = cuerpo.tipo === 'himno' ? 'himno' : 'coro';
  const paths = Array.isArray(cuerpo.paths) ? cuerpo.paths.filter(p => typeof p === 'string').slice(0, 4) : [];
  if (!paths.length) return responder({ error: 'No llegó ninguna foto.' }, 400);

  // Descarga con el token del usuario: si no es de su equipo, las reglas del bucket lo impiden.
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const imagenes = [];
  for (const p of paths) {
    const { data, error } = await sb.storage.from('capturas').download(p);
    if (error || !data) return responder({ error: 'No se pudo leer la foto: ' + (error?.message || p) }, 403);
    const tipoMime = ['image/jpeg', 'image/png', 'image/webp'].includes(data.type) ? data.type : 'image/jpeg';
    imagenes.push({ type: 'image', source: { type: 'base64', media_type: tipoMime, data: aBase64(new Uint8Array(await data.arrayBuffer())) } });
  }

  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': llave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: Deno.env.get('ANTHROPIC_MODEL') || 'claude-sonnet-5-5',
      max_tokens: 4000,
      messages: [{ role: 'user', content: [...imagenes, { type: 'text', text: PROMPT(tipo) }] }],
    }),
  });
  const res = await r.json().catch(() => null);
  if (!r.ok) return responder({ error: 'La IA no respondió: ' + (res?.error?.message || r.status) }, 502);
  const texto = (res?.content || []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('');
  try {
    const j = sacarJson(texto);
    const secciones = (Array.isArray(j.secciones) ? j.secciones : [])
      .map((s: { tipo?: string; lineas?: unknown[] }) => ({
        tipo: s.tipo === 'coro' ? 'coro' : 'estrofa',
        lineas: (Array.isArray(s.lineas) ? s.lineas : []).map(l => String(l).trim()).filter(Boolean).slice(0, 40),
      }))
      .filter((s: { lineas: string[] }) => s.lineas.length);
    return responder({
      numero: Number(j.numero) || null,
      titulo: String(j.titulo || '').trim().slice(0, 200),
      secciones,
      dudas: String(j.dudas || '').trim().slice(0, 300),
      motor: 'ia',
    });
  } catch {
    return responder({ error: 'La IA respondió algo que no se pudo entender. Intenta con otra foto.', crudo: texto.slice(0, 500) }, 502);
  }
});
