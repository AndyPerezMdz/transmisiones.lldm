import test from 'node:test';
import assert from 'node:assert/strict';
import { detectarPuntos, juntarPropuesta, puntosDePropuesta, notaTema, leerListaPuntos } from '../public/js/puntos.js';

test('anuncio de puntos con la lista en la misma frase', () => {
  const r = detectarPuntos('En este tema hablaremos de cinco puntos: primero, la fe; segundo, la esperanza; tercero, el amor; cuarto, la obediencia y quinto, la santidad.');
  assert.equal(r.total, 5);
  assert.deepEqual(r.puntos.map(p => p.texto), ['La fe', 'La esperanza', 'El amor', 'La obediencia', 'La santidad']);
});

test('puntos que llegan en frases separadas', () => {
  let p = juntarPropuesta(null, detectarPuntos('Vamos a tratar 3 puntos esta noche'));
  p = juntarPropuesta(p, detectarPuntos('El primer punto es la oración en familia'));
  p = juntarPropuesta(p, detectarPuntos('pasamos ahora al punto número tres, la ofrenda'));
  assert.equal(p.total, 3);
  assert.deepEqual(puntosDePropuesta(p), ['La oración en familia', '', 'La ofrenda']);
});

test('subtema y texto con acentos intactos', () => {
  const r = detectarPuntos('El subtema de hoy es la oración ferviente. Hablaremos de dos puntos');
  assert.equal(r.subtema, 'La oración ferviente');
  assert.equal(r.total, 2);
});

test('sin anuncio, "el segundo" suelto no es un punto (evita "el segundo libro de Reyes")', () => {
  assert.deepEqual(detectarPuntos('leamos en el segundo libro de Reyes').puntos, []);
  assert.equal(detectarPuntos('tenemos 100 puntos de luz').total, null);
});

test('renglón del letrero y lista escrita a mano', () => {
  assert.equal(notaTema({ subtema: 'La fe', puntos: ['Creer', 'Obedecer'], punto: 1 }), 'La fe · Punto 2: Obedecer');
  assert.equal(notaTema({ subtema: '', puntos: ['', ''], punto: 0 }), 'Punto 1');
  assert.equal(notaTema({ puntos: ['A'], punto: -1 }), '');
  assert.deepEqual(leerListaPuntos('1. La fe\n2) La esperanza\n\n- El amor'), ['La fe', 'La esperanza', 'El amor']);
});

test('el texto del punto termina con su oración', () => {
  const r = detectarPuntos('Hablaremos de tres puntos: primero, la fe; segundo, la oración; tercero, el amor. Leamos Juan 3:16 y cantemos el himno 1');
  assert.deepEqual(r.puntos.map(p => p.texto), ['La fe', 'La oración', 'El amor']);
});
