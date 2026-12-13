// Registro del culto: lo que escuchó el micrófono y lo que se puso en pantalla.
// Lo usan la cabina (lo arma y lo sube) y Salas (lo descarga).
export const hoy = () => new Date().toLocaleDateString('sv'); // AAAA-MM-DD
export const nuevoRegistro = () => ({ fecha: hoy(), inicio: Date.now(), oido: [], detectados: [], puestos: [] });

const hora = t => new Date(t).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
const NOMBRE = { bible: 'Citas', hymn: 'Himnos', coro: 'Coros', theme: 'Tema', expositor: 'Nombres', aviso: 'Letreros libres', mensaje: 'Mensajes' };

export function textoRegistro(r, { sala = '', practica = false } = {}) {
  r = { oido: [], detectados: [], puestos: [], ...r };
  const fecha = new Date(r.inicio || r.fecha + 'T12:00').toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const unicos = (lista, kind) => [...new Map(lista.filter(x => x.kind === kind).map(x => [x.label, x])).values()];
  const L = [];
  L.push('REGISTRO DEL CULTO — Cabina en Vivo' + (practica ? ' (modo práctica)' : ''));
  L.push(fecha.charAt(0).toUpperCase() + fecha.slice(1) + (sala ? ' · ' + sala : ''));
  L.push('');
  for (const kind of ['expositor', 'theme', 'hymn', 'coro', 'bible', 'aviso', 'mensaje']) {
    const puestos = unicos(r.puestos, kind), dichos = unicos(r.detectados, kind).filter(d => !puestos.some(p => p.label === d.label));
    if (!puestos.length && !dichos.length) continue;
    L.push('== ' + NOMBRE[kind].toUpperCase() + ' ==');
    for (const x of puestos) L.push(`  ${hora(x.at)}  ${x.label}${x.quien ? '  — ' + x.quien : ''}`);
    for (const x of dichos) L.push(`  ${hora(x.at)}  ${x.label}  (se mencionó, no se puso)`);
    L.push('');
  }
  // Citas agrupadas por el punto del tema al que pertenecen (si se dijo de cuál eran).
  const conPunto = r.puestos.filter(x => x.punto);
  if (conPunto.length) {
    L.push('== POR PUNTOS DEL TEMA ==');
    const puntos = [...new Set(conPunto.map(x => x.punto))].sort((a, b) => parseInt(a) - parseInt(b));
    for (const p of puntos) {
      L.push('  Punto ' + p);
      for (const x of conPunto.filter(y => y.punto === p)) L.push(`    ${hora(x.at)}  ${x.label}`);
    }
    L.push('');
  }
  L.push('== EN ORDEN: LO QUE SE PUSO EN PANTALLA ==');
  for (const x of r.puestos) L.push(`  ${hora(x.at)}  [${NOMBRE[x.kind] || x.kind}] ${x.label}${x.punto ? '  (punto ' + x.punto + ')' : ''}${x.quien ? '  — lo puso ' + x.quien : ''}`);
  const quienes = [...new Set(r.puestos.map(x => x.quien).filter(Boolean))];
  if (quienes.length) L.push('  En la cabina: ' + quienes.join(', '));
  if (!r.puestos.length) L.push('  (nada)');
  L.push('');
  L.push('== LO QUE ESCUCHÓ EL MICRÓFONO ==');
  L.push('(Transcripción automática del navegador: puede tener errores.)');
  for (const x of r.oido) L.push(`  ${hora(x.at)}  ${x.text}`);
  if (!r.oido.length) L.push('  (nada)');
  return L.join('\r\n');
}

export function descargarTexto(texto, nombre) {
  const blob = new Blob(['﻿' + texto], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nombre;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Junta lo que hay en esta computadora con lo que ya está en la nube (otra laptop, o antes de recargar).
export function juntar(a, b) {
  if (!b) return a;
  const out = { ...a, inicio: Math.min(a.inicio || Infinity, b.inicio || Infinity) };
  for (const k of ['oido', 'detectados', 'puestos']) {
    const vistos = new Set(), lista = [];
    for (const x of [...(b[k] || []), ...(a[k] || [])]) {
      const id = x.at + '|' + (x.text || x.label);
      if (!vistos.has(id)) { vistos.add(id); lista.push(x); }
    }
    out[k] = lista.sort((x, y) => x.at - y.at);
  }
  return out;
}

// Sube el registro del día (uno por sala y día). Devuelve el error, si hubo.
export async function subirRegistro(sb, { room, teamId, registro }) {
  const { error } = await sb.from('registros').upsert(
    { room_id: room, team_id: teamId, fecha: registro.fecha, datos: registro, actualizado: new Date().toISOString() },
    { onConflict: 'room_id,fecha' });
  return error;
}
