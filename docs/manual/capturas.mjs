// Toma las capturas del manual en el modo de prueba (sin base de datos).
// Uso: con el servidor local corriendo (npm run dev), `node docs/manual/capturas.mjs [puerto]`.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const PUERTO = process.argv[2] || process.env.PORT || 5173;
const B = `http://localhost:${PUERTO}`;
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'img');
const foto = (p, n, opts = {}) => p.screenshot({ path: path.join(DIR, n + '.png'), ...opts });
const quitarDemo = p => p.evaluate(() => document.querySelector('.aviso-demo')?.remove());

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1366, height: 720 }, deviceScaleFactor: 1.5 });
await ctx.addInitScript(() => { localStorage.setItem('cabina-guia-vista', '1'); localStorage.setItem('tema', 'oscuro'); localStorage.setItem('cabina-historial-plegado', '1'); localStorage.setItem('cabina-modo-elegido', '1'); localStorage.setItem('cabina-novedades-vista', '9.9.9'); if (!localStorage.getItem('cabina-experto')) localStorage.setItem('cabina-experto', '{"on":true}'); });

// Salas
const p = await ctx.newPage();
await p.goto(B + '/?demo'); await p.waitForTimeout(1500); await quitarDemo(p);
await foto(p, 'salas');

// Cabina: orden del culto, algo al aire, previo y lo que sigue
const ov = await ctx.newPage(); await ov.setViewportSize({ width: 1280, height: 720 });
await ov.goto(B + '/overlay?sala=demo&demo&preview=cam');
await p.goto(B + '/control?sala=demo&demo'); await p.waitForFunction(() => window.simularVoz); await quitarDemo(p);
await p.click('#ordenEditar'); await p.fill('#ordenTexto', 'Himno 1\nOración\nJuan 3:16\nTema\nCoro 1\nAvisos'); await p.waitForTimeout(500);
await foto(p, 'orden-editar');
await p.click('#ordenDlg button[value=ok]'); await p.waitForTimeout(500);
await p.click('#siguePoner'); await p.waitForTimeout(400);
await p.click('.tab[data-tab=tema]'); await p.fill('#theme', 'El valor de recibir la palabra y obedecerla');
await p.fill('#subtema', 'La obediencia');
await p.click('#puntoAgregar'); await p.keyboard.type('Recibirla con gozo');
await p.click('#puntoAgregar'); await p.keyboard.type('Guardarla en el corazón');
await p.click('#puntosLista li:nth-child(2) .punto-sel'); await p.waitForTimeout(500);
await p.evaluate(() => window.simularVoz('Leamos en el evangelio según San Juan capítulo 3 versículo 16 y luego cantemos el himno número uno'));
await p.waitForTimeout(800);
await foto(p, 'tema');
await p.click('#temaModo [data-modo="sub-punto"]'); await p.click('dialog[open] .elegir-punto .btn, dialog[open] button[value=ok]').catch(() => {});
await p.waitForTimeout(600);
await p.click('.tab[data-tab=buscar]'); await p.click('#siguePoner').catch(() => {}); await p.waitForTimeout(400);
await p.fill('#search', 'coro 1'); await p.waitForTimeout(2600);
await foto(p, 'cabina');
await foto(p, 'cabina-centro', { clip: { x: 290, y: 100, width: 790, height: 620 } });
await p.fill('#search', '');
// Nombre con cargos
await p.click('.tab[data-tab=expositor]');
await p.fill('#spName', 'Hno. Juan Pérez'); await p.fill('#spRole', 'Ministro'); await p.click('#btnSpeaker');
await p.fill('#spName', ''); await p.fill('#spRole', 'Bautizado'); await p.click('#spCargos .cargo-mas'); await p.fill('#spRole', ''); await p.waitForTimeout(600);
await foto(p, 'nombre', { clip: { x: 1010, y: 90, width: 356, height: 520 } });
await p.waitForTimeout(800);
await foto(ov, 'transmision');

// Diseño, Cantos, Equipo, Mi perfil
await p.goto(B + '/diseno?sala=demo&demo'); await p.waitForTimeout(1500); await quitarDemo(p);
await p.click('#menuDiseno button:has-text("Subtema y punto")'); await p.waitForTimeout(600);
await foto(p, 'diseno');
await p.goto(B + '/cantos?demo'); await p.waitForTimeout(1200); await quitarDemo(p);
await p.click('#list li:first-child'); await p.waitForTimeout(800);
await foto(p, 'cantos');
await p.goto(B + '/equipo?demo'); await p.waitForTimeout(1200); await quitarDemo(p);
await foto(p, 'equipo');
await p.click('#subtabs [data-sub="bitacora"]'); await p.waitForTimeout(300);
await foto(p, 'bitacora', { clip: { x: 0, y: 40, width: 1366, height: 380 } });
await p.goto(B + '/perfil?demo'); await p.waitForTimeout(1200); await quitarDemo(p);
await foto(p, 'perfil');

