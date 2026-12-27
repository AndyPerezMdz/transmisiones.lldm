// Cambio de turno: la nota para quien abra la cabina después y lo que ya quedó listo (orden, tema, letreros).
import { demo, qs } from '../db.js';
import { hoy } from '../registro.js';
import { $, toast, withDemo } from '../ui.js';
import { cab, el, g, practica, room, state } from './nucleo.js';

// (salud: ver cabina/salud.js)
// ---------- Cambio de turno: nota y lo que ya está listo ----------
$('abrirNota').onclick = () => {
  if (cab.soloVer) return toast('Tu papel no te deja cambiar la sala.', 'info');
  $('notaTexto').value = state.notaTurno?.texto || '';
  $('notaDlg').showModal();
};
$('notaDlg').addEventListener('close', () => {
  const v = $('notaDlg').returnValue;
  if (v === 'ok') { const t = $('notaTexto').value.trim().slice(0, 600); state.notaTurno = t ? { texto: t, quien: cab.yoNombre || '', de: miCompu, at: Date.now() } : null; g.commit(); toast(t ? 'Nota guardada: la verá quien abra la cabina.' : 'Nota borrada.', 'ok'); }
  else if (v === 'borrar') { state.notaTurno = null; g.commit(); toast('Nota borrada.', 'ok'); }
});
// Al abrir la cabina: si alguien dejó una nota (o ya hay cosas preparadas), se enseña una vez.
const TURNO_KEY = 'cabina-turno-visto:' + room;
// Esta computadora (para no enseñarle su propia nota a quien la escribió).
const miCompu = (() => { try { let id = localStorage.getItem('cabina-compu'); if (!id) { id = Math.random().toString(36).slice(2, 10); localStorage.setItem('cabina-compu', id); } return id; } catch { return 'x'; } })();
export function mostrarTurno() {
  if (practica || demo && !qs.has('turno')) return;
  const n = state.notaTurno, pasos = state.orden?.pasos || [], avisos = state.avisos || [], cola = state.cola || [];
  const tema = state.theme || '', puntos = state.tema?.puntos || [];
  let visto = {}; try { visto = JSON.parse(localStorage.getItem(TURNO_KEY) || '{}'); } catch {}
  const notaNueva = n?.at && n.at > (visto.nota || 0) && n.de !== miCompu;
  const preparado = pasos.length || avisos.length || cola.length || tema;
  if (!notaNueva && (!preparado || visto.dia === hoy())) return;
  try { localStorage.setItem(TURNO_KEY, JSON.stringify({ nota: n?.at || visto.nota || 0, dia: hoy() })); } catch {}
  $('turnoNota').hidden = !n?.texto;
  if (n?.texto) $('turnoNota').replaceChildren(el('b', '', `Nota${n.quien ? ' de ' + n.quien : ''} (${new Date(n.at).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'short' })}):`), el('p', '', n.texto));
  const items = [];
  if (pasos.length) items.push(`Orden del culto: ${pasos.length} pasos (${pasos.slice(0, 3).map(p => p.texto || p.label || '').filter(Boolean).join(', ')}${pasos.length > 3 ? '…' : ''})`);
  if (tema) items.push(`Tema: ${tema}${puntos.length ? ` (${puntos.length} puntos)` : ''}`);
  if (avisos.length) items.push(`Letreros guardados: ${avisos.length}`);
  if (cola.length) items.push(`Para después: ${cola.map(c => c.label).slice(0, 4).join(', ')}${cola.length > 4 ? '…' : ''}`);
  $('turnoListo').replaceChildren(...items.map(t => el('li', '', t)));
  $('turnoTitulo').textContent = items.length ? 'Ya está listo para este culto' : 'Te dejaron una nota';
  $('turnoDlg').showModal();
}
$('irArranque').href = withDemo('/arranque', { sala: room });
$('irTransmision').href = withDemo('/transmision', { sala: room });
