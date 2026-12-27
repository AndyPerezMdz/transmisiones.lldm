// Pruebas de punta a punta: abren la app en modo demo con un navegador de verdad (Playwright)
// y revisan que lo importante funcione. Cámaras: acomodos, OBS y el puente cifrado. Correr: npm run test:e2e
import test from 'node:test';
import assert from 'node:assert/strict';
import { preparar, nuevo, sala } from './comun.mjs';

preparar();

test('cámaras: se arma un acomodo, la cabina lo elige y OBS acomoda las cámaras (con marco, guía, probar y copiar)', async () => {
  const { obsFalso } = await import('./obs-falso.mjs');
  const obs = obsFalso({ puerto: 4467, clave: 'secreto' });
  try {
    const { ctx, abrir, errores } = await nuevo(undefined, { completo: false });
    const fuente = await abrir('/overlay?sala=demo&demo&capa=camaras&clave=secreto&puerto=4467');
    const graficos = await abrir('/overlay?sala=demo&demo');
    const ed = await abrir('/camaras?sala=demo&demo');
    // Arranca en "Paso a paso"; en Experto, sin acomodos, ofrece las plantillas base
    await ed.waitForSelector('#pPasos:not([hidden])');
    await ed.click('#modoCam [data-modo=experto]');
    await ed.waitForFunction(() => !document.querySelector('#nuevoAcomodo').disabled);
    await ed.waitForTimeout(300);
    if (!(await ed.$('#plantillasDlg[open]'))) await ed.click('#nuevoAcomodo');
    await ed.waitForSelector('#plantillasDlg[open] .plantilla');
    await ed.locator('.plantilla', { hasText: 'Lado a lado con marco' }).click();
    assert.equal(await ed.locator('#ranuras .ranura').count(), 2);
    // Sin la contraseña, la página no puede preguntarle nada a OBS (todo va cifrado con ella)
    await ed.click('#menuCam >> text=Cámaras de OBS');
    await ed.click('#traerNombres');
    await ed.waitForFunction(() => /contraseña de OBS/.test(document.querySelector('#nombresMsg').textContent));
    await ed.click('#menuCam >> text=Conexión y guía');
    await ed.fill('#clave', 'otra');
    await ed.click('#revisar');
    await ed.waitForFunction(() => /no contestó con esa contraseña/.test(document.querySelector('#estadoObs').textContent), null, { timeout: 9000 });
    await ed.fill('#clave', 'secreto');
    await ed.click('#menuCam >> text=Cámaras de OBS');
    const enObs = ed.locator('#fuentes input[list=nombresObs]');
    await enObs.nth(0).fill('Iriun 1'); await enObs.nth(1).fill('Iriun 2');
    // La fuente "Cámaras" contesta qué hay en OBS
    await ed.click('#traerNombres');
    await ed.waitForFunction(() => /Iriun 1, Iriun 2/.test(document.querySelector('#nombresMsg').textContent));
    // Las de otras escenas también salen (sin las de audio), con el aviso de que tienen que estar en la misma escena
    assert.match(await ed.textContent('#nombresMsg'), /otras escenas: Cámara del coro\./);
    assert.ok(await ed.locator('#nombresObs option[value="Cámara del coro"]').count());
    assert.equal(await ed.locator('#nombresObs option[value="Mic/Aux"]').count(), 0);
    await ed.click('#menuCam >> text=Conexión y guía');
    await ed.fill('#clave', 'secreto');
    assert.match(await ed.inputValue('#urlCamaras'), /capa=camaras.*clave=secreto/);
    await ed.click('#revisar');
    await ed.waitForFunction(() => /Conectado a OBS.*Culto/.test(document.querySelector('#estadoObs').textContent));
    await ed.click('#btnSave');
    await ed.waitForFunction(() => document.querySelector('#btnSave').disabled);

    // La cabina tiene su botón; al elegirlo, OBS mueve y prende las cámaras
    const cab = await abrir(sala());
    await cab.waitForSelector('#camFila:not([hidden]) #camBotones [data-acomodo]');
    assert.equal(await cab.getAttribute('#camBotones button:has-text("Sin marco")', 'aria-checked'), 'true', 'sin elegir nada: sin marco');
    await cab.click('#camBotones [data-acomodo]');
    const it = n => obs.items.find(i => i.sourceName === n);
    await cab.waitForFunction(() => document.querySelector('#camBotones [data-acomodo]').getAttribute('aria-checked') === 'true');
    // En la página de Cámaras, cada caja enseña su cámara de verdad (la imagen que manda OBS)
    await ed.click('#menuCam >> text=Lado a lado con marco');
    await ed.waitForFunction(() => document.querySelectorAll('.cam-ejemplo.en-vivo').length === 2, null, { timeout: 8000 });
    assert.match(await ed.locator('.cam-ejemplo').first().evaluate(n => n.style.backgroundImage), /data:image\/png/);
    for (let i = 0; i < 40 && !(it('Iriun 2').sceneItemEnabled && it('Iriun 2').t.positionX === 980 && it('Iriun 1').t.positionX === 60); i++) await cab.waitForTimeout(100);
    assert.deepEqual([it('Iriun 1').t.positionX, it('Iriun 1').t.positionY, it('Iriun 1').t.boundsWidth, it('Iriun 1').t.boundsHeight], [60, 292, 880, 495]);
    assert.equal(it('Iriun 1').t.cropLeft, 0, 'una cámara 16:9 en una ranura 16:9 no se recorta');
    assert.equal(it('Iriun 2').sceneItemEnabled, true, 'la cámara que estaba apagada se prende');
    assert.equal(it('Iriun 2').t.positionX, 980);
    assert.equal(it('Gráficos').t.boundsWidth, undefined, 'lo que no es cámara no se toca');
    // El marco sale en los gráficos de siempre
    await graficos.waitForFunction(() => document.querySelectorAll('.cam-marco .cam-linea').length === 2);

    // Probar en OBS (sin guardar): una sola cámara con acercamiento
    await ed.click('#menuCam >> text=Lado a lado con marco');
    await ed.locator('#ranuras .ranura').nth(1).getByRole('button', { name: 'Quitar' }).click();
    await ed.locator('#ranuras .ranura').first().getByRole('button', { name: 'Pantalla completa' }).click();
    const zoom = ed.locator('#ranuras .ranura').first().locator('input[type=range]').first();
    await zoom.fill('2'); await zoom.dispatchEvent('input');
    await ed.click('#probar');
    for (let i = 0; i < 40 && (it('Iriun 2').sceneItemEnabled || it('Iriun 1').t.boundsWidth !== 1920); i++) await ed.waitForTimeout(100);
    assert.equal(it('Iriun 2').sceneItemEnabled, false, 'la que no está en el acomodo se apaga');
    assert.deepEqual([it('Iriun 1').t.boundsWidth, it('Iriun 1').t.cropLeft, it('Iriun 1').t.cropRight], [1920, 320, 320]);
    // La prueba se queda en la transmisión: la cabina lo dice, y con "Sin marco" se quita el marco (sin mover cámaras).
    await cab.waitForFunction(() => [...document.querySelectorAll('#camBotones button')].some(b => b.textContent === 'Prueba de Diseño' && b.getAttribute('aria-checked') === 'true'), null, { timeout: 8000 });
    assert.equal(await ed.isVisible('#quitarPrueba'), true);
    const antes = JSON.stringify(it('Iriun 1').t);
    await cab.click('#camBotones button:has-text("Sin marco")');
    await graficos.waitForFunction(() => !document.querySelector('.cam-marco .cam-linea'), null, { timeout: 8000 });
    await cab.waitForTimeout(800);
    assert.equal(JSON.stringify(it('Iriun 1').t), antes, 'Sin marco no mueve las cámaras');
    assert.equal(await cab.locator('#camBotones button:has-text("Prueba de Diseño")').count(), 0);

    // Copiar de como está en OBS
    await ed.click('#leerObs');
    await ed.waitForSelector('dialog[open]');
    assert.match(await ed.textContent('dialog[open]'), /1 cámara en “Culto”/);
    await ed.click('dialog[open] button[value=ok]');
    assert.equal(await ed.inputValue('#ranuras .ranura >> nth=0 >> input[type=number] >> nth=2'), '1920');

    // Guía de encuadre: una caja por cámara del acomodo
    const guia = await abrir('/overlay?sala=demo&demo&guia=1');
    await guia.waitForFunction(() => document.querySelectorAll('.guia-ranura').length >= 1);
    assert.ok(await guia.locator('.guia-seguro').count());
    assert.deepEqual(errores, []);
    await fuente.close(); await ctx.close();
  } finally { await obs.cerrar(); }
});

