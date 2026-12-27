// Editor e importador de cantos.
import { demo, supa, requireSession, loadSongs, currentTeam, puede } from './db.js';
import { norm } from './detector.js';
import { parseSongText, songToText, parseSongBook, normalizeSong } from './song-text.js';
import { diapositivasDeCanto } from './catalog.js';
import { createScreen, fitStage, applyScreenDesign, mergeDesign } from './render.js';

import { $, toast, mountNav, modal } from './ui.js';
import { leerFotos, MAX_HOJAS } from './foto-canto.js';
import { aTextoEditor } from './foto-texto.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

let songs = [], kind = 'hymn', current = null, sb = null, team = null;
const form = $('editor');

function renderList() {
  const q = norm($('filter').value.trim());
  const list = $('list'); list.replaceChildren();
  const mine = songs.filter(s => s.kind === kind);
  const shown = mine.filter(s => !q || String(s.number) === q || norm(s.title).includes(q)
    || (q.length > 3 && norm(s.sections.map(x => x.lines.join(' ')).join(' ')).includes(q)));
  $('count').textContent = `${shown.length} de ${mine.length}`;
  for (const s of shown.slice(0, 300)) {
    const li = el('li', current?.id === s.id ? 'sel' : '');
    li.append(el('span', 'n', s.number ?? '–'), el('span', 't', s.title));
    li.onclick = () => edit(s);
    list.append(li);
  }
}

// ---------- Así se ve en las TVs: la misma diapositiva que sale en Letra completa ----------
const tvStage = $('tvStage');
const pantalla = createScreen(tvStage);
fitStage(tvStage, $('tvCaja'), { center: false });
let tvParte = 1, tvSlides = [], tvTimer;
function pintarTv() {
  const s = { kind: form.kind.value, number: Number(form.number.value) || null, title: form.title.value.trim() || 'Sin título', sections: parseSongText(form.lyrics.value) };
  tvSlides = diapositivasDeCanto(s);
  tvParte = Math.min(tvParte, tvSlides.length - 1);
  const item = { kind: s.kind, key: 'vista|' + s.title + '|' + form.lyrics.value.length, slides: tvSlides };
  pantalla.render({ item, index: tvParte, blank: false }, true);
  $('tvParte').textContent = `Parte ${tvParte + 1} de ${tvSlides.length}`;
  $('tvPartes').replaceChildren(...tvSlides.map((sl, i) => {
    const li = el('li', i === tvParte ? 'cur' : '', i === 0 ? 'Portada' : sl.label || 'Parte ' + (i + 1));
    li.onclick = () => { tvParte = i; pintarTv(); };
    return li;
  }));
}
const tvLuego = () => { clearTimeout(tvTimer); tvTimer = setTimeout(pintarTv, 250); };
for (const n of ['lyrics', 'title', 'number', 'kind']) form[n].addEventListener('input', tvLuego);
// Mismo fondo y letra que las TVs de la primera sala del equipo (si hay).
async function disenoTv() {
  if (demo || !sb || !team) return;
  const { data } = await sb.from('rooms').select('design').eq('team_id', team.id).order('created_at').limit(1).maybeSingle();
  if (data?.design) { applyScreenDesign(tvStage, mergeDesign(data.design).screen); pintarTv(); }
}

function edit(s, { conservarFoto = false } = {}) {
  if (!conservarFoto) terminarFoto();
  current = s;
  form.kind.value = s?.kind || kind;
  form.number.value = s?.number ?? '';
  form.title.value = s?.title || '';
  form.lyrics.value = s ? songToText(s.sections) : '';
  $('editTitle').textContent = s ? 'Editando: ' + s.title : 'Canto nuevo';
  $('btnDelete').hidden = !s;
  tvParte = 1; pintarTv();
  renderList();
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const row = { kind: form.kind.value, number: Number(form.number.value) || null, title: form.title.value.trim(), sections: parseSongText(form.lyrics.value) };
  if (!row.title || !row.sections.length) return toast('Falta el título o la letra.');
  const dup = songs.find(s => s.kind === row.kind && row.number && s.number === row.number && s.id !== current?.id);
  if (dup) return toast(`Ya existe el ${row.kind === 'hymn' ? 'himno' : 'coro'} ${row.number}: ${dup.title}`);
  if (demo) {
    const saved = { ...row, id: current?.id || 'demo-' + Date.now() };
    songs = current ? songs.map(s => s.id === current.id ? saved : s) : [...songs, saved];
    toast('Modo demo: el cambio no se guarda en ningún lado.', 'info');
    kind = row.kind; terminarFoto(); return edit(saved);
  }
  const query = current ? sb.from('songs').update(row).eq('id', current.id) : sb.from('songs').insert({ ...row, team_id: team.id });
  const { data, error } = await query.select('id, kind, number, title, sections').single();
  if (error) return toast('No se guardó: ' + error.message);
  songs = current ? songs.map(s => s.id === data.id ? data : s) : [...songs, data];
  terminarFoto();
  sortSongs(); kind = data.kind; setTab(); edit(data);
  toast('Canto guardado', 'ok');
});

