// Inicio: entrar y elegir sala, con pasos guiados.
import { PIEZAS_OBS } from './render.js';
import { demo, supa, qs, acceptInvites, myTeams, pickTeam, rememberTeam } from './db.js';
import { $, el, toast, mountNav, themeButton, withDemo, absolute, modal } from './ui.js';
import { textoRegistro, descargarTexto } from './registro.js';

function copyBox(url) {
  const copy = el('button', { class: 'btn btn-sec', type: 'button', text: 'Copiar' });
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(url); toast('Enlace copiado. Pégalo en OBS.', 'ok'); }
    catch { toast('No se pudo copiar. Selecciona el enlace y cópialo a mano.'); }
  };
  return el('div', { class: 'enlace-obs' }, el('code', { text: url, title: url }), copy);
}

// Registros de culto guardados en la nube (los últimos de la sala), cada uno se descarga como .txt.
const fechaCorta = f => new Date(f + 'T12:00').toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
function bloqueRegistros(room, sb, lista) {
  if (demo || !lista?.length) return null;
  const items = lista.map(r => {
    const b = el('button', { class: 'btn btn-mini', type: 'button', 'data-icon': 'bajar', 'data-icon-size': 14, text: fechaCorta(r.fecha) });
    b.onclick = async () => {
      const { data, error } = await sb.from('registros').select('datos').eq('room_id', room.id).eq('fecha', r.fecha).maybeSingle();
      if (error || !data) return toast(error?.message || 'Ese registro ya no está.');
      descargarTexto(textoRegistro(data.datos, { sala: room.name }), `culto-${r.fecha}.txt`);
    };
    return b;
  });
  return el('details', { class: 'opcional registros' },
    el('summary', { text: `Registros del culto (${lista.length})` }),
    el('p', { class: 'ayuda', text: 'Lo que escuchó el micrófono y lo que se puso en pantalla, por día. Se guardan 120 días.' }),
    el('div', { class: 'fila envuelve' }, ...items));
}

// Eliminar una sala (solo administradores). Se confirma escribiendo su nombre.
function borrarSala(room, sb) {
  const b = el('button', { class: 'btn btn-mini btn-borrar', type: 'button', text: 'Eliminar', 'data-icon': 'basura', 'data-icon-size': 14 });
  b.onclick = async () => {
    const escrito = await modal({ title: 'Eliminar la sala “' + room.name + '”',
      text: 'Se borran su diseño, su estado y sus registros de culto. Los cantos no se tocan (son del equipo). Las fuentes de OBS con el enlace de esta sala dejarán de funcionar. No se puede deshacer: para confirmar, escribe el nombre de la sala.',
      input: { label: 'Nombre de la sala', placeholder: room.name, maxLength: 80 }, ok: 'Eliminar para siempre', danger: true });
    if (escrito == null) return;
    if (escrito.trim().toLowerCase() !== room.name.trim().toLowerCase()) return toast('El nombre no coincide; no se borró nada.', 'info');
    const { error } = await sb.from('rooms').delete().eq('id', room.id);
    if (error) return toast('No se pudo eliminar: ' + error.message);
    toast('Sala eliminada.', 'ok');
    showHome(sb);
  };
  return b;
}

