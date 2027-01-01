// Registro del culto: lo que escuchó el micrófono y lo que se puso en pantalla.
// Lo usan la cabina (lo arma y lo sube) y Salas (lo descarga).
export const hoy = () => new Date().toLocaleDateString('sv'); // AAAA-MM-DD
// eventos: la bitácora del día (se fue el internet, se perdió OBS, se reconectó…).
export const nuevoRegistro = () => ({ fecha: hoy(), inicio: Date.now(), oido: [], detectados: [], puestos: [], eventos: [] });

const hora = t => new Date(t).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
const NOMBRE = { bible: 'Citas', hymn: 'Himnos', coro: 'Coros', theme: 'Tema', expositor: 'Nombres', aviso: 'Letreros libres', mensaje: 'Mensajes', video: 'Videos' };

export function textoRegistro(r, { sala = '', practica = false } = {}) {
  r = { oido: [], detectados: [], puestos: [], eventos: [], ...r };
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
  if (r.eventos.length) {
    L.push('== PROBLEMAS Y RECONEXIONES ==');
    for (const x of r.eventos) L.push(`  ${hora(x.at)}  ${x.text}`);
    L.push('');
  }
  L.push('== LO QUE ESCUCHÓ EL MICRÓFONO ==');
  L.push('(Transcripción automática del navegador: puede tener errores.)');
  for (const x of r.oido) L.push(`  ${hora(x.at)}  ${x.text}`);
  if (!r.oido.length) L.push('  (nada)');
  return L.join('\r\n');
}

// Resumen corto para mandar por WhatsApp (los *asteriscos* salen en negritas allá).
// Solo lo que se puso en pantalla, sin repetidos y en el orden en que salió.
export function resumenRegistro(r, { sala = '' } = {}) {
  r = { puestos: [], ...r };
  const fecha = new Date(r.inicio || r.fecha + 'T12:00').toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const unicos = kind => [...new Map(r.puestos.filter(x => x.kind === kind).map(x => [x.label, x])).values()];
  const L = ['*Resumen del culto*', fecha.charAt(0).toUpperCase() + fecha.slice(1) + (sala ? ' · ' + sala : '')];
  if (r.puestos.length) {
    const t0 = r.puestos[0].at, t1 = r.puestos.at(-1).at;
    if (t1 - t0 > 5 * 60000) L.push(`De ${hora(t0)} a ${hora(t1)}`);
  }
  const bloque = (titulo, lista, fmt = x => x.label) => { if (lista.length) L.push('', `*${titulo}*`, ...lista.map(x => '• ' + fmt(x))); };
  bloque('Participaron', unicos('expositor'));
  bloque('Tema', unicos('theme'));
  bloque('Himnos', unicos('hymn'));
  bloque('Coros', unicos('coro'));
  const citas = unicos('bible');
  if (citas.some(x => x.punto)) {
    L.push('', '*Citas*');
    const puntos = [...new Set(citas.map(x => x.punto || ''))].sort((a, b) => (parseInt(a) || 999) - (parseInt(b) || 999));
    for (const p of puntos) {
      const de = citas.filter(x => (x.punto || '') === p).map(x => x.label);
      L.push((p ? `Punto ${p}: ` : 'Otras: ') + de.join(', '));
    }
  } else bloque('Citas', citas);
  bloque('Avisos', unicos('aviso'));
  if (!r.puestos.length) L.push('', 'Todavía no se ha puesto nada en pantalla.');
  return L.join('\n');
}

// Versión para imprimir o guardar en PDF (el navegador abre su ventana de impresión).
export function imprimirResumen(texto, titulo = 'Resumen del culto') {
  const esc = t => t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const html = texto.split('\n').map(l => {
    const t = esc(l).replace(/\*([^*]+)\*/g, '<b>$1</b>');
    return !l.trim() ? '<div class="sep"></div>' : /^\*[^*]+\*$/.test(l.trim()) ? `<h2>${t}</h2>` : `<p>${t}</p>`;
  }).join('');
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  f.srcdoc = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>
    @page { margin: 18mm; } body { font: 12pt/1.45 system-ui, sans-serif; color: #111; }
    h2 { font-size: 13pt; margin: 0 0 4px; } h2:first-child { font-size: 18pt; }
    p { margin: 0 0 2px; } .sep { height: 12px; } footer { margin-top: 24px; font-size: 9pt; color: #777; }
  </style></head><body>${html}<footer>Hecho con Cabina en Vivo</footer></body></html>`;
  f.onload = () => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); };
  document.body.append(f);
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
  // Cuándo se dio por terminado el culto (el último que se marcó, venga de donde venga).
  const fin = Math.max(a.fin || 0, b.fin || 0); if (fin) out.fin = fin;
  for (const k of ['oido', 'detectados', 'puestos', 'eventos']) {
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