$('btnDelete').onclick = async () => {
  if (!current || !(await modal({ title: 'Borrar canto', text: `¿Seguro que quieres borrar "${current.title}"? No se puede deshacer.`, ok: 'Sí, borrar', danger: true }))) return;
  if (!demo) {
    const { error } = await sb.from('songs').delete().eq('id', current.id);
    if (error) return toast('No se borró: ' + error.message);
  }
  songs = songs.filter(s => s.id !== current.id);
  edit(null);
};
$('btnNew').onclick = () => { edit(null); form.title.focus(); };
$('filter').addEventListener('input', renderList);

function setTab() { for (const b of $('tabs').children) b.classList.toggle('activo', b.dataset.kind === kind); }
$('tabs').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  kind = b.dataset.kind; setTab(); edit(null);
});
const sortSongs = () => songs.sort((a, b) => a.kind.localeCompare(b.kind) || (a.number ?? 1e9) - (b.number ?? 1e9) || a.title.localeCompare(b.title));

// ---------- Leer de una foto (partitura o página del himnario) ----------
// Se lee en este navegador: la foto no se sube a ningún lado.
let foto = null; // { urls }
function terminarFoto() {
  if (!foto) return;
  foto.urls.forEach(u => URL.revokeObjectURL(u));
  foto = null; $('fotoPanel').hidden = true;
}
// Primero se elige qué es; luego se juntan las hojas (en tandas o de una en una con la cámara),
// se pueden reordenar o quitar, y al final se leen todas seguidas.
let tipoFoto = 'coro', hojas = [];
function pintarHojas() {
  for (const h of hojas) h.url ??= URL.createObjectURL(h.file);
  $('fotoHojas').replaceChildren(...hojas.map((h, i) => {
    const li = el('li'), img = el('img'); img.src = h.url; img.alt = 'Hoja ' + (i + 1);
    const boton = (txt, titulo, fn, off) => { const b = el('button', '', txt); b.type = 'button'; b.title = titulo; b.disabled = off; b.onclick = fn; return b; };
    const mover = d => () => { [hojas[i], hojas[i + d]] = [hojas[i + d], hojas[i]]; pintarHojas(); };
    const acc = el('div', 'acc');
    acc.append(boton('←', 'Mover antes', mover(-1), i === 0), boton('✕', 'Quitar esta hoja', () => { URL.revokeObjectURL(h.url); hojas.splice(i, 1); pintarHojas(); }, false),
      boton('→', 'Mover después', mover(1), i === hojas.length - 1));
    li.append(img, el('span', 'num', String(i + 1)), acc);
    return li;
  }));
  const max = MAX_HOJAS[tipoFoto], n = hojas.length;
  $('fotoLeer').disabled = !n;
  $('fotoLeer').textContent = n > 1 ? `Leer las ${n} hojas` : 'Leer';
  $('fotoAgregar').hidden = n >= max;
  $('fotoAgregarTxt').textContent = n ? 'Agregar más hojas' : (tipoFoto === 'coro' ? 'Agregar hojas' : 'Agregar la hoja');
}
function soltarHojas() { hojas.forEach(h => h.url && URL.revokeObjectURL(h.url)); hojas = []; }
$('btnFoto').onclick = () => {
  if (!demo && !team?.id) return toast('Esta cuenta todavía no está en ningún equipo.');
  soltarHojas();
  $('fotoHojas').replaceChildren();
  $('fotoDestino').textContent = current ? `“${current.title}”` : (kind === 'hymn' ? 'Himnario' : 'Coros');
  $('fotoPaso1').hidden = false; $('fotoPaso2').hidden = true; $('fotoLeer').hidden = true;
  $('fotoDlg').returnValue = '';
  $('fotoDlg').showModal();
};
$('fotoDlg').addEventListener('close', () => { if ($('fotoDlg').returnValue !== 'leer') soltarHojas(); });
for (const b of document.querySelectorAll('#fotoDlg .foto-opcion')) b.onclick = () => {
  tipoFoto = b.dataset.tipo;
  $('fotoAyuda2').textContent = tipoFoto === 'coro'
    ? 'Agrega todas las hojas de la partitura, en orden. Puedes elegir varias a la vez o tomarlas de una en una con la cámara; luego las acomodas con las flechas.'
    : 'Agrega la foto de la página del himnario (si el himno sigue en la otra página, agrega las dos).';
  $('fotoPaso1').hidden = true; $('fotoPaso2').hidden = false; $('fotoLeer').hidden = false;
  pintarHojas();
};
$('fotoInput').addEventListener('change', e => {
  const nuevas = [...e.target.files].sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name, 'es', { numeric: true }));
  e.target.value = '';
  const lugar = MAX_HOJAS[tipoFoto] - hojas.length;
  if (nuevas.length > lugar) toast(`Caben ${MAX_HOJAS[tipoFoto]} hojas; se tomaron las primeras ${Math.max(lugar, 0)}.`, 'info');
  hojas.push(...nuevas.slice(0, Math.max(lugar, 0)).map(file => ({ file })));
  pintarHojas();
});
$('fotoDescartar').onclick = () => terminarFoto();
$('fotoLeer').onclick = async () => {
  if (!hojas.length) return;
  $('fotoDlg').close('leer');
  terminarFoto();
  const files = hojas.map(h => h.file), urls = hojas.map(h => h.url), tipo = tipoFoto;
  hojas = [];
  foto = { urls };
  const mio = foto;
  $('fotoMinis').replaceChildren(...urls.map((u, i) => { const a = el('a'); a.href = u; a.target = '_blank'; a.title = 'Hoja ' + (i + 1); const img = el('img'); img.src = u; img.alt = 'Hoja ' + (i + 1); a.append(img); return a; }));
  $('fotoPanel').hidden = false; $('fotoAviso').hidden = true; $('fotoBase').hidden = true; $('fotoOtros').hidden = true;
  $('fotoTitulo').textContent = files.length > 1 ? `Leyendo ${files.length} hojas…` : 'Leyendo la foto…';
  const estado = t => { if (foto === mio) $('fotoEstado').textContent = t; };
  try {
    const res = await leerFotos({ files, tipo, onEstado: estado });
    if (foto !== mio) return; // ya la cerraron
    if (!current) form.kind.value = kind;
    ponerLeido(res, !current);
    // En una página del himnario suelen venir varios himnos: se puede escoger cuál pasar al editor.
    const todos = [res, ...(res.otros || [])].filter(c => c.secciones?.length);
    $('fotoOtros').hidden = todos.length < 2;
    $('fotoOtrosBtns').replaceChildren(...(todos.length < 2 ? [] : todos.map((c, i) => {
      const b = el('button'); b.type = 'button'; b.className = 'chip-btn' + (i ? '' : ' activo');
      b.textContent = (c.numero ? c.numero + ' · ' : '') + (c.titulo || 'Sin título');
      b.onclick = () => {
        $('fotoOtrosBtns').querySelectorAll('.chip-btn').forEach(x => x.classList.toggle('activo', x === b));
        ponerLeido(c, !current); form.lyrics.focus();
      };
      return b;
    })));
    $('fotoTitulo').textContent = 'Revisa la letra y corrige lo que haga falta';
    estado('Compárala con las fotos (tócalas para verlas grandes) y luego presiona Guardar canto.');
    if (tipo === 'coro') { $('fotoAviso').hidden = false; $('fotoAviso').textContent = 'En partituras el lector se equivoca más: revisa sobre todo que las estrofas no se hayan mezclado y los cambios de hoja.'; }
    if (!res.secciones?.length) toast('No se encontró letra. Prueba con fotos más derechas y con más luz.', 'info');
    form.lyrics.focus();
  } catch (err) {
    if (foto !== mio) return;
    $('fotoTitulo').textContent = 'No se pudo leer';
    estado(err.message);
  }
};

