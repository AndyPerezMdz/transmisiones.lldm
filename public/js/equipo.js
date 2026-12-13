// Personas del equipo: invitar, cambiar permisos, quitar o salirse.
import { demo, supa, requireSession, currentTeam, loadSongs } from './db.js';
import { loadRoom, saveDesign } from './live.js';
import { normalizeSong } from './song-text.js';
import { $, el, toast, mountNav, modal, PALETTES, applyTheme, themeColors } from './ui.js';
import { urlFoto } from './perfil-datos.js';

let sb = null, team = null, me = null;
const isAdmin = () => team?.role === 'admin';
const ROLE = { admin: 'Administrador', miembro: 'Miembro' };

function person({ name, email, role, you, actions, user_id }) {
  const label = name || email || 'Sin nombre';
  return el('li', { class: 'persona', 'data-uid': user_id },
    el('span', { class: 'inicial', text: label.trim().charAt(0).toUpperCase() || '?' }),
    el('div', {}, el('b', { text: label + (you ? ' (tú)' : '') }), el('span', { class: 'chico', text: name ? email || '' : '' })),
    el('div', { class: 'acc' }, actions || el('span', { class: 'rol ' + role, text: ROLE[role] || role })));
}

// Fotos de perfil (si ya se corrió el SQL de perfiles): reemplazan la inicial.
async function fotosDelEquipo(ids) {
  const { data, error } = await sb.from('perfiles').select('id, foto').in('id', ids).not('foto', 'is', null);
  if (error || !data) return;
  for (const p of data) {
    const url = await urlFoto(p.foto); if (!url) continue;
    const ini = document.querySelector(`.persona[data-uid="${p.id}"] .inicial`);
    if (ini) { ini.textContent = ''; ini.style.background = `center / cover no-repeat url("${url}")`; }
  }
}

async function load() {
  if (demo) {
    $('teamName').textContent = 'Equipo de prueba';
    $('members').replaceChildren(person({ name: 'Tú', email: 'demo', role: 'admin', you: true }), person({ name: 'Hno. de ejemplo', email: 'ejemplo@correo.com', role: 'miembro' }));
    $('count').textContent = '2 personas';
    $('inviteBox').hidden = false;
    setupTheme(await currentTeam());
    return;
  }
  team = await currentTeam();
  if (!team) { $('teamName').textContent = 'Sin equipo'; return toast('Todavía no estás en un equipo. Ve a Salas.'); }
  setupTheme(team);
  $('teamName').textContent = team.name;
  $('inviteBox').hidden = !isAdmin();
  renderActions();
  const { data: members, error } = await sb.from('team_members').select('user_id, role, email, name').eq('team_id', team.id).order('added_at');
  if (error) return toast(error.message);
  const admins = members.filter(m => m.role === 'admin').length;
  $('count').textContent = members.length === 1 ? '1 persona' : members.length + ' personas';
  $('members').replaceChildren(...members.map(m => {
    const you = m.user_id === me.id;
    let actions = null;
    if (isAdmin() && !you) {
      const sel = el('select', { class: 'campo', title: 'Permisos' }, Object.entries(ROLE).map(([v, n]) => el('option', { value: v, text: n, selected: v === m.role })));
      sel.onchange = async () => {
        const { error } = await sb.from('team_members').update({ role: sel.value }).eq('team_id', team.id).eq('user_id', m.user_id);
        if (error) { toast(error.message); sel.value = m.role; } else toast('Permisos actualizados', 'ok');
      };
      const del = el('button', { type: 'button', class: 'btn btn-mini', text: 'Quitar' });
      del.onclick = async () => {
        if (!(await modal({ title: 'Quitar del equipo', text: `${m.name || m.email} ya no podrá ver las salas ni los cantos.`, ok: 'Sí, quitar', danger: true }))) return;
        const { error } = await sb.from('team_members').delete().eq('team_id', team.id).eq('user_id', m.user_id);
        if (error) return toast(error.message);
        load();
      };
      actions = el('span', { class: 'acc' }, sel, del);
    } else if (you && !(isAdmin() && admins === 1)) {
      const leave = el('button', { type: 'button', class: 'btn btn-mini', text: 'Salir del equipo' });
      leave.onclick = async () => {
        if (!(await modal({ title: 'Salir del equipo', text: 'Ya no verás las salas ni los cantos de este equipo, hasta que te vuelvan a invitar.', ok: 'Salir', danger: true }))) return;
        const { error } = await sb.from('team_members').delete().eq('team_id', team.id).eq('user_id', me.id);
        if (error) return toast(error.message);
        location.href = '/';
      };
      actions = el('span', { class: 'acc' }, el('span', { class: 'rol ' + m.role, text: ROLE[m.role] }), leave);
    }
    return person({ ...m, you, actions });
  }));
  fotosDelEquipo(members.map(m => m.user_id)).catch(() => {});
  if (isAdmin()) {
    const { data: invites } = await sb.from('team_invites').select('email, role, created_at').eq('team_id', team.id).order('created_at');
    $('pendingBox').hidden = !invites?.length;
    $('invites').replaceChildren(...(invites || []).map(i => {
      const cancel = el('button', { type: 'button', class: 'btn btn-mini', text: 'Cancelar' });
      cancel.onclick = async () => {
        const { error } = await sb.from('team_invites').delete().eq('team_id', team.id).eq('email', i.email);
        if (error) return toast(error.message);
        load();
      };
      return person({ name: i.email, email: 'Esperando a que se registre · ' + ROLE[i.role], role: i.role, actions: cancel });
    }));
  }
}

