import test from 'node:test';
import assert from 'node:assert/strict';
import { textoRegistro, nuevoRegistro } from '../public/js/registro.js';

test('el registro dice quién puso cada cosa', () => {
  const r = { ...nuevoRegistro(), puestos: [
    { at: Date.now(), kind: 'hymn', label: 'Himno 25', quien: 'Andrés Pérez' },
    { at: Date.now() + 1000, kind: 'bible', label: 'Juan 3:16', quien: 'Beto' },
    { at: Date.now() + 2000, kind: 'bible', label: 'Salmo 23' }
  ] };
  const t = textoRegistro(r);
  assert.match(t, /Himno 25 {2}— Andrés Pérez/);
  assert.match(t, /\[Citas\] Juan 3:16 {2}— lo puso Beto/);
  assert.match(t, /En la cabina: Andrés Pérez, Beto/);
  assert.doesNotMatch(t, /Salmo 23 {2}—/);
});

test('resumen para WhatsApp: lo que se puso, sin repetidos y con las citas por punto', async () => {
  const { resumenRegistro } = await import('../public/js/registro.js');
  const t0 = new Date('2026-12-27T10:00:00').getTime();
  const r = { fecha: '2026-12-27', inicio: t0, oido: [], detectados: [], puestos: [
    { at: t0, kind: 'expositor', label: 'Juan Pérez (Ministro)' },
    { at: t0 + 60e3, kind: 'hymn', label: 'Himno 12 · Canto' },
    { at: t0 + 120e3, kind: 'hymn', label: 'Himno 12 · Canto' },
    { at: t0 + 30 * 60e3, kind: 'bible', label: 'Juan 3:16', punto: '1. La fe' },
    { at: t0 + 40 * 60e3, kind: 'bible', label: 'Romanos 5:1' }] };
  const t = resumenRegistro(r, { sala: 'Templo' });
  assert.match(t, /^\*Resumen del culto\*/);
  assert.match(t, /Templo/);
  assert.equal(t.match(/Himno 12/g).length, 1);
  assert.match(t, /\*Participaron\*\n• Juan Pérez \(Ministro\)/);
  assert.match(t, /Punto 1\. La fe: Juan 3:16/);
  assert.match(t, /Otras: Romanos 5:1/);
});