// Pasa al formulario lo leído. Al editar un canto que ya existe no se pisan número ni título que ya tenga.
// Si el canto ya viene en el himnario base, en himnos se pone esa letra (sin errores del lector) y se puede
// regresar a lo leído; en coros solo se ofrece (la libreta de coro puede traer otro arreglo).
function ponerLeido(c, pisar, { base = c.enBase?.kind === 'hymn' } = {}) {
  if (c.numero && (pisar || !form.number.value)) form.number.value = c.numero;
  if (c.titulo && (pisar || !form.title.value)) form.title.value = c.titulo;
  const usarBase = !!(base && c.enBase);
  form.lyrics.value = usarBase ? songToText(c.enBase.sections) : aTextoEditor(c.secciones);
  form.lyrics.dispatchEvent(new Event('input')); // que se actualice la vista de las TVs
  const caja = $('fotoBase');
  caja.hidden = !c.enBase;
  if (!c.enBase) return;
  const que = `${c.enBase.kind === 'hymn' ? 'Himno' : 'Coro'} ${c.enBase.number} · ${c.enBase.title}`;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn btn-mini';
  b.textContent = usarBase ? 'Usar lo que leyó la foto' : 'Usar la letra base';
  b.onclick = () => { ponerLeido(c, false, { base: !usarBase }); form.lyrics.focus(); };
  const t = document.createElement('span'); t.className = 'chico';
  t.textContent = usarBase
    ? `Este himno ya viene en el himnario base (${que}): se puso esa letra, sin los errores del lector.`
    : `Se parece a uno de los cantos base (${que}).`;
  caja.replaceChildren(t, b);
}