function renderActions() {
  const box = $('teamActions'); box.replaceChildren();
  if (!isAdmin()) return;
  const rename = el('button', { type: 'button', class: 'btn btn-sec', text: 'Cambiar nombre del equipo' });
  rename.onclick = async () => {
    const name = await modal({ title: 'Nombre del equipo', input: { label: 'Nombre', value: team.name, maxLength: 80 }, ok: 'Guardar' });
    if (!name || name === team.name) return;
    const { error } = await sb.from('teams').update({ name }).eq('id', team.id);
    if (error) return toast(error.message);
    load();
  };
  box.append(rename);
}

// ---------- Apariencia (paleta del equipo) ----------
let savedTheme = {}, theme = {};
function renderPalettes() {
  const box = $('palettes'); box.replaceChildren();
  const opts = { ...PALETTES, propia: { name: 'Propia', hint: 'tú eliges los dos colores', ...themeColors(theme.preset === 'propia' ? theme : { preset: 'bosque' }) } };
  for (const [id, pal] of Object.entries(opts)) {
    const active = (theme.preset || 'bosque') === id;
    const b = el('button', { type: 'button', class: 'paleta' + (active ? ' activo' : '') },
      el('span', { class: 'muestra', style: `background: linear-gradient(135deg, ${pal.p} 0 55%, ${pal.a} 55% 100%)` }),
      el('span', {}, el('b', { text: pal.name }), el('small', { text: pal.hint })));
    b.onclick = () => {
      theme = id === 'propia' ? { preset: 'propia', ...themeColors(theme) } : { preset: id };
      if (id === 'propia') { $('customP').value = theme.p; $('customA').value = theme.a; }
      previewTheme();
    };
    box.append(b);
  }
  $('customBox').hidden = theme.preset !== 'propia';
  const dirty = JSON.stringify(theme) !== JSON.stringify(savedTheme);
  $('themeSave').disabled = !dirty || (!demo && !isAdmin());
  $('themeMsg').textContent = dirty ? 'Vista previa (sin guardar)' : '';
}
function previewTheme() { applyTheme(theme); renderPalettes(); }
for (const id of ['customP', 'customA']) $(id).addEventListener('input', () => {
  theme = { preset: 'propia', p: $('customP').value, a: $('customA').value }; previewTheme();
});
$('themeSave').onclick = async () => {
  if (demo) { try { localStorage.setItem('cabina-demo-paleta', JSON.stringify(theme)); } catch {} }
  else {
    const { error } = await sb.from('teams').update({ theme }).eq('id', team.id);
    if (error) return toast('No se guardó: ' + error.message);
  }
  savedTheme = { ...theme }; renderPalettes(); toast('Paleta guardada para todo el equipo.', 'ok');
};
// Si sales sin guardar, se regresa a la paleta guardada.
addEventListener('pagehide', () => applyTheme(savedTheme));
function setupTheme(t) {
  savedTheme = { ...(t?.theme || {}) }; theme = { ...savedTheme };
  const c = themeColors(theme); $('customP').value = c.p; $('customA').value = c.a;
  if (!demo && !isAdmin()) { $('themeBox').classList.add('solo-ver'); $('themeAyuda').textContent = 'Colores de la app para todo el equipo. Solo un administrador los puede cambiar.'; }
  renderPalettes();
}