test('puente con OBS: una orden grabada no se puede volver a mandar, ni con otra contraseña', async () => {
  const { obsFalso } = await import('./obs-falso.mjs');
  const obs = obsFalso({ puerto: 4473, clave: 'secreto' });
  try {
    const { ctx, abrir, errores } = await nuevo();
    await abrir('/overlay?sala=demo&demo&capa=camaras&clave=secreto&puerto=4473');
    const p = await abrir('/privacidad?demo');
    const r = await p.evaluate(async () => {
      const { preguntar } = await import('/js/obs-puente.js');
      // Se graba todo lo que pasa por el canal (como lo haría alguien escuchando)
      const espia = new BroadcastChannel('obs-cmd-demo'), visto = [];
      espia.onmessage = e => visto.push(e.data);
      const dormir = ms => new Promise(r => setTimeout(r, ms));
      for (let i = 0; i < 30; i++) { try { await preguntar('demo', 'hola', {}, { ms: 1000 }); break; } catch { await dormir(300); } }
      const bien = await preguntar('demo', 'obs', { req: 'GetStreamStatus' }, { clave: 'secreto', ms: 5000 });
      let mala = '';
      try { await preguntar('demo', 'obs', { req: 'GetStreamStatus' }, { clave: 'otra', ms: 1500 }); } catch (e) { mala = e.message; }
      // Se vuelve a mandar la orden que sí funcionó, tal cual
      const orden = visto.find(m => m.evento === 'pregunta' && m.m?.sobre);
      const antes = visto.length;
      espia.postMessage(orden);
      await dormir(1500);
      const contestaron = visto.slice(antes).filter(m => m.evento === 'respuesta' && m.m?.id === orden.m.id).length;
      return { bien, mala, contestaron, sinReto: !!orden && !('reto' in orden.m) };
    });
    assert.equal(typeof r.bien?.outputActive, 'boolean', 'con la contraseña buena sí contesta');
    assert.match(r.mala, /contraseña/);
    assert.equal(r.contestaron, 0, 'la orden repetida no se obedece');
    assert.ok(r.sinReto, 'el reto va adentro del sobre cifrado');
    assert.deepEqual(errores, []);
    await ctx.close();
  } finally { obs.cerrar(); }
});

