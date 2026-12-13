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