// ---------- Respaldo ----------
const today = () => new Date().toISOString().slice(0, 10);
$('backupDownload').onclick = async () => {
  const btn = $('backupDownload'), html = btn.innerHTML; btn.disabled = true; btn.textContent = 'Preparando…';
  try {
    const songs = await loadSongs(team?.id);
    let rooms;
    if (demo) rooms = [await loadRoom('demo')].map(r => ({ name: r.name, design: r.design }));
    else {
      const { data, error } = await sb.from('rooms').select('name, design').eq('team_id', team.id).order('created_at');
      if (error) throw error;
      rooms = data;
    }
    const backup = { app: 'Cabina en Vivo', version: 1, fecha: new Date().toISOString(), equipo: team?.name || 'Equipo de prueba',
      cantos: songs.map(({ kind, number, title, sections }) => ({ kind, number, title, sections })), salas: rooms };
    const blob = new Blob([JSON.stringify(backup, null, 1)], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: `respaldo-cabina-${today()}.json` });
    document.body.append(a); a.click(); a.remove();
    toast(`Respaldo listo: ${backup.cantos.length} cantos y ${rooms.length} sala(s).`, 'ok');
  } catch (err) { toast('No se pudo hacer el respaldo: ' + err.message); }
  btn.disabled = false; btn.innerHTML = html;
};

// Copias automáticas que hace Supabase cada domingo (se guardan las últimas 8).
async function cargarAutoRespaldos() {
  const ol = $('autoRespaldos'); ol.replaceChildren();
  if (demo || !team?.id) { $('autoVacio').textContent = 'En modo de prueba no hay copias automáticas.'; return; }
  const { data, error } = await sb.from('respaldos').select('id, creado, cantos').eq('team_id', team.id).order('creado', { ascending: false });
  if (error) { $('autoVacio').textContent = 'No se pudieron leer las copias automáticas (¿falta correr el SQL nuevo?).'; return; }
  $('autoVacio').hidden = data.length > 0;
  for (const r of data) {
    const fecha = new Date(r.creado).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const b = el('button', { class: 'btn btn-sec', type: 'button', text: 'Descargar', 'data-icon': 'bajar', 'data-icon-size': 14 });
    b.onclick = async () => {
      const { data: d, error: e } = await sb.from('respaldos').select('datos').eq('id', r.id).single();
      if (e) return toast(e.message);
      const blob = new Blob([JSON.stringify(d.datos, null, 1)], { type: 'application/json' });
      const a = el('a', { href: URL.createObjectURL(blob), download: `respaldo-automatico-${String(r.creado).slice(0, 10)}.json` });
      document.body.append(a); a.click(); a.remove();
    };
    ol.append(el('li', {}, el('span', { text: fecha.charAt(0).toUpperCase() + fecha.slice(1) + ' · ' + r.cantos + ' cantos' }), b));
  }
}

