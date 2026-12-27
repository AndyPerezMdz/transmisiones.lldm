import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crearVocabulario, arreglarLinea } from '../public/js/vocabulario.js';
import { limpiarTexto, aTextoEditor, tituloBonito, numeroDelHimnario, buscarEnBase } from '../public/js/foto-texto.js';

// El mismo vocabulario que arma el navegador: Biblia + himnario + coros.
const textos = JSON.parse(readFileSync(new URL('../public/data/rv1909.json', import.meta.url))).books.flatMap(b => b.chapters.flat());
for (const f of ['himnario', 'coros']) for (const s of JSON.parse(readFileSync(new URL(`../public/data/catalogo-base/${f}.json`, import.meta.url))))
  textos.push(s.title + ' ' + (s.sections || []).map(x => (x.lines || []).join(' ')).join(' '));
const voc = crearVocabulario(textos);
voc.himnos = JSON.parse(readFileSync(new URL('../public/data/catalogo-base/himnario.json', import.meta.url))).map(s => ({ numero: s.number, titulo: s.title }));

test('vocabulario: junta sílabas de partitura y separa palabras pegadas', () => {
  assert.equal(arreglarLinea('Cierta men te ca sa deDios', voc), 'Ciertamente casa de Dios');
  assert.equal(arreglarLinea('Cuán gran deestu nombre;', voc), 'Cuán grande es tu nombre;');
  assert.equal(arreglarLinea('Ohcuansanto eses te lu gar', voc), 'Oh cuan santo es este lugar');
  assert.equal(arreglarLinea('Consu poder El yatriunfó', voc), 'Con su poder El ya triunfó');
  assert.equal(arreglarLinea('pucrta del cie lo.', voc), 'puerta del cielo.');
});

test('vocabulario: no inventa palabras con lo que ya está bien', () => {
  assert.equal(arreglarLinea('a la gloria', voc), 'a la gloria');
  assert.equal(arreglarLinea('casa de Dios es esta', voc), 'casa de Dios es esta');
  assert.equal(arreglarLinea('Ve a Dios con gran fervor', voc), 'Ve a Dios con gran fervor');
});

test('título en mayúsculas: queda bonito y recupera acentos', () => {
  assert.equal(tituloBonito('DEMOSLE GRACIAS', voc), 'Démosle gracias');
  assert.equal(tituloBonito('CRISTO ES MI PASTOR'), 'Cristo es mi pastor');
});

// Así viene una página del himnario: número suelto para cada estrofa, CORO arriba del coro,
// sin renglones en blanco, cita bíblica bajo el título y pie de página.
const PAGINA = `142. DÉMOSLE GRACIAS
Sal. 9:3 ALABANZA / Gá. 6:9 LUCHAR
Démosle gracias a Jehová
Ya al enemigo derrotó,
Nuestra victoria por Él fue,
Todos debemos darle honor.
CORO
Donde estamos, digamos la historia,
Que el Cristo vino a morir;
No desmaye nadie que ya llegaremos
A la patria eterna que Él fue a preparar.
2
Él ha peleado contra el mal,
La vida ya nos concedió,
Con su poder Él ya triunfó,
Todos debemos darle honor.
3
Grande es el Dios de mi salud,
Cielo y tierra cante a Él,
La gloria de su gran poder,
Todos debemos darle honor.
143. ¿DE PESAR ESTÁS RODEADO?
Sal. 55:22 ORACIÓN
¿De pesar estás rodeado?
¿Tienes pruebas en verdad?
CORO
//Sigue orando//
El Señor está velando
224 • HIMNARIO LA LUZ DEL MUNDO`;