// ---------- Bienvenida: equipo sin cantos ----------
function showWelcome() { $('bienvenida').hidden = songs.length > 0; }
const PLANTILLA = `# 1 Título del primer canto
[Estrofa 1]
Primera línea de la estrofa
Segunda línea de la estrofa

[Coro]
Primera línea del coro
Segunda línea del coro

[Estrofa 2]
Primera línea
Segunda línea

# 2 Título del segundo canto
Si no le pones etiqueta, cada bloque se numera solo como estrofa.
Deja una línea en blanco entre estrofas.

[Coro]
Las partes que se llamen "Coro" se marcan como coro.
`;
$('plantilla').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([PLANTILLA], { type: 'text/plain;charset=utf-8' }));
  a.download = 'plantilla-cantos.txt';
  document.body.append(a); a.click(); a.remove();
};
$('empezarManual').onclick = () => { edit(null); form.title.focus(); form.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

// ---------- importar ----------
$('importFile').addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  let parsed = [];
  try {
    const text = await file.text();
    if (/\.json$/i.test(file.name) || /^\s*[[{]/.test(text)) {
      const data = JSON.parse(text);
      const arr = Array.isArray(data) ? data : data.songs ?? data.cantos ?? [];
      parsed = arr.map(normalizeSong).filter(Boolean);
    } else parsed = parseSongBook(text);
  } catch (err) { return toast('No se pudo leer el archivo: ' + err.message); }
  if (!parsed.length) return toast('No encontré cantos en ese archivo. Revisa el formato en el LEEME.');
  const target = kind === 'hymn' ? 'Himnario' : 'Coros';
  if (!(await modal({ title: 'Importar cantos', text: `Se encontraron ${parsed.length} cantos. ¿Agregarlos a "${target}"? Los que tengan el mismo número se reemplazan.`, ok: 'Importar' }))) return;
  await importSongs(parsed.map(s => ({ ...s, kind })));
});

// Guarda cantos en el equipo: los numerados reemplazan al del mismo número;
// los que no tienen número solo se agregan si no hay uno con el mismo título.
async function importSongs(list) {
  if (!demo && !team?.id) return toast('Esta cuenta todavía no está en ningún equipo. Pide que te inviten (o crea uno en Salas) y luego importas.');
  const rows = list.map(s => ({ number: s.number || null, title: s.title, sections: s.sections, kind: s.kind, team_id: team?.id }));
  if (demo) {
    songs = [...songs.filter(s => !rows.some(r => r.kind === s.kind && r.number && r.number === s.number)),
      ...rows.map((r, i) => ({ ...r, id: 'demo-imp-' + Date.now() + i }))];
    sortSongs(); renderList(); showWelcome();
    return toast(`Modo de prueba: ${rows.length} cantos cargados solo en esta pestaña.`, 'info');
  }
  const numbered = rows.filter(r => r.number);
  const have = new Set(songs.filter(s => !s.number).map(s => s.kind + '|' + s.title.trim().toLowerCase()));
  const loose = rows.filter(r => !r.number && !have.has(r.kind + '|' + r.title.trim().toLowerCase()));
  const total = numbered.length + loose.length;
  let done = 0;
  try {
    for (let i = 0; i < numbered.length; i += 200) {
      const { error } = await sb.from('songs').upsert(numbered.slice(i, i + 200), { onConflict: 'team_id,kind,number' });
      if (error) throw error;
      done += Math.min(200, numbered.length - i);
      $('count').textContent = `Importando… ${done} de ${total}`;
    }
    for (let i = 0; i < loose.length; i += 200) {
      const { error } = await sb.from('songs').insert(loose.slice(i, i + 200));
      if (error) throw error;
      done += Math.min(200, loose.length - i);
    }
    toast(`Listo: ${done} cantos importados.`, 'ok');
  } catch (err) { toast(`Se importaron ${done}; falló el resto: ${err.message}`); }
  songs = await loadSongs(team?.id); sortSongs(); renderList(); showWelcome();
}

// ---------- Himnario y coros base (recursos de Proyector LLDM, de Huri Tolentino) ----------
async function importBase() {
  if (!demo && !team?.id) return toast('Esta cuenta todavía no está en ningún equipo. Pide que te inviten (o crea uno en Salas) y luego agregas el himnario.');
  const ok = await modal({ title: 'Usar el himnario y coros base',
    text: 'Se agregan 676 himnos y 386 coros tomados de los recursos de Proyector LLDM, de Huri Tolentino (licencia PolyForm Noncommercial: solo sin fines de lucro). Si ya tienes un canto con el mismo número, se reemplaza. Los errores que traigan los puedes corregir aquí mismo.',
    ok: 'Agregar' });
  if (!ok) return;
  const btns = document.querySelectorAll('[data-base]');
  btns.forEach(b => { b.disabled = true; });
  try {
    const [h, c] = await Promise.all(['himnario', 'coros'].map(f => fetch(`/data/catalogo-base/${f}.json`).then(r => { if (!r.ok) throw new Error('No se pudo descargar el catálogo.'); return r.json(); })));
    await importSongs([...h.map(s => ({ ...s, kind: 'hymn' })), ...c.map(s => ({ ...s, kind: 'coro' }))]);
  } catch (err) { toast(err.message); }
  btns.forEach(b => { b.disabled = false; });
}
for (const b of document.querySelectorAll('[data-base]')) b.onclick = importBase;

(async () => {
  await requireSession();
  mountNav('cantos');
  sb = await supa();
  try {
    team = await currentTeam();
    if (!team) {
      toast('Todavía no estás en ningún equipo. Ve a Salas para unirte o crear uno.');
      document.querySelector('.cantos').hidden = true;
      return;
    }
    const conPapel = puede(team, 'cantos');
    document.body.classList.toggle('cantos-solo-ver', !conPapel);
    for (const c of document.querySelectorAll('#editor :is(input, textarea)')) c.readOnly = !conPapel;
    document.querySelector('.pagina-cabeza .ayuda').textContent = conPapel
      ? `Himnario y coros de “${team.name}”. Todo el equipo los ve; quien tiene el papel Cantos los agrega y corrige, y aparecen al instante en el buscador de la cabina.`
      : `Himnario y coros de “${team.name}”. Puedes verlos y leer su letra; para agregar o corregir, pídele a un administrador el papel Cantos (en Equipo).`;
    songs = await loadSongs(team.id);
    disenoTv().catch(() => {});
  } catch (err) { toast(err.message); }
  sortSongs(); edit(null); showWelcome();
})();
