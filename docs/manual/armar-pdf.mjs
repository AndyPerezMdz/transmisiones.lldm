// Arma el PDF del manual a partir de manual.html (con las capturas de img/), con el número de versión
// y las novedades de la app (public/js/version.js y novedades-lista.js).
// Uso: `node docs/manual/armar-pdf.mjs` → docs/manual/manual-cabina-en-vivo.pdf y public/manual/ (el que sirve la app),
// más public/manual/paginas.json (en qué página está cada sección, para los enlaces "Ver en el manual").
// Para actualizar las capturas antes: `npm run dev` y `node docs/manual/capturas.mjs`.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const DIR = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(DIR, '..', '..');
const { VERSION } = await import(pathToFileURL(path.join(RAIZ, 'public/js/version.js')).href);
const { NOVEDADES } = await import(pathToFileURL(path.join(RAIZ, 'public/js/novedades-lista.js')).href);
const PDF = path.join(DIR, 'manual-cabina-en-vivo.pdf');

const b = await chromium.launch();
const p = await b.newPage();
await p.goto(pathToFileURL(path.join(DIR, 'manual.html')).href, { waitUntil: 'networkidle' });
await p.evaluate(({ VERSION, NOVEDADES }) => {
  document.getElementById('version').textContent = VERSION;
  const f = NOVEDADES[0]?.fecha;
  if (f) document.getElementById('fechaVersion').textContent = new Date(f + 'T12:00').toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
  const caja = document.getElementById('novedades');
  for (const v of NOVEDADES) {
    const h = document.createElement('h3'); h.textContent = `${v.version} · ${v.titulo}`; caja.append(h);
    const ul = document.createElement('ul');
    for (const it of v.items) { const li = document.createElement('li'); li.innerHTML = `<b></b> <span></span>${it.donde ? ' <i></i>' : ''}`; li.querySelector('b').textContent = it.titulo + '.'; li.querySelector('span').textContent = it.texto; if (it.donde) li.querySelector('i').textContent = '(' + it.donde + ')'; ul.append(li); }
    caja.append(ul);
  }
}, { VERSION, NOVEDADES });
await p.pdf({ path: PDF, format: 'Letter', printBackground: true, preferCSSPageSize: true,
  displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: `<div style="width:100%;font:8px sans-serif;color:#8a8373;padding:0 15mm;display:flex;justify-content:space-between"><span>Cabina en Vivo · Manual de usuario · versión ${VERSION}</span><span class="pageNumber"></span></div>` });
await b.close();

// La copia que sirve la app y el mapa de páginas.
const PUB = path.join(RAIZ, 'public', 'manual');
await mkdir(PUB, { recursive: true });
await copyFile(PDF, path.join(PUB, 'manual-cabina-en-vivo.pdf'));
const r = spawnSync('python3', [path.join(DIR, 'paginas.py'), PDF, path.join(DIR, 'manual.html')], { encoding: 'utf8' });
if (r.status === 0) await writeFile(path.join(PUB, 'paginas.json'), r.stdout);
else console.warn('No se pudo armar paginas.json (falta python3 con pypdf):', r.stderr?.slice(0, 200));
console.log(`Listo: manual ${VERSION} en docs/manual/ y public/manual/`);