function roomCard(room, sb, registros) {
  const rename = el('button', { class: 'btn btn-mini', type: 'button', text: 'Cambiar nombre', 'data-icon': 'editar', 'data-icon-size': 14 });
  rename.onclick = async () => {
    const name = await modal({ title: 'Cambiar nombre', input: { label: 'Nombre de la sala', value: room.name, maxLength: 80 }, ok: 'Guardar' });
    if (!name || name === room.name || demo) return;
    const { error } = await sb.from('rooms').update({ name: name.slice(0, 80) }).eq('id', room.id);
    if (error) return toast(error.message);
    showHome(sb);
  };
  const fila = (label, url, hint) => el('div', { class: 'enlace-fila' },
    el('div', { class: 'enlace-tit' }, el('b', { text: label }), hint ? el('span', { class: 'chico', text: hint }) : null), copyBox(url));
  return el('section', { class: 'tarjeta sala' },
    el('header', { class: 'sala-cab' },
      el('div', {}, el('h3', { text: 'Sala' }), el('h2', { text: room.name })),
      demo ? null : el('div', { class: 'sala-menu' }, team?.role === 'admin' ? rename : null, team?.role === 'admin' ? borrarSala(room, sb) : null)),
    // Lo que se usa cada culto
    el('div', { class: 'sala-acciones' },
      el('a', { class: 'btn btn-primario btn-grande', href: withDemo('/control', { sala: room.id }), 'data-icon': 'mic' , text: 'Abrir la cabina' }),
      el('a', { class: 'btn btn-sec btn-grande', href: withDemo('/diseno', { sala: room.id }), 'data-icon': 'paleta', text: 'Diseño' })),
    el('a', { class: 'btn btn-mini', href: withDemo('/control', { sala: room.id, practica: '1' }), 'data-icon': 'ojo', 'data-icon-size': 14, text: 'Practicar sin salir al aire', style: 'align-self:flex-start' }),
    el('p', { class: 'ayuda', text: 'Abre la cabina en Chrome o Edge para que funcione el micrófono.' }),
    // Configuración de OBS (una sola vez)
    el('div', { class: 'sala-bloque' },
      el('h3', { text: 'Enlaces para OBS · se configuran una sola vez' }),
      el('p', { class: 'ayuda', text: 'En OBS: Fuentes → + → Navegador → pega el enlace, 1920 × 1080, arriba de las cámaras. Como las TVs muestran lo de OBS, también salen ahí.' }),
      fila('Gráficos (todo junto)', absolute('/overlay', { sala: room.id }), 'logos, letreros y nombre'),
      el('details', { class: 'opcional piezas' },
        el('summary', { text: 'O cada letrero por separado' }),
        el('p', { class: 'ayuda', text: 'Una fuente de Navegador por cada uno, para ordenarlos u ocultarlos por separado. Usa estos o el de arriba, no los dos, o se verán doble.' }),
        ...PIEZAS_OBS.map(p => fila(p.name, absolute('/overlay', { sala: room.id, solo: p.id })))),
      el('details', { class: 'opcional' },
        el('summary', { text: 'Más: letra completa y micrófono en otra laptop' }),
        fila('Letra completa (opcional)', absolute('/pantalla', { sala: room.id }), 'otra fuente de Navegador, por ejemplo en una escena “Letra”'),
        fila('Oído', absolute('/oido', { sala: room.id }), 'ábrelo en la laptop que tiene el micrófono'))),
    bloqueRegistros(room, sb, registros));
}

let team = null;

async function showHome(sb) {
  $('login').hidden = true; $('home').hidden = false;
  if (!document.querySelector('.nav')) mountNav('salas');
  const list = $('rooms'); list.replaceChildren();
  if (demo) {
    list.append(roomCard({ id: 'demo', name: 'Sala de prueba' }, sb));
    $('newRoomBox').hidden = true;
    return;
  }
  // Entrar acepta las invitaciones pendientes a tu correo.
  const joined = await acceptInvites().catch(() => 0);
  if (joined) toast(joined === 1 ? 'Ya eres parte del equipo. ¡Bienvenido!' : `Te uniste a ${joined} equipos.`, 'ok');
  let teams = [];
  try { teams = await myTeams(); } catch (err) { return toast(err.message); }
  team = pickTeam(teams);
  if (!team) return showNoTeam(sb);
  rememberTeam(team.id);
  $('noTeam').hidden = true; $('rooms').hidden = false;

  const bar = $('teamBar'); bar.replaceChildren();
  if (teams.length > 1) {
    const sel = el('select', { class: 'campo', title: 'Equipo' }, teams.map(t => el('option', { value: t.id, text: t.name, selected: t.id === team.id })));
    sel.onchange = () => { rememberTeam(sel.value); showHome(sb); };
    bar.append(sel);
  } else bar.append(el('span', { class: 'chico', text: 'Equipo: ' + team.name }));
  bar.append(el('a', { class: 'btn btn-sec', href: '/equipo', text: 'Personas del equipo', 'data-icon': 'personas' }));

  $('newRoomBox').hidden = team.role !== 'admin';
  const { count } = await sb.from('songs').select('id', { count: 'exact', head: true }).eq('team_id', team.id);
  $('sinCantos').hidden = count !== 0;
  const { data, error } = await sb.from('rooms').select('id, name').eq('team_id', team.id).order('created_at');
  if (error) return toast(error.message);
  if (!data.length) list.append(el('div', { class: 'vacio', text: team.role === 'admin' ? 'Todavía no hay salas. Crea la primera aquí abajo.' : 'Todavía no hay salas en este equipo. Pídele a un administrador que cree una.' }));
  const { data: regs } = await sb.from('registros').select('room_id, fecha').eq('team_id', team.id).order('fecha', { ascending: false }).limit(200);
  const porSala = Map.groupBy ? Map.groupBy(regs || [], r => r.room_id) : (regs || []).reduce((m, r) => m.set(r.room_id, [...(m.get(r.room_id) || []), r]), new Map());
  data.forEach(r => list.append(roomCard(r, sb, (porSala.get(r.id) || []).slice(0, 12))));
}

