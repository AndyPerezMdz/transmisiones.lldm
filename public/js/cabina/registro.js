// Registro del culto (lo que se escuchó y lo que se puso, con su hora): se guarda en esta computadora,
// se sube a la nube y se descarga o se comparte como resumen (WhatsApp o PDF).
import { demo, supa } from '../db.js';
import { descargarTexto, hoy, imprimirResumen, juntar, nuevoRegistro, resumenRegistro, subirRegistro, textoRegistro } from '../registro.js';
import { $, modal, toast } from '../ui.js';
import { cab, practica, room, state } from './nucleo.js';

// ---------- Registro del culto (lo que se escuchó y lo que se puso) ----------
// Se guarda en esta computadora y, con Supabase, también en la nube (por sala y por día).
// Así se puede descargar después desde Salas aunque se cierre o se cambie de laptop.
export const REG_KEY = 'cabina-registro:' + room + (practica ? ':practica' : '');
cab.registro = (() => { try { const r = JSON.parse(localStorage.getItem(REG_KEY) || 'null'); if (r?.fecha === hoy()) return r; } catch {} return null; })()
  || nuevoRegistro();
let regTimer, nubeTimer, nube = null; // nube: { sb, teamId } cuando se puede subir
export function registrar(tipo, dato) {
  if (cab.registro.fecha !== hoy()) cab.registro = nuevoRegistro();
  const lista = cab.registro[tipo];
  if (tipo !== 'oido' && lista.length && lista[lista.length - 1].label === dato.label && Date.now() - lista[lista.length - 1].at < 60000) return;
  // Lo que se pone en pantalla lleva quién lo puso (útil cuando hay dos cabinas abiertas o cambio de turno).
  lista.push(tipo === 'oido' ? { at: Date.now(), text: dato } : { at: Date.now(), ...(tipo === 'puestos' && cab.yoNombre ? { quien: cab.yoNombre } : {}), ...dato });
  clearTimeout(regTimer);
  regTimer = setTimeout(() => { try { localStorage.setItem(REG_KEY, JSON.stringify(cab.registro)); } catch {} pintaRegistro(); }, 800);
  programarSubida();
}
// Se sube como mucho cada 20 s (y al cerrar), para no gastar peticiones.
export function programarSubida(ya = false) {
  if (!nube || nubeTimer && !ya) return;
  clearTimeout(nubeTimer);
  nubeTimer = setTimeout(async () => {
    nubeTimer = null;
    const err = await subirRegistro(nube.sb, { room, teamId: nube.teamId, registro: cab.registro }).catch(e => e);
    $('registroNube').textContent = err ? 'No se pudo guardar en la nube; queda en esta computadora.' : 'Guardado en la nube a las ' + hora(Date.now()) + '.';
  }, ya ? 0 : 20000);
}
addEventListener('pagehide', () => { if (nubeTimer) programarSubida(true); });
export async function conectarRegistroNube(teamId) {
  if (demo || practica || !teamId || cab.soloVer) return;
  const sb = await supa();
  const { data } = await sb.from('registros').select('datos').eq('room_id', room).eq('fecha', hoy()).maybeSingle();
  if (data?.datos) { cab.registro = juntar(cab.registro, data.datos); pintaRegistro(); }
  nube = { sb, teamId };
  $('registroNube').textContent = 'Se guarda también en la nube. Lo descargas después desde Salas.';
}
// La cita que se acaba de poner queda anotada con su punto del tema.
export function marcarPunto(label, i) {
  const e = [...cab.registro.puestos].reverse().find(x => x.label === label);
  if (!e) return;
  if (i < 0) delete e.punto; else e.punto = `${i + 1}. ${state.tema.puntos[i] || ''}`.trim();
  clearTimeout(regTimer);
  regTimer = setTimeout(() => { try { localStorage.setItem(REG_KEY, JSON.stringify(cab.registro)); } catch {} pintaRegistro(); }, 800);
  programarSubida();
}
// Tiempo del culto: corre desde lo primero que se puso hoy hasta que se da por terminado (a mano, con el
// contador de arriba, o solo cuando OBS se cierra). Si después se pone algo, empieza otro conteo desde ahí.
export function inicioDelCulto() {
  const r = cab.registro;
  if (r?.fecha !== hoy()) return null;
  return r.puestos?.find(p => p.at > (r.fin || 0))?.at || null;
}
export function terminarCulto(at = Date.now()) {
  cab.registro.fin = at;
  try { localStorage.setItem(REG_KEY, JSON.stringify(cab.registro)); } catch {}
  programarSubida();
}
function pintaRegistro() {
  const n = cab.registro.oido.length, p = cab.registro.puestos.length;
  $('registroInfo').textContent = n || p ? `${n} frases escuchadas · ${p} cosas puestas en pantalla` : 'Todavía no hay nada.';
}
export const hora = t => new Date(t).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
$('regDescargar').onclick = () => descargarTexto(textoRegistro(cab.registro, { sala: $('navSala')?.textContent || '', practica }),
  `culto-${cab.registro.fecha}${practica ? '-practica' : ''}.txt`);
$('regBorrar').onclick = async () => {
  if (!(await modal({ title: 'Empezar un registro nuevo', text: 'Se borra lo que se ha guardado hoy de esta sala (aquí y en la nube). Si lo quieres, descárgalo antes.', ok: 'Borrar y empezar', danger: true }))) return;
  cab.registro = nuevoRegistro();
  try { localStorage.removeItem(REG_KEY); } catch {}
  pintaRegistro();
  if (nube) programarSubida(true);
};
pintaRegistro();

// ---------- Resumen del culto (para WhatsApp o PDF) ----------
const nombreSala = () => $('navSala')?.textContent || '';
function abrirResumen() {
  $('resumenTexto').value = resumenRegistro(cab.registro, { sala: nombreSala() });
  pintaResumen();
  $('resumenCompartir').hidden = !navigator.share;
  if ($('registroDlg').open) $('registroDlg').close();
  $('resumenDlg').showModal();
}
function pintaResumen() { $('resumenWhats').href = 'https://wa.me/?text=' + encodeURIComponent($('resumenTexto').value); }
$('abrirResumen').onclick = abrirResumen;
$('regResumen').onclick = abrirResumen;
$('resumenTexto').addEventListener('input', pintaResumen);
$('resumenCopiar').onclick = async () => {
  try { await navigator.clipboard.writeText($('resumenTexto').value); toast('Resumen copiado. Pégalo en WhatsApp.', 'ok'); }
  catch { $('resumenTexto').select(); toast('Selecciónalo y cópialo con Ctrl + C.', 'info'); }
};
$('resumenCompartir').onclick = () => navigator.share({ title: 'Resumen del culto', text: $('resumenTexto').value }).catch(() => {});
$('resumenPdf').onclick = () => imprimirResumen($('resumenTexto').value, `Culto ${cab.registro.fecha}${nombreSala() ? ' · ' + nombreSala() : ''}`);
