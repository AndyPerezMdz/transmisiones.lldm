// Pruebas de punta a punta: abren la app en modo demo con un navegador de verdad (Playwright)
// y revisan que lo importante funcione: poner cosas al aire, que lleguen al overlay de OBS, etc.
// Correr: npm run test:e2e   (la primera vez: npx playwright install chromium)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

const { chromium } = createRequire(import.meta.url)('playwright');
const { VERSION } = await import('../../public/js/version.js');
const PORT = 5199, BASE = `http://127.0.0.1:${PORT}`;
let server, browser;

before(async () => {
  server = spawn(process.execPath, ['scripts/dev.mjs'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/'); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });

// Contexto nuevo por prueba, con la guía de "primera vez" ya vista.
// completo: con qué modo arranca (Sencillo o Completo); elegido: si ya se respondió la pregunta de la primera vez.
// novedades: la versión de novedades que ya vio (por defecto la actual, para que no salga la ventana de "Lo nuevo").
async function nuevo(viewport = { width: 1366, height: 768 }, { completo = true, elegido = true, novedades = VERSION } = {}) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  await ctx.addInitScript(([completo, elegido, novedades]) => { try {
    localStorage.setItem('cabina-guia-vista', '1');
    if (novedades && !localStorage.getItem('cabina-novedades-vista')) localStorage.setItem('cabina-novedades-vista', novedades);
    if (elegido) { localStorage.setItem('cabina-modo-elegido', '1'); if (!localStorage.getItem('cabina-experto')) localStorage.setItem('cabina-experto', JSON.stringify({ on: completo })); }
  } catch {} }, [completo, elegido, novedades]);
  const errores = [];
  const abrir = async ruta => {
    const p = await ctx.newPage();
    p.on('pageerror', e => errores.push(ruta + ': ' + e.message));
    await p.goto(BASE + ruta);
    return p;
  };
  return { ctx, abrir, errores };
}
const sala = (extra = '') => `/control?sala=demo&demo${extra}`;
// El tema se escribe en su pestaña, y sacarlo al aire siempre pregunta antes.
async function escribeTema(p, texto) { await p.click('.tab[data-tab="tema"]'); await p.fill('#theme', texto); }
// Solo pregunta al sacarlo de "Nada"; con el tema ya al aire, cambiar de opción es directo (sin ventana).
async function modoTema(p, modo) {
  const deNada = await p.getAttribute('#temaModo [data-modo="nada"]', 'aria-checked') === 'true';
  await p.click(`#temaModo [data-modo="${modo}"]`);
  if (modo !== 'nada' && deNada) await p.click('dialog[open] button[value=ok]');
  if (modo !== 'nada' && !deNada) assert.equal(await p.locator('dialog[open]').count(), 0, 'no debería preguntar si el tema ya está al aire');
}
// El registro del culto está en el menú ⋯ de Sugerencias.
async function descargarRegistro(p) {
  await p.click('#vozMenu .menu-boton'); await p.click('#abrirRegistro');
  return Promise.all([p.waitForEvent('download'), p.click('#regDescargar')]);
}
async function buscarYPoner(p, q) {
  await p.click('.tab[data-tab="buscar"]');
  await p.fill('#search', q);
  await p.waitForSelector('#results li');
  await p.press('#search', 'Enter');
}
const letrerosEnObs = ov => ov.locator('.lt.on .lt-card').allTextContents();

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
  const { devices } = createRequire(import.meta.url)('playwright');
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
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
      numero: 142, titulo: 'Démosle gracias', secciones: [{ tipo: 'estrofa', lineas: ['Démosle gracias a Jehová'] }],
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
  assert.match(await form.locator('[name=lyrics]').inputValue(), /Démosle gracias a Jehová/);
  assert.equal(await p.locator('#fotoOtrosBtns .chip-btn').count(), 2);
  await p.click('#fotoOtrosBtns .chip-btn:nth-child(2)');
  assert.equal(await form.locator('[name=number]').inputValue(), '143');
  assert.equal(await form.locator('[name=title]').inputValue(), '¿De pesar estás rodeado?');
  assert.match(await form.locator('[name=lyrics]').inputValue(), /\[Coro\]\n\/\/Sigue orando/);
  assert.ok(await p.locator('#fotoOtrosBtns .chip-btn:nth-child(2).activo').count());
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
  const { devices } = createRequire(import.meta.url)('playwright');
  const ctx = await browser.newContext({ ...devices['iPhone SE'] });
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
  assert.deepEqual(errores, []);
  await ctx.close();
});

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

test('sin internet: la cabina manda directo a OBS, los subtítulos salen y el resumen se arma', async t => {
  const { obsFalso } = await import('./obs-falso.mjs');
  const obs = obsFalso({ puerto: 4471, clave: 'secreta' });
  t.after(() => obs.cerrar());
  // Dos navegadores distintos (como dos computadoras): lo único que los une es el OBS.
  const enObs = await browser.newContext({ viewport: { width: 1280, height: 720 } });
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
  const nuevo2 = await browser.newContext();
  const q = await nuevo2.newPage(); await q.goto(BASE + '/?demo'); await q.waitForTimeout(3000);
  assert.equal(await q.locator('dialog.novedades[open]').count(), 0);
  await nuevo2.close();
  assert.deepEqual(errores, []);
});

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