test('cámaras paso a paso: conectar, elegir cámaras y acomodos, guardar, y la cabina tiene los botones', async () => {
  const { obsFalso } = await import('./obs-falso.mjs');
  const obs = obsFalso({ puerto: 4468, clave: 'secreto' });
  try {
    const { ctx, abrir, errores } = await nuevo(undefined, { completo: false });
    await abrir('/overlay?sala=demo&demo&capa=camaras&clave=secreto&puerto=4468');
    const ed = await abrir('/camaras?sala=demo&demo');
    await ed.waitForSelector('#pPasos:not([hidden]) #pasoCuerpo input[type=password]');
    // 1. Conectar
    await ed.fill('#pasoCuerpo input[type=password]', 'secreto');
    await ed.click('#pasoCuerpo >> text=Revisar que funcione');
    await ed.waitForFunction(() => /Listo/.test(document.querySelector('#pEstado').textContent));
    // 2. Las cámaras: se proponen las que parecen cámara; la de otra escena trae aviso
    await ed.click('#pasoSigue');
    await ed.waitForSelector('.cam-opcion');
    const marcadas = await ed.$$eval('.cam-opcion.marcada b', bs => bs.map(b => b.textContent));
    assert.deepEqual(marcadas, ['Iriun 1', 'Iriun 2', 'Cámara del coro']);
    assert.match(await ed.textContent('#avisoEscena'), /Agregar existente/);
    await ed.locator('.cam-opcion', { hasText: 'Cámara del coro' }).locator('input[type=checkbox]').uncheck();
    await ed.locator('.cam-opcion', { hasText: 'Iriun 1' }).locator('input.campo').fill('Púlpito');
    // 3. Cómo se ven (solo las que caben con 2 cámaras)
    await ed.click('#pasoSigue');
    assert.equal(await ed.locator('.plantilla', { hasText: 'Cuatro cuadros' }).count(), 0);
    await ed.locator('.plantilla', { hasText: 'Lado a lado con marco' }).click();
    await ed.locator('.plantilla', { hasText: 'Una cámara' }).click();
    // 4. Ajustar y 5. Guardar
    await ed.click('#pasoSigue');
    await ed.waitForSelector('#pasoCuerpo >> text=Probar en OBS');
    await ed.click('#pasoSigue');
    await ed.click('#pasoCuerpo button:has-text("Guardar")');
    await ed.waitForSelector('#pasoCuerpo .paso-caja:not([hidden]) >> text=Ir a la cabina');
    const cab = await abrir(sala());
    await cab.waitForSelector('#camFila:not([hidden])');
    assert.deepEqual(await cab.$$eval('#camBotones button', bs => bs.map(b => b.textContent)), ['Sin marco', 'Lado a lado con marco', 'Una cámara']);
    await cab.click('#camBotones button:has-text("Una cámara")');
    const it = n => obs.items.find(i => i.sourceName === n);
    for (let i = 0; i < 40 && it('Iriun 1').t.boundsWidth !== 1920; i++) await cab.waitForTimeout(100);
    assert.equal(it('Iriun 1').t.boundsWidth, 1920);
    assert.deepEqual(errores, []);
    await ctx.close();
  } finally { await obs.cerrar(); }
});