// Cuenta nueva, todavía sin equipo: esperar invitación o crear el suyo.
async function showNoTeam(sb) {
  const { data: { user } } = await sb.auth.getUser();
  $('rooms').hidden = true; $('newRoomBox').hidden = true; $('teamBar').replaceChildren();
  $('homeAyuda').textContent = 'Para ver las salas y los cantos necesitas estar en un equipo (tu congregación).';
  const box = $('noTeam'); box.hidden = false; box.replaceChildren();
  const check = el('button', { class: 'btn btn-primario', type: 'button', text: 'Ya me invitaron, revisar' });
  check.onclick = () => showHome(sb);
  const form = el('form', { class: 'fila' },
    el('input', { class: 'campo crece', name: 'name', maxlength: 80, required: true, placeholder: 'Nombre del equipo, ej. Templo Central' }),
    el('button', { class: 'btn btn-sec', text: 'Crear equipo' }));
  form.onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.from('teams').insert({ name: form.name.value.trim() });
    if (error) return toast(error.message);
    toast('Equipo creado. Ya puedes crear salas e invitar personas.', 'ok');
    showHome(sb);
  };
  box.append(
    el('h2', { class: 'titulo', style: 'font-size:22px', text: 'Todavía no estás en un equipo' }),
    el('p', { class: 'ayuda' }, 'Pídele a quien administra la cabina que te invite con este correo: ', el('b', { text: user.email }),
      '. Cuando lo haga, presiona el botón y listo.'),
    el('div', {}, check),
    el('details', {}, el('summary', { class: 'chico', style: 'cursor:pointer', text: '¿Eres el encargado y quieres empezar un equipo nuevo?' }),
      el('div', { style: 'margin-top:10px' }, form)));
}

