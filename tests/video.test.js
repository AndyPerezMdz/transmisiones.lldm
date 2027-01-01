import test from 'node:test';
import assert from 'node:assert/strict';
import { idDeYoutube, tituloDeCodigo, horaAInicio } from '../public/js/video-aire.js';

test('video: saca el id de cualquier enlace o código de YouTube, y nada más', () => {
  for (const t of ['https://www.youtube.com/watch?v=_uEc-zIs1Ik', 'https://youtu.be/_uEc-zIs1Ik?si=abc', 'youtube.com/live/_uEc-zIs1Ik',
    'https://www.youtube.com/embed/_uEc-zIs1Ik?autoplay=1', 'https://m.youtube.com/watch?v=_uEc-zIs1Ik&t=30', 'https://www.youtube.com/shorts/_uEc-zIs1Ik',
    '<iframe width="834" height="469" src="https://www.youtube.com/embed/_uEc-zIs1Ik" title="[América Central] Mensaje Especial" frameborder="0"></iframe>', '_uEc-zIs1Ik'])
    assert.equal(idDeYoutube(t), '_uEc-zIs1Ik', t);
  for (const t of ['https://evil.com/watch?v=_uEc-zIs1Ik', 'https://youtube.com.evil.com/embed/_uEc-zIs1Ik', 'hola', '', 'https://www.youtube.com/watch?v=<script>'])
    assert.equal(idDeYoutube(t), null, t);
  assert.equal(tituloDeCodigo('<iframe src="x" title="[América Central] Mensaje &amp; más"></iframe>'), '[América Central] Mensaje & más');
});

test('video: la hora de inicio es hoy (o mañana si ya pasó hace mucho)', () => {
  const ahora = new Date(2026, 11, 31, 22, 0).getTime();
  assert.equal(horaAInicio('23:09', ahora), new Date(2026, 11, 31, 23, 9).getTime());
  assert.equal(horaAInicio('21:50', ahora), new Date(2026, 11, 31, 21, 50).getTime(), 'hace 10 min: entra a la mitad');
  assert.equal(horaAInicio('08:00', ahora), new Date(2027, 0, 1, 8, 0).getTime());
  assert.equal(horaAInicio('', ahora), null);
});
