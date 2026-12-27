// Perfil de cada persona (nombre, foto) y sus preferencias, que la siguen a cualquier computadora.
// Si todavía no se corre el SQL de perfiles (supabase/todo.sql), todo sigue funcionando como antes:
// las preferencias se quedan solo en esta computadora.
import { demo, supa } from './db.js';

const DEMO_KEY = 'cabina-demo-perfil';
const LOCALES_KEY = 'cabina-prefs-solo-aqui'; // "1": no las comparte con las demás computadoras
// Lo que sigue a la persona: tema claro u oscuro, modo experto, la guía ya vista, paneles plegados
// y, por sala, la vista previa (simulada u OBS).
const SINC = ['tema', 'cabina-estilo', 'cabina-novedades-vista', 'cabina-experto', 'cabina-modo-elegido', 'cabina-guia-vista', 'cabina-voz-plegada', 'cabina-historial-plegado', 'cabina-cola-plegada', 'cabina-previo'];
const SINC_PREFIJOS = ['cabina-vista:', 'diseno-obs:'];
export const esPreferencia = k => SINC.includes(k) || SINC_PREFIJOS.some(p => k.startsWith(p));

const ls = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }
};
export const prefsSoloAqui = () => ls.get(LOCALES_KEY) === '1';
export function setPrefsSoloAqui(on) { ls.set(LOCALES_KEY, on ? '1' : '0'); if (!on) programarSubida(0); }

// La tabla no existe (falta correr el SQL): no es un error para la persona.
const faltaTabla = e => e && (e.code === '42P01' || e.code === 'PGRST205' || /perfiles/.test(e.message || '') && /exist|schema cache/i.test(e.message || ''));

let cache = null;
// { id, email, nombre, foto, fotoUrl, preferencias, sinTabla }
export function miPerfil(forzar = false) {
  if (cache && !forzar) return cache;
  cache = (async () => {
    if (demo) {
      let p = {}; try { p = JSON.parse(ls.get(DEMO_KEY) || '{}'); } catch {}
      return { id: 'demo', email: 'demo', nombre: p.nombre || '', foto: null, fotoUrl: p.fotoUrl || null, preferencias: {}, sinTabla: false, demo: true };
    }
    const sb = await supa();
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return null;
    const u = session.user;
    const base = { id: u.id, email: u.email, nombre: u.user_metadata?.name || '', foto: null, fotoUrl: null, preferencias: {}, sinTabla: false };
    const { data, error } = await sb.from('perfiles').select('nombre, foto, preferencias').eq('id', u.id).maybeSingle();
    if (error) return { ...base, sinTabla: faltaTabla(error), error };
    if (!data) return base;
    return { ...base, nombre: data.nombre || base.nombre, foto: data.foto, fotoUrl: await urlFoto(data.foto), preferencias: data.preferencias || {} };
  })().catch(() => null);
  return cache;
}

export async function urlFoto(ruta) {
  if (!ruta || demo) return null;
  const sb = await supa();
  const { data } = await sb.storage.from('avatares').createSignedUrl(ruta, 60 * 60 * 24);
  return data?.signedUrl || null;
}

// Guarda nombre y/o foto. El nombre también queda en la cuenta (así lo ven los avisos de "también está abierta").
export async function guardarPerfil({ nombre, foto } = {}) {
  if (demo) {
    let p = {}; try { p = JSON.parse(ls.get(DEMO_KEY) || '{}'); } catch {}
    if (nombre !== undefined) p.nombre = nombre;
    if (foto !== undefined) p.fotoUrl = foto;
    ls.set(DEMO_KEY, JSON.stringify(p)); cache = null; return;
  }
  const sb = await supa();
  const { data: { session } } = await sb.auth.getSession();
  const fila = { id: session.user.id };
  if (nombre !== undefined) fila.nombre = nombre;
  if (foto !== undefined) fila.foto = foto;
  const { error } = await sb.from('perfiles').upsert(fila, { onConflict: 'id' });
  if (nombre !== undefined) await sb.auth.updateUser({ data: { name: nombre } });
  cache = null;
  if (error) throw faltaTabla(error) ? new Error('Falta correr el SQL de perfiles en Supabase (supabase/todo.sql).') : error;
}

// Sube la foto (ya recortada a cuadro) a la carpeta de la persona y devuelve su ruta.
export async function subirFoto(blob) {
  const sb = await supa();
  const { data: { session } } = await sb.auth.getSession();
  const ruta = `${session.user.id}/foto-${Date.now()}.webp`;
  const { error } = await sb.storage.from('avatares').upload(ruta, blob, { contentType: 'image/webp', upsert: false });
  if (error) throw error;
  return ruta;
}
export async function borrarFoto(ruta) {
  if (!ruta || demo) return;
  const sb = await supa();
  await sb.storage.from('avatares').remove([ruta]);
}

// ---------- Preferencias ----------
function leerLocales() {
  const out = {};
  try {
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (esPreferencia(k)) out[k] = localStorage.getItem(k); }
  } catch {}
  return out;
}

let subirTimer = null, aplicando = false, listo = false;
function programarSubida(ms = 1500) {
  if (demo || !listo || prefsSoloAqui()) return;
  clearTimeout(subirTimer);
  subirTimer = setTimeout(async () => {
    try {
      const sb = await supa();
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return;
      await sb.from('perfiles').upsert({ id: session.user.id, preferencias: leerLocales() }, { onConflict: 'id' });
    } catch {}
  }, ms);
}

// Al abrir cualquier página: trae las preferencias de la persona y avisa a la página lo que cambió
// (evento "preferencias" con detail.cambiadas). Desde ahí, cada cambio se sube solo.
let iniciado = false;
export async function iniciarPreferencias() {
  if (iniciado || demo) return; iniciado = true;
  // Cualquier cambio a una preferencia (en esta pestaña) se sube un momento después.
  const original = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    original.call(this, k, v);
    if (this === window.localStorage && !aplicando && esPreferencia(k)) programarSubida();
  };
  const p = await miPerfil();
  if (!p || p.sinTabla || p.error) return;
  listo = true;
  if (prefsSoloAqui()) return;
  const remotas = p.preferencias || {};
  if (!Object.keys(remotas).length) { programarSubida(0); return; } // primera vez: sube lo de esta computadora
  const cambiadas = [];
  aplicando = true;
  for (const [k, v] of Object.entries(remotas)) {
    if (!esPreferencia(k) || typeof v !== 'string') continue;
    if (ls.get(k) !== v) { ls.set(k, v); cambiadas.push(k); }
  }
  aplicando = false;
  if (cambiadas.length) window.dispatchEvent(new CustomEvent('preferencias', { detail: { cambiadas } }));
}