$('backupFile').addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { return toast('Ese archivo no es un respaldo válido.'); }
  if (data?.app !== 'Cabina en Vivo' || !Array.isArray(data.cantos)) return toast('Ese archivo no es un respaldo de Cabina en Vivo.');
  const songs = data.cantos.map(s => ({ ...normalizeSong(s), kind: s.kind === 'coro' ? 'coro' : 'hymn' })).filter(s => s.title);
  const rooms = Array.isArray(data.salas) ? data.salas.filter(r => r?.name) : [];
  const ok = await modal({ title: 'Restaurar respaldo', ok: 'Restaurar',
    text: `Respaldo del ${String(data.fecha || '').slice(0, 10)} (${data.equipo || 'sin nombre'}): ${songs.length} cantos y ${rooms.length} sala(s). Se agregan a “${team?.name || 'este equipo'}”; los cantos con el mismo número y las salas con el mismo nombre se reemplazan.` });
  if (!ok) return;
  if (demo) {
    if (rooms[0]?.design) await saveDesign('demo', rooms[0].design);
    return toast('Modo de prueba: se restauró el diseño; los cantos no se guardan.', 'info');
  }
  let done = 0;
  try {
    const numbered = songs.filter(s => s.number).map(s => ({ ...s, team_id: team.id }));
    const loose = songs.filter(s => !s.number).map(s => ({ ...s, team_id: team.id }));
    for (let i = 0; i < numbered.length; i += 200) {
      const { error } = await sb.from('songs').upsert(numbered.slice(i, i + 200), { onConflict: 'team_id,kind,number' });
      if (error) throw error;
      done += Math.min(200, numbered.length - i);
    }
    // Los que no tienen número solo se agregan si no existe uno con el mismo título.
    const { data: existing } = await sb.from('songs').select('kind, title').eq('team_id', team.id).is('number', null);
    const have = new Set((existing || []).map(s => s.kind + '|' + s.title.toLowerCase()));
    const missing = loose.filter(s => !have.has(s.kind + '|' + s.title.toLowerCase()));
    for (let i = 0; i < missing.length; i += 200) {
      const { error } = await sb.from('songs').insert(missing.slice(i, i + 200));
      if (error) throw error;
      done += Math.min(200, missing.length - i);
    }
    const { data: mine } = await sb.from('rooms').select('id, name').eq('team_id', team.id);
    let roomsDone = 0;
    for (const r of rooms) {
      const match = (mine || []).find(m => m.name.trim().toLowerCase() === r.name.trim().toLowerCase());
      if (match) { await saveDesign(match.id, r.design || {}); roomsDone++; }
      else if (isAdmin()) {
        const { error } = await sb.from('rooms').insert({ name: r.name, team_id: team.id, design: r.design || {} });
        if (!error) roomsDone++;
      }
    }
    toast(`Listo: ${done} cantos y ${roomsDone} sala(s) restaurados.`, 'ok');
  } catch (err) { toast(`Se restauraron ${done} cantos; falló el resto: ${err.message}`); }
});

$('inviteForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, email = f.email.value.trim().toLowerCase();
  if (demo) { f.reset(); return toast('Modo de prueba: no se envía ninguna invitación.', 'info'); }
  const { data: exists } = await sb.from('team_members').select('user_id').eq('team_id', team.id).eq('email', email);
  if (exists?.length) return toast('Esa persona ya está en el equipo.', 'info');
  const { error } = await sb.from('team_invites').insert({ team_id: team.id, email, role: f.role.value });
  if (error) return toast(error.code === '23505' ? 'Ya habías invitado a ese correo; sigue pendiente.' : error.message, error.code === '23505' ? 'info' : 'error');
  f.reset();
  toast(`Listo. Dile a ${email} que se registre con ese correo.`, 'ok');
  load();
});

(async () => {
  const session = await requireSession();
  me = session.user;
  mountNav('equipo');
  sb = await supa();
  $('siteUrl').textContent = location.host;
  try { await load(); } catch (err) { toast(err.message); }
  cargarAutoRespaldos().catch(() => {});
})();
