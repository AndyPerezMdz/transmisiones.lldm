// Pruebas de punta a punta: abren la app en modo demo con un navegador de verdad (Playwright)
// y revisan que lo importante funcione. La cabina: poner cosas al aire, voz, letreros, tema, orden, sin internet y revisión. Correr: npm run test:e2e
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { preparar, nuevo, sala, escribeTema, modoTema, descargarRegistro, buscarYPoner, letrerosEnObs, BASE, navegador, devices } from './comun.mjs';

preparar();

test('poner un himno lo manda al aire y al overlay de OBS', async () => {
  const { ctx, abrir, errores } = await nuevo();
  const ov = await abrir('/overlay?sala=demo&demo');
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  await buscarYPoner(cab, 'h1');
  await assert.doesNotReject(cab.waitForFunction(() => document.querySelector('#onairLabel').textContent.startsWith('Himno 1')));
  await ov.waitForFunction(() => document.querySelector('.lt.on .lt-card'));
  const enObs = (await letrerosEnObs(ov)).join(' ');
  assert.match(enObs, /Himno/);
  assert.match(enObs, /Canto de prueba/);
  assert.doesNotMatch(enObs, /Himno\s*\d/, 'el número del himno no debe salir en la transmisión: ' + enObs);
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('la voz sugiere la cita y el botón la pone', async () => {
  const { ctx, abrir, errores } = await nuevo();
  const cab = await abrir(sala());
  await cab.waitForFunction(() => document.querySelector('#suggestions') && window.simularVoz);
  await cab.waitForTimeout(1500); // que cargue la Biblia
  await cab.evaluate(() => window.simularVoz('abramos en Filipenses cuatro ocho nueve'));
  await cab.waitForSelector('#suggestions li');
  assert.match(await cab.locator('#suggestions li .label').first().textContent(), /Filipenses 4:8-9/);
  await cab.locator('#suggestions li .btn-primario').first().click();
  await cab.waitForFunction(() => document.querySelector('#onairLabel').textContent.includes('Filipenses'));
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('lo que dice el expositor: de arriba hacia abajo, y si subes a leer no te jala', async () => {
  const { ctx, abrir, errores } = await nuevo();
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  await cab.waitForTimeout(1200);
  assert.ok(await cab.locator('#dicho').isHidden(), 'sin voz no ocupa lugar');
  for (let i = 1; i <= 40; i++) await cab.evaluate(n => window.simularVoz(`frase número ${n} de la predicación de hoy`), i);
  await cab.waitForSelector('#dicho:not([hidden])');
  const textos = await cab.$$eval('#transcript p:not(.interim)', ps => ps.map(p => p.textContent.trim()));
  assert.match(textos[0], /frase número 1 /); assert.match(textos.at(-1), /frase número 40 /);
  // Está en lo último
  assert.ok(await cab.$eval('#transcript', t => t.scrollHeight - t.scrollTop - t.clientHeight < 40));
  // Sube a leer; llega otra frase y no lo mueve: sale "Ir a lo último"
  await cab.$eval('#transcript', t => { t.scrollTop = 0; });
  await cab.evaluate(() => window.simularVoz('una frase nueva'));
  assert.equal(await cab.$eval('#transcript', t => t.scrollTop), 0);
  await cab.waitForSelector('#dichoAbajo:not([hidden])');
  await cab.click('#dichoAbajo');
  await cab.waitForFunction(() => { const t = document.querySelector('#transcript'); return t.scrollHeight - t.scrollTop - t.clientHeight < 40; });
  // Ocupa el espacio que sobra del panel (no una tirita)
  const alto = await cab.$eval('#transcript', t => t.clientHeight);
  assert.ok(alto > 250, 'lo que dice debería usar el espacio del panel: ' + alto);
  await cab.screenshot({ path: '/tmp/dicho.png' });
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('video de YouTube: con el código de inserción sale en OBS (con sonido) y en las TVs (sin sonido); a una hora espera', async () => {
  const { ctx, abrir, errores } = await nuevo();
  // YouTube no se carga de verdad en las pruebas: se contesta una página vacía
  await ctx.route(/youtube\.com\/embed\//, r => r.fulfill({ contentType: 'text/html', body: '<body style="background:#123">video</body>' }));
  const ov = await abrir('/overlay?sala=demo&demo');
  const tv = await abrir('/pantalla?sala=demo&demo');
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  await cab.click('.tab[data-tab="video"]');
  await cab.fill('#vidEnlace', '<iframe width="834" height="469" src="https://www.youtube.com/embed/_uEc-zIs1Ik" title="[América Central] Mensaje Especial" frameborder="0" allowfullscreen></iframe>');
  assert.equal(await cab.isDisabled('#btnVideo'), false);
  await cab.click('#btnVideo');
  await ov.waitForSelector('.capa-video.on iframe');
  const srcObs = await ov.getAttribute('.capa-video iframe', 'src');
  assert.match(srcObs, /embed\/_uEc-zIs1Ik\?autoplay=1/); assert.doesNotMatch(srcObs, /mute=1/);
  await tv.waitForSelector('.capa-video.on iframe');
  assert.match(await tv.getAttribute('.capa-video iframe', 'src'), /mute=1/);
  assert.match(await cab.textContent('#letrerosActivos'), /Video: \[América Central\] Mensaje Especial/);
  // Quitar todo también quita el video
  await cab.click('#btnClear');
  await ov.waitForSelector('.capa-video.on', { state: 'detached' }).catch(() => {});
  await ov.waitForFunction(() => !document.querySelector('.capa-video.on'));
  // A una hora: queda listo y no sale todavía
  await cab.fill('#vidEnlace', 'https://youtu.be/_uEc-zIs1Ik');
  await cab.click('#vidCuando [data-cuando="hora"]');
  const en5 = await cab.evaluate(() => { const d = new Date(Date.now() + 5 * 60000); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); });
  await cab.fill('#vidHora', en5);
  assert.match(await cab.textContent('#btnVideo'), /Dejarlo listo/);
  await cab.click('#btnVideo');
  await cab.waitForFunction(() => /empieza a las/.test(document.querySelector('#vidAireTxt').textContent));
  await ov.waitForTimeout(1500);
  assert.equal(await ov.locator('.capa-video.on').count(), 0, 'todavía no es hora');
  await cab.click('#vidQuitar');
  await cab.waitForSelector('#vidAire', { state: 'hidden' });
  // Lo que no es de YouTube no se acepta
  await cab.fill('#vidEnlace', 'https://evil.com/embed/_uEc-zIs1Ik');
  assert.equal(await cab.isDisabled('#btnVideo'), true);
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('separar el video: abre la vista en otra ventana (la de OBS si está en OBS en vivo)', async () => {
  const { ctx, abrir, errores } = await nuevo();
  await ctx.route(/vdo\.ninja/, r => r.fulfill({ contentType: 'text/html', body: '<body>obs</body>' }));
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  let [w] = await Promise.all([cab.waitForEvent('popup'), cab.click('#btnSeparar')]);
  assert.match(w.url(), /\/overlay\?sala=demo/); await w.close();
  await cab.click('[data-vista="obs"]');
  [w] = await Promise.all([cab.waitForEvent('popup'), cab.click('#btnSeparar')]);
  assert.match(w.url(), /vdo\.ninja\/\?view=cevdemo&cleanoutput$/);
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('varios letreros al aire a la vez (tema y letrero libre)', async () => {
  const { ctx, abrir } = await nuevo();
  const ov = await abrir('/overlay?sala=demo&demo');
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  await buscarYPoner(cab, 'h1');
  await escribeTema(cab, 'La fe que vence'); await modoTema(cab, 'tema');
  await cab.click('.tab[data-tab="aviso"]'); await cab.fill('#avText', 'Santa Cena'); await cab.click('#btnAviso');
  await ov.waitForFunction(() => document.querySelectorAll('.lt.on .lt-card').length >= 3);
  const todo = (await letrerosEnObs(ov)).join(' | ');
  for (const t of ['Canto de prueba', 'La fe que vence', 'Santa Cena']) assert.ok(todo.includes(t), t + ' no salió: ' + todo);
  await ctx.close();
});

test('dos cabinas a la vez: cada una ve lo que pone la otra y ninguna regresa lo que la otra quitó', async () => {
  const { ctx, abrir, errores } = await nuevo();
  const ov = await abrir('/overlay?sala=demo&demo');
  const a = await abrir(sala()), b = await abrir(sala());
  await a.waitForFunction(() => window.simularVoz); await b.waitForFunction(() => window.simularVoz);
  await buscarYPoner(a, 'h1');
  // La otra cabina ya ve el himno que puso la primera
  await b.waitForFunction(() => document.querySelector('#onairLabel').textContent.startsWith('Himno 1'));
  // Y si pone un aviso, el himno sigue al aire
  await b.click('.tab[data-tab="aviso"]'); await b.fill('#avText', 'Santa Cena'); await b.click('#btnAviso');
  await ov.waitForFunction(() => document.querySelectorAll('.lt.on .lt-card').length >= 2);
  const todo = (await letrerosEnObs(ov)).join(' | ');
  assert.ok(todo.includes('Canto de prueba') && todo.includes('Santa Cena'), todo);
  await a.waitForFunction(() => document.body.innerText.includes('Santa Cena'));
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('el modo práctica no manda nada a OBS', async () => {
  const { ctx, abrir } = await nuevo();
  const ov = await abrir('/overlay?sala=demo&demo');
  const cab = await abrir(sala('&practica=1'));
  await cab.waitForFunction(() => window.simularVoz);
  assert.ok(await cab.locator('#practicaBar').isVisible());
  await buscarYPoner(cab, 'c1');
  await cab.waitForFunction(() => document.querySelector('#onairLabel').textContent.startsWith('Coro'));
  await ov.waitForTimeout(1200);
  assert.deepEqual(await letrerosEnObs(ov), []);
  await ctx.close();
});

test('el semáforo ve a OBS y el registro del culto se descarga', async () => {
  const { ctx, abrir } = await nuevo();
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  await abrir('/overlay?sala=demo&demo');
  await cab.waitForFunction(() => document.querySelector('#semaforo [data-s="obs"]').dataset.ok === 'si', null, { timeout: 8000 });
  await cab.waitForTimeout(1500);
  await cab.evaluate(() => window.simularVoz('cantemos el himno número uno'));
  await buscarYPoner(cab, 'h1');
  await cab.waitForTimeout(1000);
  const [descarga] = await descargarRegistro(cab);
  const texto = await readFile(await descarga.path(), 'utf8');
  assert.match(texto, /REGISTRO DEL CULTO/);
  assert.match(texto, /cantemos el himno número uno/);
  assert.match(texto, /Himno 1/);
  await ctx.close();
});

test('la cabina cabe en una laptop sin scroll de página', async () => {
  const { ctx, abrir, errores } = await nuevo({ width: 1366, height: 768 });
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  const [alto, ventana] = await cab.evaluate(() => [document.documentElement.scrollHeight, innerHeight]);
  assert.ok(alto <= ventana + 1, `la página mide ${alto} y la ventana ${ventana}`);
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('ninguna página truena ni se sale de lado en celular', async () => {
  const { ctx, abrir, errores } = await nuevo({ width: 390, height: 844 });
  for (const ruta of ['/?demo', sala(), '/diseno?sala=demo&demo', '/cantos?demo', '/equipo?demo', '/perfil?demo', '/oido?sala=demo&demo']) {
    const p = await abrir(ruta);
    await p.waitForTimeout(800);
    const deLado = await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    assert.equal(deLado, false, ruta + ' se sale de lado');
    await p.close();
  }
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('escribir fuera de un campo no pone nada al aire: va al buscador', async () => {
  const { ctx, abrir } = await nuevo();
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  await buscarYPoner(cab, 'h1');
  await cab.waitForFunction(() => document.querySelector('#onairLabel').textContent.startsWith('Himno 1'));
  await cab.evaluate(() => document.activeElement.blur());
  await cab.keyboard.type('Coro bueno');
  assert.equal(await cab.inputValue('#search'), 'Coro bueno');
  assert.match(await cab.locator('#onairLabel').textContent(), /^Himno 1/);
  assert.equal(await cab.evaluate(() => [...document.querySelectorAll('#letrerosActivos .usar')].map(x => x.textContent).join()), 'Himno: Canto de prueba');
  await ctx.close();
});

test('los letreros que se enciman se acomodan en escalera', async () => {
  const { ctx, abrir } = await nuevo();
  await ctx.addInitScript(() => {
    const L = { position: 'arriba-der', margin: { x: 70, y: 250 } };
    localStorage.setItem('cabina-diseno:demo', JSON.stringify({ letreros: { lectura: L, tema: L, aviso: L }, speaker: L }));
  });
  const ov = await abrir('/overlay?sala=demo&demo');
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  await buscarYPoner(cab, 'jn 3 16');
  await escribeTema(cab, 'La fe que vence'); await modoTema(cab, 'tema');
  await cab.click('.tab[data-tab="aviso"]'); await cab.fill('#avText', 'Santa Cena'); await cab.click('#btnAviso');
  await ov.waitForFunction(() => document.querySelectorAll('.lt.on .lt-card').length >= 3);
  await ov.waitForTimeout(1600);
  const cajas = await ov.evaluate(() => [...document.querySelectorAll('.lt.on .lt-card')].map(c => { const r = c.getBoundingClientRect(); return [r.top, r.bottom]; }).sort((a, b) => a[0] - b[0]));
  for (let i = 1; i < cajas.length; i++) assert.ok(cajas[i][0] >= cajas[i - 1][1], 'se enciman: ' + JSON.stringify(cajas));
  await ctx.close();
});

test('en el celular: escenario compacto, Escuchar plegado y aviso de usar el Oído', async () => {
  const ctx = await navegador().newContext({ ...devices['iPhone 13'] });
  await ctx.addInitScript(() => { try { localStorage.setItem('cabina-guia-vista', '1'); localStorage.setItem('cabina-modo-elegido', '1'); localStorage.setItem('cabina-experto', '{"on":true}'); } catch {} });
  const p = await ctx.newPage();
  const errores = []; p.on('pageerror', e => errores.push(e.message));
  await p.goto(BASE + sala());
  await p.waitForSelector('#search');
  assert.equal(await p.locator('#voicePanel .col-cuerpo').isVisible(), false, 'Escuchar debería empezar plegado');
  assert.equal(await p.locator('#btnMic').isVisible(), false, 'el botón Escuchar no se ofrece en el celular');
  await p.click('#vozPlegar');
  assert.ok(await p.locator('#vozCelular').isVisible(), 'falta el aviso de usar el Oído');
  await p.click('#vozCelularForzar');
  assert.ok(await p.locator('#btnMic').isVisible(), '"de todos modos" debería mostrar Escuchar');
  const [mon, tit] = await Promise.all(['.col-aire .monitor:not(.previo)', '.ahora-info'].map(s => p.locator(s).boundingBox()));
  assert.ok(Math.abs(mon.y - tit.y) < mon.height, 'el monitor debería ir junto al título');
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('mensaje en pantalla completa: formato de WhatsApp, partes y ocultar', async () => {
  const { ctx, abrir, errores } = await nuevo();
  const ov = await abrir('/overlay?sala=demo&demo');
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  await cab.click('.tab[data-tab="mensaje"]');
  await cab.fill('#msgTitulo', 'Saludo de Tabasco');
  const largo = 'Queridos hermanos, *los saludamos* con mucho amor desde Villahermosa. ' + 'Damos gracias a Dios por este día tan especial para la Iglesia. '.repeat(12);
  await cab.fill('#msgTexto', largo);
  assert.match(await cab.textContent('#msgInfo'), /Se verá en \d+ partes/);
  await cab.click('#btnMensaje');
  await ov.waitForFunction(() => document.querySelector('.capa-mensaje.on .slide.mensaje.on'));
  const capa = ov.locator('.capa-mensaje .slide.on');
  assert.match(await capa.locator('.head').textContent(), /Saludo de Tabasco/);
  assert.equal(await capa.locator('strong').first().textContent(), 'los saludamos');
  assert.match(await capa.locator('.foot').textContent(), /^1 de \d+$/);
  // Siguiente pasa a la parte 2
  await cab.click('#btnNext');
  await ov.waitForFunction(() => /^2 de/.test(document.querySelector('.capa-mensaje .slide.on .foot')?.textContent || ''));
  // Ocultar texto: se ve la cámara (la capa se va)
  await cab.click('#btnBlank');
  await ov.waitForFunction(() => !document.querySelector('.capa-mensaje.on'));
  // Un canto quita el mensaje
  await cab.click('#btnBlank');
  await buscarYPoner(cab, 'h1');
  await ov.waitForFunction(() => !document.querySelector('.capa-mensaje.on'));
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('en un celular angosto nada se sale de su caja (pestañas, Ajustes, Ver en grande)', async () => {
  const ctx = await navegador().newContext({ ...devices['iPhone SE'] });
  await ctx.addInitScript(() => { try { localStorage.setItem('cabina-guia-vista', '1'); localStorage.setItem('cabina-voz-plegada', '0');
    localStorage.setItem('cabina-modo-elegido', '1'); localStorage.setItem('cabina-experto', '{"on":true}'); } catch {} });
  const p = await ctx.newPage();
  await p.goto(BASE + sala());
  await p.waitForFunction(() => window.simularVoz);
  const salidos = () => p.evaluate(() => {
    const recorta = el => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) if (/(hidden|auto|scroll|clip)/.test(getComputedStyle(a).overflowX)) return a; return null; };
    return [...document.querySelectorAll('button, a.btn, label.btn, input, select, textarea')].filter(el => {
      const r = el.getBoundingClientRect();
      if (!r.width || el.closest('[hidden], .desliza, .partes, .monitor')) return false;
      const c = recorta(el)?.getBoundingClientRect() || { left: 0, right: innerWidth };
      return r.right > Math.min(c.right, innerWidth) + 1.5 || r.left < Math.max(c.left, 0) - 1.5;
    }).map(el => el.id || el.textContent.trim().slice(0, 30));
  });
  for (const t of ['buscar', 'tema', 'expositor', 'aviso', 'mensaje']) {
    await p.click(`.tab[data-tab="${t}"]`);
    assert.deepEqual(await salidos(), [], 'pestaña ' + t);
  }
  await p.click('.nav-menu .menu-boton'); await p.click('#btnSettings'); assert.deepEqual(await salidos(), [], 'Ajustes'); await p.keyboard.press('Escape');
  await p.click('#btnAmpliar'); assert.deepEqual(await salidos(), [], 'Ver en grande');
  await ctx.close();
});

test('puntos del tema: la voz los propone, la cita pregunta de qué punto es y sale en el letrero y el registro', async () => {
  const { ctx, abrir, errores } = await nuevo();
  const ov = await abrir('/overlay?sala=demo&demo');
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  await escribeTema(cab, 'La familia cristiana');
  await cab.evaluate(() => window.simularVoz('En este tema hablaremos de tres puntos: primero, la fe; segundo, la oración; tercero, el amor.'));
  await cab.waitForSelector('#propPuntos:not([hidden])');
  assert.equal(await cab.locator('#propLista li').count(), 3);
  await cab.click('#propUsar');
  assert.deepEqual(await cab.locator('#puntosLista .campo').evaluateAll(is => is.map(i => i.value)), ['La fe', 'La oración', 'El amor']);
  // Al poner una cita, pregunta (sin estorbar) de qué punto es; responder solo marca el punto
  await buscarYPoner(cab, 'juan 3 16');
  await cab.waitForSelector('#preguntaPunto:not([hidden])');
  await cab.click('#preguntaOps .chip:has-text("2")');
  assert.ok(await cab.locator('#puntosLista li:nth-child(2)').evaluate(li => li.classList.contains('actual')));
  const titulos = () => ov.$$eval('.lt.on .lt-title, .lt.on .lt-tag', bs => bs.map(b => b.textContent).join(' | '));
  const espera = fn => ov.waitForFunction(fn);
  // "Tema": solo el tema
  await modoTema(cab, 'tema');
  await espera(() => [...document.querySelectorAll('.lt.on .lt-title')].some(b => b.textContent === 'La familia cristiana'));
  // "Solo punto": se va el tema y queda el punto
  await modoTema(cab, 'punto');
  await espera(() => { const t = [...document.querySelectorAll('.lt.on .lt-title')].map(b => b.textContent);
    return t.includes('La oración') && !t.includes('La familia cristiana'); });
  // Con subtema: "Tema y subtema" (sin punto), "Solo subtema" y "Subtema y punto"
  await escribeTema(cab, 'La familia cristiana'); await cab.fill('#subtema', 'El hogar como altar'); await cab.waitForTimeout(600);
  await modoTema(cab, 'tema-sub');
  await espera(() => { const t = [...document.querySelectorAll('.lt.on .lt-title')].map(b => b.textContent);
    return t.includes('La familia cristiana') && t.includes('El hogar como altar') && !t.some(x => /Punto/.test(x)); });
  await modoTema(cab, 'sub');
  await espera(() => { const t = [...document.querySelectorAll('.lt.on .lt-title')].map(b => b.textContent);
    return t.includes('El hogar como altar') && !t.includes('La familia cristiana'); });
  await modoTema(cab, 'sub-punto');
  await espera(() => [...document.querySelectorAll('.lt.on')].some(l => l.querySelector('.lt-title')?.textContent === 'La oración'
    && l.querySelector('.lt-punto:not([hidden]) .lt-num')?.textContent === '2'));
  assert.match(await titulos(), /El hogar como altar/);
  await cab.fill('#subtema', ''); await cab.waitForTimeout(600);
  // "Nada", y con nada del tema al aire, marcar otro punto NO saca nada a la pantalla
  await modoTema(cab, 'nada');
  await ov.waitForFunction(() => ![...document.querySelectorAll('.lt.on .lt-title')].some(b => b.textContent === 'La oración'));
  await cab.click('.tab[data-tab=\"tema\"]'); await cab.click('#puntosLista li:nth-child(1) .punto-sel');
  await ov.waitForTimeout(1200);
  const alAire = await ov.$$eval('.lt.on .lt-title', bs => bs.map(b => b.textContent));
  assert.ok(!alAire.includes('La fe') && !alAire.includes('La familia cristiana'), 'marcar un punto sacó algo: ' + alAire);
  assert.match(await cab.textContent('#temaAire'), /Nada del tema está en la transmisión/);
  // Corregir el tema NO borra los puntos
  await escribeTema(cab, 'La familia cristiana hoy');
  await cab.waitForTimeout(600);
  assert.equal(await cab.locator('#puntosLista li').count(), 3);
  // Si después dice "el tercer punto…", pregunta si pasaron a ese punto
  await cab.evaluate(() => window.simularVoz('Pasemos ahora al tercer punto, el amor'));
  await cab.waitForFunction(() => /punto 3/.test(document.querySelector('#preguntaTxt').textContent));
  // En el registro, la cita queda bajo su punto
  const [descarga] = await descargarRegistro(cab);
  const texto = await readFile(await descarga.path(), 'utf8');
  assert.match(texto, /POR PUNTOS DEL TEMA[\s\S]*Punto 2\. La oración[\s\S]*Juan 3:16/);
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('puntos dichos en pedazos: los anota aunque no repita la palabra "punto" y llena los que faltan', async () => {
  const { ctx, abrir, errores } = await nuevo();
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  await escribeTema(cab, 'La familia');
  const voz = t => cab.evaluate(t => window.simularVoz(t), t);
  await voz('en este tema hablaremos de tres puntos');
  await voz('primero la fe');
  await voz('en segundo lugar la oración');
  await cab.waitForSelector('#propPuntos:not([hidden])');
  assert.deepEqual(await cab.locator('#propLista li').allTextContents(), ['La fe', 'La oración', '(todavía no lo dice)']);
  await cab.click('#propUsar');
  // El tercero llega después: se escribe solo en el hueco
  await voz('y número tres el amor porque Dios es amor');
  await cab.waitForFunction(() => document.querySelector('#puntosLista li:nth-child(3) .campo')?.value === 'El amor');
  // Ya escritos: mencionar uno pregunta si pasaron a ese punto
  await voz('pasemos al segundo punto');
  await cab.waitForFunction(() => /punto 2/.test(document.querySelector('#preguntaTxt').textContent));
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('el tema no sale solo: sin su letrero no tapa las TVs, y ponerlo pregunta antes', async () => {
  const { ctx, abrir, errores } = await nuevo();
  const tv = await abrir('/pantalla?sala=demo&demo');
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  // La voz escribe el tema, pero no sale a ningún lado
  await cab.evaluate(() => window.simularVoz('el tema de hoy es la fe que vence al mundo'));
  await cab.waitForFunction(() => document.querySelector('#theme').value.length > 0);
  await tv.waitForTimeout(1200);
  assert.equal(await tv.locator('.slide.cover').count(), 0, 'el tema tapó las TVs sin pedirlo');
  assert.equal(await cab.textContent('#onairLabel'), 'Nada al aire');
  // Picarle por accidente: pregunta, y "Cancelar" no pone nada
  await cab.click('#temaModo [data-modo="tema"]');
  await cab.waitForSelector('dialog[open]');
  await cab.click('dialog[open] button[value=cancel]');
  await tv.waitForTimeout(800);
  assert.equal(await tv.locator('.slide.cover').count(), 0);
  assert.equal(await cab.getAttribute('#temaModo [data-modo="nada"]', 'aria-checked'), 'true');
  // Confirmando sí sale
  await modoTema(cab, 'tema');
  await tv.waitForSelector('.slide.cover');
  // Poner el tema desde el buscador o una sugerencia también pregunta
  await modoTema(cab, 'nada');
  await cab.click('#suggestions .card .btn-primario');
  await cab.waitForSelector('dialog[open]');
  await cab.click('dialog[open] button[value=cancel]');
  assert.equal(await cab.getAttribute('#temaModo [data-modo="nada"]', 'aria-checked'), 'true');
  // "Solo punto" sin punto marcado: deja escoger cuál ahí mismo
  await escribeTema(cab, 'La fe que vence al mundo');
  await cab.click('#puntoAgregar'); await cab.keyboard.type('Creer'); await cab.click('#puntoAgregar'); await cab.keyboard.type('Vencer');
  await cab.waitForTimeout(600);
  await cab.click('#temaModo [data-modo="punto"]');
  await cab.click('dialog[open] .elegir-punto .btn:has-text("Vencer")');
  await cab.waitForFunction(() => document.querySelector('#temaModo [data-modo="punto"]').getAttribute('aria-checked') === 'true');
  assert.match(await cab.textContent('#temaCual'), /Punto 2 de 2/);
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('Nombre: los cargos que usas o guardas quedan a un clic', async () => {
  const { ctx, abrir, errores } = await nuevo();
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  await cab.click('.tab[data-tab="expositor"]');
  await cab.fill('#spName', 'Hno. Juan Pérez'); await cab.fill('#spRole', 'Bautizado'); await cab.click('#btnSpeaker');
  await cab.waitForSelector('#spCargos .chip-nombre:has-text("Bautizado")');
  // Guardar uno a mano, sin ponerlo en pantalla
  await cab.fill('#spRole', 'Diácono'); await cab.click('#spCargos .cargo-mas');
  await cab.waitForSelector('#spCargos .chip-nombre:has-text("Diácono")');
  await cab.fill('#spRole', ''); await cab.click('#spCargos .chip-nombre:has-text("Bautizado") .usar');
  assert.equal(await cab.inputValue('#spRole'), 'Bautizado');
  // Se quita con su ✕
  await cab.click('#spCargos .chip-nombre:has-text("Diácono") .quitar');
  await cab.waitForFunction(() => ![...document.querySelectorAll('#spCargos .usar')].some(b => b.textContent === 'Diácono'));
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('orden del culto: se arma, "Poner lo que sigue" avanza, se palomea solo y el Previo enseña lo que sigue', async () => {
  const { ctx, abrir, errores } = await nuevo();
  const ov = await abrir('/overlay?sala=demo&demo');
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  await cab.click('#ordenEditar');
  await cab.fill('#ordenTexto', 'Himno 1\nOración\nJuan 3:16\nAvisos');
  await cab.waitForSelector('#ordenVista li.con-ref');
  await cab.click('#ordenDlg button[value=ok]');
  await cab.waitForFunction(() => document.querySelectorAll('#ordenPasos .paso').length === 4);
  // El Previo enseña lo que sigue, sin sacarlo al aire
  await cab.waitForSelector('#previo:not([hidden]) iframe');
  assert.match(await cab.textContent('#previoQue'), /Himno 1/);
  await ov.waitForTimeout(600);
  assert.equal(await ov.locator('.lt.on').count(), 0, 'el Previo no debe salir a OBS');
  // Poner lo que sigue → sale el himno y queda palomeado; luego "Oración" solo se marca
  await cab.click('#siguePoner');
  await ov.waitForFunction(() => [...document.querySelectorAll('.lt.on .lt-title')].some(t => /Canto de prueba/.test(t.textContent)));
  await cab.waitForFunction(() => document.querySelector('#ordenPasos .paso.sigue')?.textContent === 'Oración');
  assert.equal(await cab.textContent('#siguePoner'), 'Ya pasó');
  await cab.click('#siguePoner');
  await cab.waitForFunction(() => /Juan 3:16/.test(document.querySelector('#ordenPasos .paso.sigue')?.textContent || ''));
  // Si lo pones desde el buscador, también se palomea
  await buscarYPoner(cab, 'juan 3 16');
  await cab.waitForFunction(() => document.querySelector('#ordenPasos .paso.sigue')?.textContent === 'Avisos');
  assert.match(await cab.textContent('#relojHora'), /\d/);
  await cab.waitForSelector('#enCulto:not([hidden])', { timeout: 3000 });
  // El contador del culto se detiene con un clic, y vuelve a contar si se pone algo después
  await cab.click('#enCulto'); await cab.click('dialog[open] button[value=ok]');
  await cab.waitForSelector('#enCulto[hidden]', { state: 'attached', timeout: 3000 });
  await cab.waitForTimeout(1100);
  await cab.fill('#search', 'romanos 8 28');
  await cab.waitForFunction(() => /Romanos 8:28/.test(document.querySelector('#results')?.textContent || ''));
  await cab.press('#search', 'Enter');
  await cab.waitForSelector('#enCulto:not([hidden])', { timeout: 3000 });
  assert.match(await cab.textContent('#enCulto'), /^0:00:0\d$/);
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('sin internet: la cabina manda directo a OBS, los subtítulos salen y el resumen se arma', async t => {
  const { obsFalso } = await import('./obs-falso.mjs');
  const obs = obsFalso({ puerto: 4471, clave: 'secreta' });
  t.after(() => obs.cerrar());
  // Dos navegadores distintos (como dos computadoras): lo único que los une es el OBS.
  const enObs = await navegador().newContext({ viewport: { width: 1280, height: 720 } });
  await enObs.addInitScript(() => { window.obsstudio = { pluginVersion: 'falso' }; });
  const errObs = [];
  // La fuente Cámaras trae la contraseña; los Gráficos (sin contraseña en su enlace) la toman de ahí.
  const camFuente = await enObs.newPage(); camFuente.on('pageerror', e => errObs.push(e.message));
  await camFuente.goto(BASE + '/overlay?sala=demo&demo&capa=camaras&clave=secreta&puerto=4471');
  const ov = await enObs.newPage(); ov.on('pageerror', e => errObs.push(e.message));
  await ov.goto(BASE + '/overlay?sala=demo&demo');

  const { ctx, abrir, errores } = await nuevo();
  t.after(() => Promise.all([ctx.close().catch(() => {}), enObs.close().catch(() => {})]));
  const cab = await abrir(sala());
  await cab.waitForFunction(() => window.simularVoz);
  // Ajustes → conexión directa: probar, guardar.
  await cab.click('.nav-menu .menu-boton'); await cab.click('#btnSettings');
  await cab.check('input[name=directoOn]');
  await cab.check('input[name=directoDonde][value=aqui]');
  await cab.fill('input[name=directoClave]', 'mala');
  await cab.fill('input[name=directoPuerto]', '4471');
  await cab.click('#directoProbar');
  await cab.waitForFunction(() => /contraseña no es/.test(document.querySelector('#directoEstado').textContent));
  await cab.fill('input[name=directoClave]', 'secreta');
  await cab.click('#directoProbar');
  await cab.waitForFunction(() => /OBS contesta/.test(document.querySelector('#directoEstado').textContent));
  assert.match(await cab.textContent('#directoEnlace'), /clave=secreta/);
  await cab.click('#settingsForm button[value=save]');
  await cab.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith('cabina-obs-directo:')));
  assert.equal(await cab.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('cabina-obs-directo:')))).clave), 'secreta');

  await buscarYPoner(cab, 'h1');
  await ov.waitForFunction(() => /Canto de prueba/.test([...document.querySelectorAll('.lt.on .lt-card')].map(x => x.textContent).join(' ')), null, { timeout: 15000 });
  const evento = obs.ordenes.find(o => o.type === 'BroadcastCustomEvent');
  assert.ok(evento, 'la cabina debió mandar el estado por OBS');
  assert.doesNotMatch(JSON.stringify(evento.data), /secreta/, 'la contraseña no viaja dentro del estado');

  // Subtítulos: se prenden en el menú de Sugerencias y salen en OBS.
  await cab.click('#vozMenu .menu-boton'); await cab.click('#btnSubtitulos');
  assert.equal(await cab.isVisible('#subtitulosBox'), true);
  await cab.evaluate(() => window.simularVoz('y dijo el señor bienaventurados los que oyen'));
  const subOn = '.lt[data-path="letreros.subtitulos"].on';
  await ov.waitForFunction(s => document.querySelector(s + ' .lt-title')?.textContent.includes('bienaventurados'), subOn, { timeout: 8000 });
  // El texto cambia sin volver a animar (no pasa por "off").
  await cab.evaluate(() => window.simularVoz('y la guardan'));
  await ov.waitForFunction(s => document.querySelector(s + ' .lt-title')?.textContent.includes('guardan'), subOn, { timeout: 8000 });
  assert.equal(await ov.locator('.lt[data-path="letreros.subtitulos"].off').count(), 0);
  await cab.click('#subtitulosApagar');
  await ov.waitForFunction(s => !document.querySelector(s), subOn, { timeout: 8000 });

  // Resumen del culto.
  await cab.click('#vozMenu .menu-boton'); await cab.click('#abrirResumen');
  const texto = await cab.inputValue('#resumenTexto');
  assert.match(texto, /\*Resumen del culto\*/);
  assert.match(texto, /\*Himnos\*\n• Himno 1/);
  assert.match(await cab.getAttribute('#resumenWhats', 'href'), /^https:\/\/wa\.me\/\?text=/);
  assert.deepEqual([...errores, ...errObs], []);
  await ctx.close(); await enObs.close();
});

test('revisar el sistema: prueba silenciosa, simulacro, salud y arranque de un clic', { timeout: 90000 }, async t => {
  const { ctx, abrir, errores } = await nuevo();
  t.after(() => ctx.close().catch(() => {}));
  const ov = await abrir('/overlay?sala=demo&demo');
  const cab = await abrir(sala('&salud'));
  await cab.waitForFunction(() => window.simularVoz);
  await cab.waitForTimeout(3500); // que el overlay avise que está
  // La barrita de salud pide revisar el sistema (nunca se ha revisado en esta computadora).
  await cab.waitForFunction(() => /no se ha revisado/.test(document.querySelector('#salud')?.textContent || ''), null, { timeout: 8000 });
  await cab.click('#salud .salud-item .btn');
  await cab.waitForFunction(() => !document.querySelector('#revCorrer').disabled && document.querySelectorAll('#revChecks .check').length > 3, null, { timeout: 20000 });
  const checks = await cab.textContent('#revChecks');
  assert.match(checks, /Cantos y Biblia/);
  assert.match(checks, /Llega a OBS \(1 fuente/);
  assert.match(checks, /Versión al día/);
  assert.match(checks, /Conexión directa con OBS: apagada/);
  // Nada salió en pantalla con la revisión.
  assert.equal(await ov.locator('.lt.on').count(), 0);
  // Simulacro: sí sale, y al final todo regresa a como estaba.
  await cab.click('#revSimulacro');
  await cab.click('dialog[open] button[value=ok]');
  await ov.waitForFunction(() => document.querySelector('.lt.on'), null, { timeout: 8000 });
  await cab.waitForFunction(() => /Simulacro completo/.test(document.querySelector('#revSim').textContent), null, { timeout: 45000 });
  await ov.waitForFunction(() => !document.querySelector('.lt.on'), null, { timeout: 8000 });
  assert.match(await cab.textContent('#revEventos'), /Simulacro: llegaron 6 de 6/);
  await cab.click('#revisionDlg [data-cerrar]');
  // También está en el menú ⋯ de la barra de arriba, junto con la nota del turno y el arranque.
  await cab.click('.nav-menu .menu-boton');
  for (const id of ['#abrirRevision', '#abrirNota', '#irArranque']) assert.equal(await cab.isVisible('.nav-menu ' + id), true, id + ' en el menú');
  await cab.keyboard.press('Escape');
  // Ya revisado: la barrita no vuelve a pedirlo.
  await cab.waitForFunction(() => !/no se ha revisado/.test(document.querySelector('#salud')?.textContent || ''), null, { timeout: 5000 });

  // Arranque: abre la letra en otra ventana y la cabina en esta.
  const arr = await abrir('/arranque?sala=demo&demo');
  await arr.check('#arrTv');
  const [tv] = await Promise.all([ctx.waitForEvent('page'), arr.click('#arrAbrir')]);
  await tv.waitForLoadState();
  assert.match(tv.url(), /\/pantalla\?sala=demo/);
  await arr.waitForURL(/\/control\?sala=demo/);
  assert.deepEqual(errores, []);
});
