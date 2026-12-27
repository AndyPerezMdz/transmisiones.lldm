// Pruebas de punta a punta: abren la app en modo demo con un navegador de verdad (Playwright)
// y revisan que lo importante funcione. Cuentas: perfil, papeles, equipo, modos, estilos y novedades. Correr: npm run test:e2e
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { preparar, nuevo, sala, buscarYPoner, BASE, VERSION, navegador } from './comun.mjs';

preparar();

test('Mi perfil: el nombre y la foto se ven en la barra de arriba', async () => {
  const { ctx, abrir, errores } = await nuevo();
  const p = await abrir('/perfil?demo');
  await p.waitForSelector('.nav-avatar');
  await p.fill('#nombre', 'Andrés Pérez'); await p.click('#guardarDatos');
  await p.waitForFunction(() => document.querySelector('.nav-avatar').textContent === 'A');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DwHwyBDCAGIYMBAJ1HCfcj/wZ+AAAAAElFTkSuQmCC', 'base64');
  await p.setInputFiles('#fotoArchivo', { name: 'f.png', mimeType: 'image/png', buffer: png });
  await p.waitForFunction(() => document.querySelector('.nav-avatar').classList.contains('con-foto'));
  assert.ok(await p.locator('#fotoQuitar').isVisible());
  // El tema elegido aquí se aplica al momento
  await p.click('#temaSel [data-tema="claro"]');
  assert.equal(await p.evaluate(() => document.documentElement.classList.contains('dark')), false);
  // En la cabina se queda el avatar a la vista (no se esconde en el menú)
  const cab = await abrir(sala());
  await cab.waitForSelector('.nav-der .nav-perfil .nav-avatar.con-foto');
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('papeles: Solo ver ve la cabina en vivo pero no pone nada; Diseño y Cantos se bloquean sin su papel', async () => {
  const { ctx, abrir, errores } = await nuevo();
  // Quien sí tiene Cabina pone un himno…
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  // …y quien está en Solo ver lo ve llegar, sin poder cambiarlo
  const ver = await abrir(sala('&papeles='));
  await ver.waitForSelector('#soloVerBar:not([hidden])');
  await buscarYPoner(cab, 'h1');
  await ver.waitForFunction(() => /Himno 1/.test(document.querySelector('#onairLabel').textContent));
  assert.equal(await ver.evaluate(() => getComputedStyle(document.querySelector('.controles')).pointerEvents), 'none');
  await ver.keyboard.press('Escape');
  await ver.evaluate(() => document.querySelector('#btnClear').click()); // aunque lo intente por debajo, no quita nada
  await ver.waitForTimeout(400);
  assert.match(await ver.textContent('#onairLabel'), /Himno 1/);
  // Diseño sin su papel: solo mirar
  const dis = await abrir('/diseno?sala=demo&demo&papeles=cabina');
  await dis.waitForSelector('#turnoBar:not([hidden])');
  assert.match(await dis.textContent('#turnoTxt'), /papel Diseño/);
  // Cantos sin su papel: se leen, no se editan
  const can = await abrir('/cantos?demo&papeles=cabina');
  await can.waitForFunction(() => document.body.classList.contains('cantos-solo-ver'));
  assert.equal(await can.locator('#btnNew').isVisible(), false);
  // Con el papel sí
  const can2 = await abrir('/cantos?demo&papeles=cantos');
  await can2.waitForSelector('#btnNew');
  assert.ok(await can2.locator('#btnNew').isVisible());
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('Equipo: se eligen los papeles de cada quien y se ve la bitácora', async () => {
  const { ctx, abrir, errores } = await nuevo();
  const p = await abrir('/equipo?demo');
  await p.waitForSelector('.editor-papeles');
  await p.locator('.editor-papeles .papel').first().click(); // quita Cabina → Solo ver
  await p.waitForSelector('.papeles.solo-ver');
  await p.selectOption('#inviteForm select[name=role]', 'admin');
  assert.equal(await p.locator('#invPapeles').isVisible(), false);
  await p.click('#subtabs [data-sub="bitacora"]');
  await p.waitForSelector('#bitacoraBox:not([hidden]) #bitLista li');
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('modo Sencillo y Completo: se pregunta la primera vez y cada página enseña lo suyo', async () => {
  const { ctx, abrir, errores } = await nuevo(undefined, { elegido: false });
  const cab = await abrir(sala());
  await cab.waitForSelector('dialog.dialogo-modo[open]');
  await cab.click('dialog.dialogo-modo button[value=sencillo]');
  await cab.waitForFunction(() => document.documentElement.classList.contains('modo-sencillo'));
  // Sencillo: sin orden del culto, sin Libre ni Mensaje
  assert.equal(await cab.isVisible('#orden'), false);
  assert.equal(await cab.isVisible('.tab[data-tab="mensaje"]'), false);
  assert.equal(await cab.isVisible('.tab[data-tab="buscar"]'), true);
  // Se cambia desde el menú ⋯ y aparece todo, sin recargar
  await cab.click('.nav-menu .menu-boton'); await cab.click('.nav-modo');
  await cab.waitForFunction(() => document.documentElement.classList.contains('modo-completo'));
  assert.equal(await cab.isVisible('#orden'), true);
  assert.equal(await cab.isVisible('.tab[data-tab="mensaje"]'), true);
  // No vuelve a preguntar; y otra página toma el mismo modo (Equipo: en Sencillo solo Personas)
  await cab.click('.nav-menu .menu-boton'); await cab.click('.nav-modo');
  const eq = await abrir('/equipo?demo');
  await eq.waitForTimeout(1000);
  assert.equal(await eq.locator('dialog.dialogo-modo[open]').count(), 0);
  assert.equal(await eq.isVisible('#subtabs'), false);
  assert.ok(await eq.isVisible('.como-se-usa'));
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('estilo del sistema: se elige en Mi perfil, pone su tema y se queda en todas las páginas', async t => {
  const { ctx, abrir, errores } = await nuevo();
  t.after(() => ctx.close().catch(() => {}));
  const p = await abrir('/perfil?demo');
  await p.waitForSelector('#estiloSel .estilo-op');
  assert.equal(await p.locator('#estiloSel .estilo-op').count(), 4);
  assert.equal(await p.getAttribute('#estiloSel [data-estilo="actual"]', 'aria-checked'), 'true');
  await p.click('#estiloSel [data-estilo="atril"]');
  assert.equal(await p.evaluate(() => document.documentElement.dataset.estilo), 'atril');
  assert.equal(await p.evaluate(() => document.documentElement.classList.contains('dark')), false, 'Atril se pone en claro');
  // En otra página ya sale desde que carga (sin parpadeo), y la transmisión no cambia.
  const cab = await abrir(sala());
  assert.equal(await cab.evaluate(() => document.documentElement.dataset.estilo), 'atril');
  const ov = await abrir('/overlay?sala=demo&demo');
  assert.equal(await ov.evaluate(() => document.documentElement.dataset.estilo), undefined);
  // Regresar al actual.
  await p.click('#estiloSel [data-estilo="actual"]');
  assert.equal(await p.evaluate(() => document.documentElement.dataset.estilo), undefined);
  assert.deepEqual(errores, []);
});

test('novedades: quien ya usaba la app ve lo nuevo una vez; cada ventana enlaza a su parte del manual', async t => {
  const { ctx, abrir, errores } = await nuevo(undefined, { novedades: '1.7.0' });
  t.after(() => ctx.close().catch(() => {}));
  const p = await abrir('/?demo');
  await p.waitForSelector('dialog.novedades[open]', { timeout: 8000 });
  const txt = await p.innerText('dialog.novedades');
  assert.match(txt, new RegExp('versión ' + VERSION.replace(/\./g, '\\.')));
  assert.match(txt, /Revisar el sistema y simulacro/);
  assert.match(txt, /Conexión directa con OBS/);
  assert.doesNotMatch(txt, /Modo Sencillo y modo Completo/, 'lo que ya había visto (1.7.0) no se repite');
  // El enlace al manual va a su página.
  await p.waitForFunction(() => /#page=\d+/.test(document.querySelector('dialog.novedades .manual-link')?.href || ''));
  await p.click('dialog.novedades .btn-primario');
  await p.waitForFunction(v => localStorage.getItem('cabina-novedades-vista') === v, VERSION);
  await p.reload(); await p.waitForTimeout(3500);
  assert.equal(await p.locator('dialog.novedades[open]').count(), 0, 'no vuelve a salir');
  // La versión, arriba a la derecha de Salas; en el menú solo dice "Novedades" (una vez).
  assert.equal(await p.textContent('#versionApp'), 'Versión ' + VERSION);
  await p.click('.nav-menu .menu-boton');
  assert.equal((await p.innerText('.nav-novedades')).trim(), 'Novedades');
  await p.click('.nav-novedades');
  assert.match(await p.textContent('dialog.novedades[open]'), /Modo Sencillo y modo Completo/);
  // Una ventana de la cabina lleva a su sección del manual (y el PDF viene dentro de la app).
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  await cab.click('.nav-menu .menu-boton'); await cab.click('#abrirRevision');
  await cab.waitForFunction(() => /#page=\d+/.test(document.querySelector('#revisionDlg .manual-link')?.href || ''));
  const href = await cab.getAttribute('#revisionDlg .manual-link', 'href');
  const paginas = JSON.parse(await readFile(new URL('../../public/manual/paginas.json', import.meta.url), 'utf8'));
  assert.ok(href.endsWith('#page=' + paginas['Revisar el sistema (entre semana)']), href);
  assert.equal((await fetch(BASE + '/manual/manual-cabina-en-vivo.pdf', { method: 'HEAD' })).status, 200);
  // Quien entra por primera vez no la ve (para él todo es nuevo).
  const nuevo2 = await navegador().newContext();
  const q = await nuevo2.newPage(); await q.goto(BASE + '/?demo'); await q.waitForTimeout(3000);
  assert.equal(await q.locator('dialog.novedades[open]').count(), 0);
  await nuevo2.close();
  assert.deepEqual(errores, []);
});
