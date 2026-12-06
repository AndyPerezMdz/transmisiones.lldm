import test from 'node:test';
import assert from 'node:assert/strict';
import { segmentos, partirMensaje, armarMensaje, textoPlano } from '../public/js/mensaje.js';

test('respeta el formato de WhatsApp', () => {
  assert.deepEqual(segmentos('Hola *hermanos* y _hermanas_ de ~todo~ Tabasco'),
    [{ t: 'Hola ' }, { t: 'hermanos', b: true }, { t: ' y ' }, { t: 'hermanas', i: true }, { t: ' de todo Tabasco' }]);
  assert.deepEqual(segmentos('*_La paz de Dios_*'), [{ t: 'La paz de Dios', b: true, i: true }]);
  assert.deepEqual(segmentos('3*4 = 12 y archivo_final_v2'), [{ t: '3*4 = 12 y archivo_final_v2' }]);
  assert.equal(textoPlano('*Saludo* desde _Villahermosa_'), 'Saludo desde Villahermosa');
});

test('un mensaje corto cabe en una diapositiva; los saltos de renglón se respetan', () => {
  const d = partirMensaje('Hermanos de la Iglesia en Mérida:\n\nLos saludamos con amor.\nFam. Pérez');
  assert.equal(d.length, 1);
  assert.equal(d[0].length, 2);                    // dos párrafos
  assert.equal(d[0][1].length, 2);                 // el segundo con dos renglones
});

test('un mensaje largo se parte en varias diapositivas sin cortar oraciones', () => {
  const oracion = 'Damos gracias a Dios por permitirnos estar unidos en este día tan especial para la Iglesia. ';
  const texto = oracion.repeat(14);
  const d = partirMensaje(texto);
  assert.ok(d.length >= 3, 'se esperaban varias diapositivas: ' + d.length);
  for (const diapo of d) {
    const plano = diapo.flat(2).map(s => s.t).join('');
    assert.ok(plano.length <= 400, 'diapositiva muy larga: ' + plano.length);
    assert.match(plano.trim(), /\.$/, 'termina a media oración');
  }
});

test('armar el mensaje: etiqueta, partes y clave que cambia con el texto', () => {
  const m = armarMensaje({ titulo: '*Saludo* de Tabasco', texto: 'Uno.\n\n' + 'Dos tres cuatro. '.repeat(40) });
  assert.equal(m.kind, 'mensaje');
  assert.equal(m.label, 'Mensaje: Saludo de Tabasco');
  assert.ok(m.slides.length > 1);
  assert.equal(m.slides[0].parte, `1 de ${m.slides.length}`);
  assert.equal(m.slides[0].header, 'Saludo de Tabasco');
  assert.notEqual(m.key, armarMensaje({ titulo: '*Saludo* de Tabasco', texto: 'Otro' }).key);
  assert.equal(armarMensaje({ texto: '   ' }), null);
  assert.match(armarMensaje({ texto: 'Un saludo muy cariñoso para todos los hermanos que nos ven desde casa hoy' }).label, /^Mensaje: Un saludo muy cariñoso para todos los…$/);
});
