import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCatalog } from '../public/js/catalog.js';
import { wordsToDigits } from '../public/js/detector.js';
import { parseSongText, songToText, parseSongBook, normalizeSong } from '../public/js/song-text.js';

const bible = JSON.parse(readFileSync(new URL('../public/data/rv1909.json', import.meta.url)));
const songs = [
  { id: 'a', kind: 'hymn', number: 246, title: 'Canto largo de prueba', sections: [{ type: 'verse', label: 'Estrofa 1', lines: Array.from({ length: 10 }, (_, i) => 'línea ' + i) }] },
  { id: 'b', kind: 'coro', number: 7, title: 'Alabemos con alegría', sections: [{ type: 'chorus', label: 'Coro', lines: ['uno', 'dos'] }] },
  { id: 'c', kind: 'hymn', number: 1, title: 'Primer himno de muestra', sections: [{ type: 'verse', label: 'Estrofa 1', lines: ['texto que se puede buscar'] }] }
];
const cat = createCatalog({ songs, bible });
const labels = (text, opts) => cat.detector.detect(text, opts).items.map(i => i.label);

test('la Biblia está completa', () => {
  assert.equal(bible.books.length, 66);
  assert.equal(bible.books.reduce((n, b) => n + b.chapters.reduce((m, c) => m + c.length, 0), 0), 31084);
});

test('números en palabras', () => {
  assert.equal(wordsToDigits('juan tres dieciseis'), 'juan 3 16');
  assert.equal(wordsToDigits('himno doscientos cuarenta y cinco'), 'himno 245');
  assert.equal(wordsToDigits('salmo ciento diecinueve'), 'salmo 119');
});

test('citas habladas', () => {
  assert.deepEqual(labels('Vamos a leer en Juan capítulo tres versículo dieciséis'), ['Juan 3:16']);
  assert.deepEqual(labels('abramos en Romanos 8:28'), ['Romanos 8:28']);
  assert.deepEqual(labels('leamos el salmo veintitrés'), ['Salmos 23']);
  assert.deepEqual(labels('en primera de Corintios capítulo trece del versículo cuatro al siete'), ['1 Corintios 13:4-7']);
  assert.deepEqual(labels('la segunda carta a los corintios cinco diecisiete'), ['2 Corintios 5:17']);
  assert.deepEqual(labels('primera de Juan cuatro ocho'), ['1 Juan 4:8']);
  assert.deepEqual(labels('el evangelio según San Mateo capítulo cinco versículos tres al doce'), ['Mateo 5:3-12']);
  assert.deepEqual(labels('lucas 15 del 11 al 32'), ['Lucas 15:11-32']);
  assert.deepEqual(labels('Isaías cincuenta y tres cinco'), ['Isaías 53:5']);
});

test('versículo relativo usa el contexto', () => {
  const first = cat.detector.detect('Juan capítulo 3 versículo 16');
  assert.deepEqual(cat.detector.detect('y ahora el versículo diecisiete', { context: first.context }).items.map(i => i.label), ['Juan 3:17']);
});

test('no inventa citas', () => {
  assert.deepEqual(labels('el hermano Juan nos acompaña hoy'), []);
  assert.deepEqual(labels('Juan 99:1'), []);
  assert.deepEqual(labels('mi casa es tu casa, he dicho'), []);
  assert.deepEqual(labels('ahora el coro va a cantar'), []);
});

test('himnos, coros y tema', () => {
  assert.match(labels('cantemos el himno número doscientos cuarenta y seis')[0], /^Himno 246 · /);
  assert.match(labels('vamos a cantar el coro 7')[0], /^Coro 7 · /);
  assert.ok(labels('cantemos el coro alabemos con alegría').some(l => l.startsWith('Coro 7 ')));
  assert.deepEqual(cat.detector.detect('Hermanos, el tema de hoy es: La fe que vence al mundo. Oremos').items.map(i => i.text), ['La fe que vence al mundo']);
});

test('buscador manual', () => {
  assert.equal(cat.search('jn 3 16')[0].label, 'Juan 3:16');
  assert.equal(cat.search('1co 13:4-7')[0].label, '1 Corintios 13:4-7');
  assert.match(cat.search('h246')[0].label, /^Himno 246/);
  assert.match(cat.search('c7')[0].label, /^Coro 7/);
  assert.equal(cat.search('t: El amor de Dios')[0].kind, 'theme');
  assert.equal(cat.search('se puede buscar')[0].number, 1);
});

test('diapositivas', () => {
  assert.equal(cat.resolve({ kind: 'bible', book: 'Juan', chapter: 3, from: 16, to: 18 }).slides.length, 3);
  assert.equal(cat.resolve({ kind: 'bible', book: 'Salmos', chapter: 23 }).slides.length, 6);
  assert.equal(cat.resolve({ kind: 'bible', book: 'Juan', chapter: 3, from: 16 }).slides[0].text.startsWith('Porque de tal manera'), true);
  const h = cat.resolve({ kind: 'hymn', number: 246 });
  assert.equal(h.slides.length, 3); // portada + 10 líneas en 2 partes de 5
  assert.ok(h.slides.every(s => s.lines.length <= 6));
});

