import test from 'node:test';
import assert from 'node:assert/strict';
import { juntarSilabas, limpiarTexto, aTextoEditor } from '../public/js/foto-texto.js';

test('junta las sílabas de la partitura', () => {
  assert.equal(juntarSilabas('A - le - lu - ya, glo - ria a Dios'), 'Aleluya, gloria a Dios');
  assert.equal(juntarSilabas('Cris- to vi- ve__ en mí'), 'Cristo vive en mí');
  assert.equal(juntarSilabas('san_to, san_to es el Se-ñor'), 'santo, santo es el Señor');
});

test('página del himnario: número, título, estrofas y coro una sola vez', () => {
  const r = limpiarTexto(`245
Cristo es mi pastor

1 Cristo es mi pastor y guía,
nada me ha de faltar.

Coro
Oh, qué dulce es su amor,
oh, qué grande es su favor.

2 En lugares de delicados
pastos me hará descansar.

Coro
Oh, qué dulce es su amor,
oh, qué grande es su favor.
37`, 'himno');
  assert.equal(r.numero, 245);
  assert.equal(r.titulo, 'Cristo es mi pastor');
  assert.deepEqual(r.secciones.map(s => s.tipo), ['estrofa', 'coro', 'estrofa']);
  assert.equal(r.secciones[0].lineas[0], 'Cristo es mi pastor y guía,');
  assert.equal(r.secciones[2].lineas.length, 2);
  assert.match(aTextoEditor(r.secciones), /^\[Estrofa 1\]\nCristo es mi pastor y guía,[\s\S]*\[Coro\][\s\S]*\[Estrofa 2\]/);
});

test('partitura: quita notas y acordes, junta sílabas y palabras partidas al final', () => {
  const r = limpiarTexto(`Gloria al Rey
♩ ♪ ♫ 3/4 ♩♩ #
Do Sol Re7 Do
Glo - ria, glo - ria al Rey de re -
yes, a - le - lu - ya
& ♯ 𝄞 = 92`, 'coro');
  assert.equal(r.titulo, 'Gloria al Rey');
  assert.deepEqual(r.secciones, [{ tipo: 'estrofa', lineas: ['Gloria, gloria al Rey de reyes, aleluya'] }]);
});

test('un renglón en blanco del OCR a media estrofa no la parte si sigue en minúscula', () => {
  const r = limpiarTexto(`10 Título\n\nCoro\nGrande es tu fidelidad,\n\ngrande es tu fidelidad.\n\n2 La noche oscura`, 'himno');
  assert.deepEqual(r.secciones, [{ tipo: 'coro', lineas: ['Grande es tu fidelidad,', 'grande es tu fidelidad.'] }, { tipo: 'estrofa', lineas: ['La noche oscura'] }]);
});

test('partitura: fuera créditos y notas leídas como letras', () => {
  const r = limpiarTexto(`Cristo vive en mí\nLetra y música: Anónimo\n1 al alalal\nCris- to vi- ve en mí, a- le- lu- ya,\nglo- ria al Rey de re- yes por siem- pre\n© 2021`, 'coro');
  assert.equal(r.titulo, 'Cristo vive en mí');
  assert.deepEqual(r.secciones, [{ tipo: 'estrofa', lineas: ['Cristo vive en mí, aleluya,', 'gloria al Rey de reyes por siempre'] }]);
  assert.deepEqual(limpiarTexto('Título\nQuien cree en Cristo', 'coro').secciones[0].lineas, ['Quien cree en Cristo']);
});