(async () => {
  const sb = await supa();
  if (demo) return showHome(null);
  $('temaLogin').replaceWith(themeButton('auth-tema'));
  const { data } = await sb.auth.getSession();
  const after = () => {
    const back = qs.get('volver');
    if (back && back.startsWith('/') && !back.startsWith('//')) location.href = back; else showHome(sb);
  };
  if (qs.has('nueva-contrasena')) { /* se muestra el formulario de contraseña nueva más abajo */ }
  else if (data.session) after(); else $('login').hidden = false;

  const SUB = { register: 'Crea tu cuenta para unirte al equipo', forgot: 'Recuperar tu contraseña', newpass: 'Contraseña nueva' };
  const show = which => {
    $('loginForm').hidden = which !== 'login';
    $('registerForm').hidden = which !== 'register';
    $('registerDone').hidden = which !== 'done';
    $('forgotForm').hidden = which !== 'forgot';
    $('newPassForm').hidden = which !== 'newpass';
    document.querySelector('.auth-caja .sub').textContent = SUB[which] || 'Proyección y transmisión del templo';
  };
  $('toForgot').onclick = () => { show('forgot'); $('forgotForm').email.value = $('loginForm').email.value; $('forgotForm').email.focus(); };
  for (const b of document.querySelectorAll('[data-volver]')) b.onclick = () => show('login');

  // Olvidé mi contraseña: se manda un enlace; al volver con él, se pide la nueva.
  $('forgotForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, btn = $('forgotBtn'), msg = $('forgotMsg');
    btn.disabled = true; btn.textContent = 'Mandando…'; msg.hidden = true;
    const email = f.email.value.trim().toLowerCase();
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/?nueva-contrasena' });
    btn.disabled = false; btn.textContent = 'Mandar enlace';
    if (error) { msg.textContent = /rate|seconds/i.test(error.message) ? 'Espera un momento antes de pedir otro enlace.' : 'No se pudo mandar: ' + error.message; msg.hidden = false; return; }
    const done = $('registerDone');
    done.replaceChildren('Si hay una cuenta con ', el('b', { text: email }), ', te llegará un correo con el enlace. Ábrelo desde este mismo dispositivo.');
    const back = el('button', { type: 'button', class: 'btn btn-sec', style: 'margin-top:12px', text: 'Volver a entrar' });
    back.onclick = () => show('login');
    done.append(el('br'), back);
    show('done');
  });
  let recovering = qs.has('nueva-contrasena');
  sb.auth.onAuthStateChange(event => { if (event === 'PASSWORD_RECOVERY') { recovering = true; $('home').hidden = true; $('login').hidden = false; show('newpass'); } });
  if (recovering) { $('home').hidden = true; $('login').hidden = false; show('newpass'); }
  $('newPassForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, btn = $('newPassBtn'), msg = $('newPassMsg');
    msg.hidden = true;
    if (f.password.value !== f.password2.value) { msg.textContent = 'Las contraseñas no son iguales.'; msg.hidden = false; return; }
    btn.disabled = true; btn.textContent = 'Guardando…';
    const { error } = await sb.auth.updateUser({ password: f.password.value });
    btn.disabled = false; btn.textContent = 'Guardar contraseña';
    if (error) {
      msg.textContent = /session|expired|missing/i.test(error.message) ? 'El enlace ya venció. Pide otro con “¿Olvidaste tu contraseña?”.' : 'No se pudo guardar: ' + error.message;
      msg.hidden = false; return;
    }
    recovering = false;
    history.replaceState(null, '', '/');
    toast('Contraseña nueva guardada.', 'ok');
    showHome(sb);
  });
  $('toRegister').onclick = () => { show('register'); $('registerForm').name.focus(); };
  $('toLogin').onclick = () => show('login');

  $('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, msg = $('loginMsg'), btn = $('loginBtn');
    btn.disabled = true; btn.textContent = 'Entrando…'; msg.hidden = true;
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
    btn.disabled = false; btn.textContent = 'Entrar';
    if (error) {
      msg.textContent = /confirm/i.test(error.message) ? 'Primero confirma tu correo: abre el mensaje que te enviamos al registrarte.'
        : /invalid/i.test(error.message) ? 'Correo o contraseña incorrectos.' : 'No se pudo entrar: ' + error.message;
      msg.hidden = false; return;
    }
    after();
  });

  $('registerForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, msg = $('registerMsg'), btn = $('registerBtn');
    btn.disabled = true; btn.textContent = 'Creando…'; msg.hidden = true;
    const email = f.email.value.trim().toLowerCase();
    const { data: res, error } = await sb.auth.signUp({ email, password: f.password.value,
      options: { data: { name: f.name.value.trim() }, emailRedirectTo: location.origin + '/' } });
    btn.disabled = false; btn.textContent = 'Crear mi cuenta';
    if (error) {
      msg.textContent = /registered|already/i.test(error.message) ? 'Ese correo ya tiene cuenta. Entra con tu contraseña.'
        : /password/i.test(error.message) ? 'La contraseña debe tener al menos 8 caracteres.' : 'No se pudo crear la cuenta: ' + error.message;
      msg.hidden = false; return;
    }
    if (res.session) return after(); // si Supabase no pide confirmar el correo
    const done = $('registerDone');
    done.replaceChildren('Te enviamos un correo a ', el('b', { text: email }), '. Ábrelo para confirmar tu cuenta y luego entra aquí.');
    const back = el('button', { type: 'button', class: 'btn btn-sec', style: 'margin-top:12px', text: 'Ir a entrar' });
    back.onclick = () => show('login');
    done.append(el('br'), back);
    show('done');
  });

  $('newRoom').addEventListener('submit', async e => {
    e.preventDefault();
    const name = e.target.name.value.trim() || 'Templo';
    const { error } = await sb.from('rooms').insert({ name, team_id: team.id });
    if (error) return toast(error.message);
    e.target.reset(); toast('Sala creada', 'ok'); showHome(sb);
  });
})();
