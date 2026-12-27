// Pruebas de punta a punta: abren la app en modo demo con un navegador de verdad (Playwright)
// y revisan que lo importante funcione. Transmisión de YouTube. Correr: npm run test:e2e
import test from 'node:test';
import assert from 'node:assert/strict';
import { preparar, nuevo, sala } from './comun.mjs';

preparar();

test('transmisión de YouTube: entrar, programar, poner la clave en OBS, mandar señal, empezar y terminar', { timeout: 60000 }, async t => {
  const { obsFalso } = await import('./obs-falso.mjs');
  const obs = obsFalso({ puerto: 4473, clave: 'secreta' });
  t.after(() => obs.cerrar());
  const { ctx, abrir, errores } = await nuevo();
  t.after(() => ctx.close().catch(() => {}));
  await ctx.addInitScript(() => localStorage.setItem('cabina-obs-directo:demo', JSON.stringify({ on: false, donde: 'aqui', puerto: 4473, clave: '' })));
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  await cab.click('.nav-menu .menu-boton');
  assert.match(await cab.getAttribute('#irTransmision', 'href'), /\/transmision\?sala=demo/);
  const p = await abrir('/transmision?sala=demo&demo');
  await p.click('#txEntrar');
  await p.waitForSelector('#txCanal:not([hidden])');
  assert.match(await p.textContent('#txCanalNombre'), /Canal de prueba/);
  // Sin en vivos: se abre el formulario con la plantilla y la próxima hora.
  assert.equal(await p.evaluate(() => document.querySelector('#txNuevoBox').open), true);
  assert.match(await p.inputValue('#txForm [name=titulo]'), /^Culto · /);
  await p.fill('#txForm [name=titulo]', 'Culto dominical');
  await p.click('#txForm [type=submit]');
  await p.waitForSelector('#txLista li.sel', { state: 'attached' });
  assert.match(await p.textContent('#txLista li.sel'), /Culto dominical/);
  assert.equal(await p.textContent('#txSelTitulo'), 'Culto dominical');
  assert.equal(await p.getAttribute('#txPaso2', 'data-ok'), '1');
  // OBS: la contraseña se escribe aquí (se guarda solo en esta computadora) y se configura la clave.
  await p.waitForFunction(() => document.querySelector('#txPaso3').dataset.ok === '0', null, { timeout: 10000 }); // sin contraseña, OBS no contesta
  if (!(await p.isVisible('#txClaveObs'))) await p.click('#txPaso3 summary');
  await p.fill('#txClaveObs', 'secreta'); await p.dispatchEvent('#txClaveObs', 'change');
  await p.click('#txConfigurar');
  await p.waitForFunction(() => /Listo: OBS ya manda a YouTube/.test(document.querySelector('#txObsMsg').textContent), null, { timeout: 10000 });
  assert.equal(obs.servicio.streamServiceSettings.key, 'demo-abcd-1234');
  assert.match(obs.servicio.streamServiceSettings.server, /^rtmps:\/\/a\.rtmps\.youtube\.com/);
  assert.equal(await p.getAttribute('#txPaso3', 'data-ok'), '1');
  // El día del culto: sin señal no se puede empezar.
  assert.equal(await p.isDisabled('#txEmpezar'), true);
  await p.click('#txSenal');
  await p.waitForFunction(() => /recibe la señal/.test(document.querySelector('#txEstado').textContent), null, { timeout: 10000 });
  assert.equal(obs.transmite, true);
  await p.click('#txEmpezar'); await p.click('dialog[open] button[value=ok]');
  await p.waitForFunction(() => /EN VIVO/.test(document.querySelector('#txEstado').textContent), null, { timeout: 8000 });
  // La cabina ve que está EN VIVO (junto al semáforo), y el en vivo termina solo al detener OBS.
  await cab.waitForFunction(() => /^EN VIVO \d/.test(document.querySelector('#ytChip:not([hidden])')?.textContent || ''), null, { timeout: 12000 });
  assert.match(await p.textContent('#txSelChips'), /Termina solo al detener OBS/);
  await p.click('#txTerminar'); await p.click('dialog[open] button[value=ok]');
  await p.waitForFunction(() => /Terminó/.test(document.querySelector('#txEstado').textContent), null, { timeout: 8000 });
  assert.equal(obs.transmite, false, 'al terminar, OBS deja de mandar');
  // Salir de YouTube: se olvida el permiso y vuelve a pedir entrar.
  await p.click('#txSalir');
  await p.waitForSelector('#txSinCuenta:not([hidden])');
  assert.equal(await p.isHidden('#txTablero'), true);
  assert.deepEqual(errores, []);
});
