// Coros completos: el coro se repite después de cada estrofa (en el libro viene una sola vez).
import test from 'node:test';
import assert from 'node:assert/strict';
import { coroCompleto, diapositivasDeCanto } from '../public/js/catalog.js';

const S = (...a) => a.map(x => x === 'C' ? { type: 'chorus', label: 'Coro', lines: ['coro'] } : { type: 'verse', label: x, lines: ['v'] });
const forma = secs => coroCompleto(secs).map(x => x.type === 'chorus' ? 'C' : x.label).join(' · ');

test('coro al final del libro: se canta después de cada estrofa', () => {
  assert.equal(forma(S('Estrofa 1', 'Estrofa 2', 'Estrofa 3', 'C')), 'Estrofa 1 · C · Estrofa 2 · C · Estrofa 3 · C');
});
test('coro escrito una vez después de la primera estrofa', () => {
  assert.equal(forma(S('Estrofa 1', 'C', 'Estrofa 2', 'Estrofa 3')), 'Estrofa 1 · C · Estrofa 2 · C · Estrofa 3 · C');
});
test('no mete coro después del Final ni entre las dos mitades de una estrofa', () => {
  assert.equal(forma(S('Estrofa 1', 'C', 'Estrofa 2', 'Final')), 'Estrofa 1 · C · Estrofa 2 · C · Final');
  assert.equal(forma(S('Estrofa 1 (Soprano y Alto)', 'Estrofa 1 (Tenor y Bajo)', 'C', 'Estrofa 2')),
    'Estrofa 1 (Soprano y Alto) · Estrofa 1 (Tenor y Bajo) · C · Estrofa 2 · C');
});
test('sin coro, o ya completo, no cambia nada', () => {
  assert.equal(forma(S('Estrofa 1', 'Estrofa 2')), 'Estrofa 1 · Estrofa 2');
  assert.equal(forma(S('Estrofa 1', 'C', 'Estrofa 2', 'C')), 'Estrofa 1 · C · Estrofa 2 · C');
});
test('solo los coros se completan; los himnos quedan como vienen', () => {
  const secs = S('Estrofa 1', 'Estrofa 2', 'C');
  const partes = k => diapositivasDeCanto({ kind: k, title: 'X', sections: secs }).length - 1; // sin la portada
  assert.equal(partes('coro'), 4);
  assert.equal(partes('hymn'), 3);
});