// Cámaras: un acomodo con marco, la conexión, la fila de la cabina y la guía de encuadre
await p.evaluate(() => localStorage.setItem('cabina-experto', '{"on":false}'));
await p.goto(B + '/camaras?sala=demo&demo'); await p.waitForSelector('#pPasos:not([hidden])'); await quitarDemo(p); await p.waitForTimeout(800);
await foto(p, 'camaras-pasos');
await p.click('#modoCam [data-modo=experto]'); await p.waitForTimeout(500);
await p.evaluate(() => localStorage.setItem('cabina-experto', '{"on":true}'));
if (!(await p.$('#plantillasDlg[open]'))) await p.click('#nuevoAcomodo');
await p.waitForSelector('#plantillasDlg[open] .plantilla');
await p.locator('.plantilla', { hasText: 'Una grande y dos chicas' }).click(); await p.waitForTimeout(300);
await p.click('#menuCam >> text=Cámaras de OBS');
const nombres = ['Púlpito', 'General', 'Coro'], enObs = ['Iriun 1', 'Iriun 2', 'Celular coro'];
for (let i = 0; i < 3; i++) { await p.locator('#fuentes .campo:not([list])').nth(i).fill(nombres[i]); await p.locator('#fuentes input[list]').nth(i).fill(enObs[i]); }
await p.click('#menuCam button:has-text("Una grande")'); await p.waitForTimeout(400);
await p.evaluate(() => scrollTo(0, 0));
await foto(p, 'camaras');
await p.click('#btnSave'); await p.waitForTimeout(400);
await p.click('#menuCam >> text=Conexión y guía'); await p.waitForTimeout(300);
await p.evaluate(() => { for (const n of document.querySelectorAll('body > header, .nav, #saveBar, .aviso-demo')) n.style.display = 'none'; scrollTo(0, 0); });
{ const r = await p.locator('#pConexion').boundingBox(); await foto(p, 'camaras-conexion', { clip: { x: r.x, y: r.y, width: r.width, height: Math.min(r.height, 470) } }); }
const g = await ctx.newPage(); await g.setViewportSize({ width: 1280, height: 720 });
await g.goto(B + '/overlay?sala=demo&demo&guia=1&preview=cam'); await g.waitForTimeout(1200);
await foto(g, 'guia');
await p.goto(B + '/control?sala=demo&demo'); await p.waitForFunction(() => window.simularVoz); await quitarDemo(p);
await p.waitForSelector('#camFila:not([hidden])'); await p.click('#camBotones [data-acomodo]'); await p.waitForTimeout(300);
await p.evaluate(() => document.querySelectorAll('.toast, #toast').forEach(t => t.remove()));
{ const r = await p.locator('#camFila').boundingBox(); await foto(p, 'camaras-cabina', { clip: { x: r.x - 10, y: r.y - 50, width: r.width + 20, height: r.height + 100 } }); }

// Mi perfil: estilos del sistema
await p.goto(B + '/perfil?demo'); await p.waitForTimeout(1000); await quitarDemo(p);
{ const r = await p.locator('#estiloSel').boundingBox(); await foto(p, 'estilos', { clip: { x: r.x - 12, y: r.y - 34, width: r.width + 24, height: r.height + 46 } }); }

// Barrita de avisos y Revisar el sistema
const fuenteObs = await ctx.newPage(); await fuenteObs.goto(B + '/overlay?sala=demo&demo'); // como si OBS estuviera abierto
await p.goto(B + '/control?sala=demo&demo&salud'); await p.waitForFunction(() => window.simularVoz); await quitarDemo(p);
await p.waitForSelector('#salud:not([hidden])', { timeout: 10000 });
await p.evaluate(() => document.querySelectorAll('.toast, #toast').forEach(t => t.remove()));
{ const r = await p.locator('#salud').boundingBox(); await foto(p, 'salud', { clip: { x: 0, y: 0, width: 1366, height: r.y + r.height + 12 } }); }
await p.click('.nav-menu .menu-boton'); await p.click('#abrirRevision');
await p.waitForFunction(() => !document.querySelector('#revCorrer').disabled && document.querySelectorAll('#revChecks .check').length > 3, null, { timeout: 20000 });
// En la computadora de las capturas no hay micrófono: ese renglón no se enseña.
await p.evaluate(() => { for (const li of document.querySelectorAll('#revChecks .check')) if (/Micrófono/.test(li.textContent)) li.remove(); document.querySelector('#revUltima').textContent = ''; });
await foto(p, 'revision', { clip: await p.locator('#revisionDlg').boundingBox() });
await p.keyboard.press('Escape');

// Transmisión de YouTube (con el YouTube de mentira del modo de prueba)
await p.goto(B + '/transmision?sala=demo&demo'); await p.waitForTimeout(800); await quitarDemo(p);
await foto(p, 'youtube-entrar');
await p.click('#txEntrar'); await p.waitForSelector('#txTablero:not([hidden])');
await p.fill('#txForm [name=titulo]', 'Culto dominical · 3 de enero');
await p.click('#txForm [type=submit]'); await p.waitForSelector('#txLista li.sel', { state: 'attached' });
await p.evaluate(() => Object.assign(window.ytFalso.stream, { estado: 'active', salud: 'good' }));
await p.waitForFunction(() => /recibe la señal/.test(document.querySelector('#txEstado').textContent), null, { timeout: 15000 });
await p.evaluate(() => { document.querySelectorAll('.toast, #toast').forEach(t => t.remove()); scrollTo(0, 0); document.querySelector('#txPaso3').open = false; });
await foto(p, 'youtube');

await b.close();
console.log('Capturas listas en', DIR);
