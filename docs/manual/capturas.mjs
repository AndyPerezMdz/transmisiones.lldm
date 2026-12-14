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
await ctx.addInitScript(() => { localStorage.setItem('cabina-guia-vista', '1'); localStorage.setItem('tema', 'oscuro'); localStorage.setItem('cabina-historial-plegado', '1'); });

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
await b.close();
console.log('Capturas listas en', DIR);