test('formato de texto de cantos', () => {
  const secs = parseSongText('[Estrofa 1]\nuno\ndos\n\n[Coro]\ntres\n\ncuatro');
  assert.deepEqual(secs.map(s => [s.type, s.label]), [['verse', 'Estrofa 1'], ['chorus', 'Coro'], ['verse', 'Estrofa 2']]);
  assert.deepEqual(parseSongText(songToText(secs)), secs);
  const book = parseSongBook('# 1 Primero\nuno\n\n# 2. Segundo\n[Coro]\ndos');
  assert.deepEqual(book.map(s => [s.number, s.title, s.sections.length]), [[1, 'Primero', 1], [2, 'Segundo', 1]]);
  assert.equal(normalizeSong({ numero: 3, titulo: 'X', letra: 'a\nb\n\nc' }).sections.length, 2);
  assert.equal(normalizeSong({ number: 4, title: 'Y', sections: [{ type: 'chorus', lines: ['z'] }] }).sections[0].label, 'Coro');
  assert.equal(normalizeSong({ title: '' }), null);
});

test('versículos por su texto (sin la cita)', () => {
  assert.equal(cat.findVerses('todo lo puedo en Cristo que me fortalece')[0].label, 'Filipenses 4:13');
  assert.equal(cat.search('de tal manera amó Dios al mundo')[0].label.split(' · ')[0], 'Juan 3:16');
  assert.ok(cat.search('Jehová es mi pastor').some(r => r.label.startsWith('Salmos 23:1')));
  const said = 'hermanos dice la palabra porque de tal manera amó Dios al mundo que ha dado a su hijo unigénito para que todo aquel';
  assert.equal(cat.findVerses(said, { mode: 'speech' })[0].label, 'Juan 3:16');
  assert.deepEqual(cat.findVerses('vamos a cantar con mucho gozo hermanos el siguiente canto que todos conocemos', { mode: 'speech' }), []);
  assert.deepEqual(cat.findVerses('buenas noches'), []);
});

test('citas que la voz escribe raro', () => {
  for (const t of ['Filipenses 4:8-9', 'Filipenses 4:8 9', 'filipenses cuatro ocho nueve', 'Filipenses 4:89', 'Filipenses 48 9',
    'filipences 4:8-9', 'Filipense 4:8-9', 'Filipenses 4:8–9', 'Filipenses 4 8 al 9'])
    assert.deepEqual(labels(t), ['Filipenses 4:8-9'], t);
  assert.deepEqual(labels('Salmo 119:89'), ['Salmos 119:89']);   // existe: no se parte
  assert.deepEqual(labels('Ebreos 11:1'), ['Hebreos 11:1']);
  assert.deepEqual(labels('primera de corintio 13 4'), ['1 Corintios 13:4']);
  assert.deepEqual(labels('cantemos el himno numero 5'), []);    // "numero" no es Números
  assert.deepEqual(labels('Juan 3 16 2 veces'), ['Juan 3:16']);
});

test('más formas de decir las citas', () => {
  assert.deepEqual(labels('1a de Corintios 13'), ['1 Corintios 13']);
  assert.deepEqual(labels('2da de Timoteo 3 16'), ['2 Timoteo 3:16']);
  assert.deepEqual(labels('Juan tres, dieciséis al dieciocho'), ['Juan 3:16-18']);
  assert.deepEqual(labels('Proverbios tres cinco y seis'), ['Proverbios 3:5-6']);
  assert.deepEqual(labels('el evangelio según San Mateo 5 3'), ['Mateo 5:3']);
  assert.deepEqual(labels('Romanos doce del uno al dos'), ['Romanos 12:1-2']);
  assert.deepEqual(labels('Mateo veintiocho diecinueve y veinte'), ['Mateo 28:19-20']);
  assert.deepEqual(labels('Salmo ciento diecinueve versículo ciento cinco'), ['Salmos 119:105']);
  assert.deepEqual(labels('Romanos 8:28'), ['Romanos 8:28']);
});

test('el buscador aguanta errores de dedo', () => {
  const q = t => cat.search(t)[0]?.label || '';
  assert.equal(q('salmo23'), 'Salmos 23');
  assert.match(q('himmo 246'), /^Himno 246/);
  assert.match(q('corro 7'), /^Coro 7/);
  assert.equal(q('filipences 4 8'), 'Filipenses 4:8');
  assert.equal(q('juna 3 16'), 'Juan 3:16');
  assert.equal(q('romanso 8 28'), 'Romanos 8:28');
  assert.equal(q('jn 3 16'), 'Juan 3:16');
});
