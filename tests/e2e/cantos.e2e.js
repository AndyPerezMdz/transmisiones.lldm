// Pruebas de punta a punta: abren la app en modo demo con un navegador de verdad (Playwright)
// y revisan que lo importante funcione. Cantos: leer de una foto. Correr: npm run test:e2e
import test from 'node:test';
import assert from 'node:assert/strict';
import { preparar, nuevo } from './comun.mjs';

preparar();

test('cantos: se juntan varias hojas de partitura, se reordenan y se quitan', async () => {
  const { ctx, abrir, errores } = await nuevo();
  const p = await abrir('/cantos?demo');
  // Tres "fotos" chiquitas (PNG de 1×1) con nombres distintos
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const foto = name => ({ name, mimeType: 'image/png', buffer: png });
  await p.click('#btnFoto');
  await p.click('#fotoDlg .foto-opcion[data-tipo="coro"]');
  await p.setInputFiles('#fotoInput', [foto('a.png'), foto('b.png')]);
  await p.setInputFiles('#fotoInput', [foto('c.png')]);
  assert.equal(await p.locator('#fotoHojas li').count(), 3);
  assert.equal((await p.textContent('#fotoLeer')).trim(), 'Leer las 3 hojas');
  const srcs = () => p.$$eval('#fotoHojas img', is => is.map(i => i.src));
  const antes = await srcs();
  await p.click('#fotoHojas li:nth-child(1) .acc button:last-child');            // mover la 1 después
  const despues = await srcs();
  assert.deepEqual(despues, [antes[1], antes[0], antes[2]]);
  await p.click('#fotoHojas li:nth-child(3) .acc button:nth-child(2)');           // quitar la 3
  assert.equal(await p.locator('#fotoHojas li').count(), 2);
  // El himnario solo admite 2 hojas
  await p.press('#fotoDlg', 'Escape');
  await p.click('#btnFoto');
  assert.equal(await p.locator('#fotoHojas li').count(), 0, 'al volver a abrir empieza sin hojas');
  await p.click('#fotoDlg .foto-opcion[data-tipo="himno"]');
  await p.setInputFiles('#fotoInput', [foto('a.png'), foto('b.png'), foto('c.png')]);
  assert.equal(await p.locator('#fotoHojas li').count(), 2);
  assert.ok(await p.locator('#fotoAgregar').isHidden(), 'ya no se pueden agregar más');
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('cantos: la foto del himnario con dos himnos deja escoger cuál pasar al editor', async () => {
  const { ctx, abrir, errores } = await nuevo();
  // El lector de verdad (OCR) es lento y baja cosas de internet: aquí se finge lo que leyó.
  await ctx.route(/\/js\/foto-canto\.js/, r => r.fulfill({ contentType: 'text/javascript', body: `
    export const MAX_HOJAS = { coro: 30, himno: 2 };
    export async function leerFotos() { return {
      numero: 142, titulo: 'Démosle gracias', secciones: [{ tipo: 'estrofa', lineas: ['Demosle gracjas a Jehová'] }],
      enBase: { kind: 'hymn', number: 142, title: 'Démosle Gracias', sections: [{ type: 'verse', label: 'Estrofa 1', lines: ['Démosle gracias a Jehová'] }] },
      otros: [{ numero: 143, titulo: '¿De pesar estás rodeado?', secciones: [{ tipo: 'coro', lineas: ['//Sigue orando//'] }] }] }; }` }));
  const p = await abrir('/cantos?demo');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await p.click('#btnFoto');
  await p.click('#fotoDlg .foto-opcion[data-tipo="himno"]');
  await p.setInputFiles('#fotoInput', [{ name: 'a.png', mimeType: 'image/png', buffer: png }]);
  await p.click('#fotoLeer');
  await p.waitForSelector('#fotoOtros:not([hidden])');
  const form = p.locator('#fotoPanel').locator('xpath=ancestor::form');
  assert.equal(await form.locator('[name=number]').inputValue(), '142');
  // Ya viene en el himnario base: se pone esa letra, y se puede regresar a lo que leyó la foto
  assert.match(await form.locator('[name=lyrics]').inputValue(), /Démosle gracias a Jehová/);
  assert.match(await p.textContent('#fotoBase'), /himnario base/);
  await p.click('#fotoBase button');
  assert.match(await form.locator('[name=lyrics]').inputValue(), /Demosle gracjas/);
  await p.click('#fotoBase button');
  assert.match(await form.locator('[name=lyrics]').inputValue(), /Démosle gracias a Jehová/);
  assert.equal(await p.locator('#fotoOtrosBtns .chip-btn').count(), 2);
  await p.click('#fotoOtrosBtns .chip-btn:nth-child(2)');
  assert.equal(await form.locator('[name=number]').inputValue(), '143');
  assert.equal(await form.locator('[name=title]').inputValue(), '¿De pesar estás rodeado?');
  assert.match(await form.locator('[name=lyrics]').inputValue(), /\[Coro\]\n\/\/Sigue orando/);
  assert.ok(await p.locator('#fotoBase').isHidden(), 'el 143 no está en la base de esta prueba');
  assert.ok(await p.locator('#fotoOtrosBtns .chip-btn:nth-child(2).activo').count());
  assert.deepEqual(errores, []);
  await ctx.close();
});
