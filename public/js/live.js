// Sincroniza lo que está al aire y el diseño de cada sala.
// - Misma computadora (cabina → TVs): BroadcastChannel, instantáneo y sin internet.
// - Otras ventanas o programas (OBS, otra compu): Supabase Realtime.
// - Dentro de OBS, además, lo que la cabina manda directo por el WebSocket de OBS (sirve sin internet, ver obs-directo.js).
// Cada estado lleva "rev"; se aplica solo el más nuevo, venga de donde venga.
import { demo, supa } from './db.js';
import './sin-red.js';
import { escucharObsLocal } from './obs-directo.js';

const channelName = room => 'cabina-en-vivo:' + room;
const DEMO_DESIGN_KEY = room => 'cabina-diseno:' + room;

// practica: true → nada sale a la transmisión; el estado solo viaja a la vista previa de esta computadora.
export function createPublisher(room, { getState, onSyncChange = () => {}, practica = false }) {
  const bc = 'BroadcastChannel' in window ? new BroadcastChannel(channelName(practica ? 'practica:' + room : room)) : null;
  bc?.addEventListener('message', e => { if (e.data?.type === 'hello') bc.postMessage({ type: 'state', state: getState() }); });
  let pending = null, writing = false;

  async function flush() {
    if (writing || !pending) return;
    writing = true;
    const state = pending; pending = null;
    let failed = false;
    try {
      const sb = await supa();
      let { error } = await sb.from('rooms').update({ state }).eq('id', room);
      // Sesión vencida (la laptop se durmió, se cayó el internet un rato): se renueva y se reintenta.
      if (error && (error.code === 'PGRST301' || /jwt|token|expired/i.test(error.message || ''))) {
        await sb.auth.refreshSession().catch(() => {});
        ({ error } = await sb.from('rooms').update({ state }).eq('id', room));
      }
      if (error) throw error;
      onSyncChange('ok');
    } catch (err) {
      failed = true;
      onSyncChange('error', err.message);
      pending ??= state; // se reintenta con el temporizador
    } finally {
      writing = false;
      if (pending && !failed) setTimeout(flush, 0);
    }
  }
  setInterval(() => { if (pending) flush(); }, 5000);
  // Al volver el internet o al regresar a la pestaña, se manda de inmediato lo pendiente.
  const ahora = () => { if (pending) flush(); };
  addEventListener('online', ahora);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') ahora(); });

  return {
    publish(state) {
      bc?.postMessage({ type: 'state', state });
      if (demo || practica) return onSyncChange(practica ? 'practica' : 'demo');
      pending = state;
      flush();
    }
  };
}

export async function loadRoom(room) {
  if (demo) {
    let design = {};
    try { design = JSON.parse(localStorage.getItem(DEMO_DESIGN_KEY(room)) || '{}'); } catch {}
    return { id: room, name: 'Sala demo', state: {}, design, team_id: 'demo' };
  }
  const sb = await supa();
  // x-sala: sin sesión (OBS, TVs) solo se puede leer la sala cuyo id se trae; nadie puede listar las salas de todos.
  const { data, error } = await sb.from('rooms').select('id, name, state, design, team_id').eq('id', room).setHeader('x-sala', room).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function saveDesign(room, design) {
  if ('BroadcastChannel' in window) new BroadcastChannel(channelName(room)).postMessage({ type: 'design', design });
  if (demo) {
    try { localStorage.setItem(DEMO_DESIGN_KEY(room), JSON.stringify(design)); }
    catch { throw new Error('En modo demo las imágenes muy pesadas no caben en el navegador.'); }
    return;
  }
  const sb = await supa();
  const { error } = await sb.from('rooms').update({ design }).eq('id', room);
  if (error) throw new Error(error.message);
}

// previo: true → el estado llega solo de la vista previa de la cabina de esta computadora ("Previo", nunca sale al aire).
// obsLocal: { clave, puerto } → dentro de OBS, también escucha lo que la cabina manda directo (sin internet).
export function subscribe(room, onState, onDesign = () => {}, { practica = false, previo = false, obsLocal = null } = {}) {
  const local = practica ? 'practica:' : previo ? 'previo:' : null;
  let rev = -1, designJson = null;
  const apply = state => {
    if (!state || typeof state.rev !== 'number' || state.rev <= rev) return;
    rev = state.rev;
    onState(state);
  };
  const applyDesign = design => {
    const json = JSON.stringify(design || {});
    if (json === designJson) return;
    designJson = json;
    onDesign(design || {});
  };
  if ('BroadcastChannel' in window) {
    const bc = new BroadcastChannel(channelName(room));
    bc.addEventListener('message', e => {
      if (e.data?.type === 'state' && !local) apply(e.data.state);
      else if (e.data?.type === 'design') applyDesign(e.data.design);
    });
    if (local) {
      // En práctica (y en el Previo), el estado viene solo de la cabina de esta computadora.
      const bp = new BroadcastChannel(channelName(local + room));
      bp.addEventListener('message', e => { if (e.data?.type === 'state') apply(e.data.state); });
      bp.postMessage({ type: 'hello' });
    } else bc.postMessage({ type: 'hello' });
  }
  if (obsLocal && !local) escucharObsLocal(room, apply, obsLocal);
  const refresh = () => loadRoom(room).then(r => { if (r) { applyDesign(r.design); if (!local) apply(r.state); } }).catch(() => {});
  refresh();
  if (!demo) {
    // Si el canal de tiempo real se cae (internet, sesión), se vuelve a abrir solo.
    let canal = null, reintento = null;
    const conectar = () => supa().then(sb => {
      const viejo = canal; canal = null;
      if (viejo) sb.removeChannel(viejo);
      const ch = canal = sb.channel('sala-' + room)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: 'id=eq.' + room }, p => {
          if (p.new?.design) applyDesign(p.new.design);
          if (!local) apply(p.new?.state);
        })
        .subscribe(status => {
          if (ch !== canal) return; // un canal viejo que se cerró a propósito
          if (status === 'SUBSCRIBED') refresh();
          else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) { clearTimeout(reintento); reintento = setTimeout(conectar, 5000); }
        });
    });
    conectar();
    addEventListener('online', () => { refresh(); conectar(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
    // Red de seguridad por si se cae el realtime un rato.
    setInterval(refresh, 15000);
  }
}

// Ajusta la letra al tamaño más grande que quepa en su caja.
export function fitText(el, { min = 18, max = 160 } = {}) {
  const box = el.parentElement;
  const fits = () => el.scrollHeight <= box.clientHeight && el.scrollWidth <= box.clientWidth;
  let lo = min, hi = max;
  el.style.fontSize = hi + 'px';
  if (fits()) return;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    el.style.fontSize = mid + 'px';
    if (fits()) lo = mid; else hi = mid;
  }
  el.style.fontSize = lo + 'px';
}