test('himnario: separa por número suelto, CORO arriba y varios himnos en la página', () => {
  const r = limpiarTexto(PAGINA, 'himno', { voc });
  assert.equal(r.numero, 142);
  assert.equal(r.titulo, 'Démosle gracias');
  const txt = aTextoEditor(r.secciones);
  assert.match(txt, /\[Estrofa 1\]\nDémosle gracias a Jehová/);
  assert.match(txt, /\[Coro\]\nDonde estamos[^[]*No desmaye nadie/);
  assert.match(txt, /\[Estrofa 2\]\nÉl ha peleado/);
  assert.match(txt, /\[Estrofa 3\]\nGrande es el Dios/);
  assert.doesNotMatch(txt, /Sal\. 9|HIMNARIO|ALABANZA|^2$|^3$/m);
  assert.equal(r.otros.length, 1);
  assert.equal(r.otros[0].numero, 143);
  assert.equal(r.otros[0].titulo, '¿De pesar estás rodeado?');
  assert.match(aTextoEditor(r.otros[0].secciones), /\[Coro\]\n\/\/Sigue orando\/\//);
});

test('himnario: si el lector se comió el número, parte la estrofa pegada', () => {
  const r = limpiarTexto(PAGINA.replace(/^2$/m, ''), 'himno', { voc });
  const txt = aTextoEditor(r.secciones);
  assert.match(txt, /\[Coro\]\nDonde estamos[^[]*\n\n\[Estrofa 2\]\nÉl ha peleado/);
});

test('partitura: quita créditos, junta sílabas y no parte por renglones en blanco', () => {
  const r = limpiarTexto(`62.- CIERTAMENTE CASA DE DIOS
(Inauguración)
LDM Arr. Francisco Alonso
Autora: Ma. Luisa Tellez

Cier ta men te ca sa deDios, cier ta men te ca sa deDios;

puer ta del cie lo.
(Partitura Oficial. Ministerio de Cultura,
Comisión de Orfeones.)`, 'coro', { voc });
  assert.equal(r.numero, 62);
  assert.equal(r.titulo, 'Ciertamente casa de Dios');
  const txt = aTextoEditor(r.secciones);
  assert.match(txt, /Ciertamente casa de Dios,\nciertamente casa de Dios;\npuerta del cielo\./);
  assert.doesNotMatch(txt, /Tellez|Alonso|Partitura|Orfeones|Inauguración/);
  assert.equal((txt.match(/^\[/gm) || []).length, 1);
});

test('partitura: número y título separados por el lector, y el nombre bajo "Autora:"', () => {
  const r = limpiarTexto(`62.-

Arr. Francisco Alonso
(Inauguración)
CIERTAMENTE CASA DE DIOS
Autora
Ma Luisa Tellez
Cier ta men te ca sa deDios, cier ta men te ca sa deDios; Cier ta men te
ca sa de Dios es es ta y puer ta del cie lo.`, 'coro', { voc });
  assert.equal(r.numero, 62);
  assert.equal(r.titulo, 'Ciertamente casa de Dios');
  assert.equal(aTextoEditor(r.secciones), '[Estrofa 1]\nCiertamente casa de Dios,\nciertamente casa de Dios;\nCiertamente casa de Dios es esta y puerta del cielo.');
});

test('himnario: el número sale del himnario base si el lector lo confundió (742 → 142)', () => {
  const r = limpiarTexto(PAGINA.replace('142. DÉMOSLE', '742. DÉMOSLE'), 'himno', { voc });
  assert.equal(r.numero, 142);
  assert.equal(r.otros[0].numero, 143);
  assert.equal(numeroDelHimnario(5, 'Un título que no existe en ningún lado', voc.himnos), 5);
});

test('basura del lector con una palabra suelta conocida no pasa ("DE Asai")', () => {
  const r = limpiarTexto(PAGINA.replace('Sal. 9:3 ALABANZA / Gá. 6:9 LUCHAR', 'DE Asai'), 'himno', { voc });
  assert.doesNotMatch(aTextoEditor(r.secciones), /Asai/);
});

test('si el canto ya está en el himnario base, se encuentra (aunque el lector se equivoque) y si no, no se inventa', () => {
  voc.base = JSON.parse(readFileSync(new URL('../public/data/catalogo-base/himnario.json', import.meta.url))).map(s => ({ kind: 'hymn', number: s.number, title: s.title, sections: s.sections }));
  const r = limpiarTexto(PAGINA.replace('Nuestra victoria', 'Nesta victoria').replace('historia', 'hist'), 'himno', { voc });
  assert.equal(r.enBase?.number, 142);
  assert.equal(r.otros[0].enBase?.number, 143);
  assert.equal(buscarEnBase({ titulo: 'Mi canto nuevo', secciones: [{ tipo: 'estrofa', lineas: ['Esta letra no la tiene nadie en ningún lado', 'porque la acabo de inventar para probar el buscador'] }] }, voc.base, 'hymn'), null);
  delete voc.base;
});
