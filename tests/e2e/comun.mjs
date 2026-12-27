// Lo que comparten las pruebas de punta a punta: un servidor local, un navegador y ayudantes.
// Cada archivo *.e2e.js llama preparar() para tener su propio servidor y navegador.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
export const { VERSION } = await import('../../public/js/version.js');
const PORT = 5199;
export const BASE = `http://127.0.0.1:${PORT}`;
let server, browser;
// El navegador de las pruebas (para contextos especiales: celulares, otra persona).
export const navegador = () => browser;
export const { devices } = createRequire(import.meta.url)('playwright');

export function preparar() {
before(async () => {
  server = spawn(process.execPath, ['scripts/dev.mjs'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/'); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.kill(); });
}

// Contexto nuevo por prueba, con la guía de "primera vez" ya vista.
// completo: con qué modo arranca (Sencillo o Completo); elegido: si ya se respondió la pregunta de la primera vez.
// novedades: la versión de novedades que ya vio (por defecto la actual, para que no salga la ventana de "Lo nuevo").
export async function nuevo(viewport = { width: 1366, height: 768 }, { completo = true, elegido = true, novedades = VERSION } = {}) {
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
export const sala = (extra = '') => `/control?sala=demo&demo${extra}`;
// El tema se escribe en su pestaña, y sacarlo al aire siempre pregunta antes.
export async function escribeTema(p, texto) { await p.click('.tab[data-tab="tema"]'); await p.fill('#theme', texto); }
// Solo pregunta al sacarlo de "Nada"; con el tema ya al aire, cambiar de opción es directo (sin ventana).
export async function modoTema(p, modo) {
  const deNada = await p.getAttribute('#temaModo [data-modo="nada"]', 'aria-checked') === 'true';
  await p.click(`#temaModo [data-modo="${modo}"]`);
  if (modo !== 'nada' && deNada) await p.click('dialog[open] button[value=ok]');
  if (modo !== 'nada' && !deNada) assert.equal(await p.locator('dialog[open]').count(), 0, 'no debería preguntar si el tema ya está al aire');
}
// El registro del culto está en el menú ⋯ de Sugerencias.
export async function descargarRegistro(p) {
  await p.click('#vozMenu .menu-boton'); await p.click('#abrirRegistro');
  return Promise.all([p.waitForEvent('download'), p.click('#regDescargar')]);
}
export async function buscarYPoner(p, q) {
  await p.click('.tab[data-tab="buscar"]');
  // Primero se vacía: si no, se esperaría a los resultados de la búsqueda anterior.
  await p.fill('#search', '');
  await p.waitForFunction(() => !document.querySelector('#results li'));
  await p.fill('#search', q);
  await p.waitForSelector('#results li');
  await p.press('#search', 'Enter');
}
export const letrerosEnObs = ov => ov.locator('.lt.on .lt-card').allTextContents();
