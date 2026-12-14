// Arma el PDF del manual a partir de manual.html (con las capturas de img/).
// Uso: `node docs/manual/armar-pdf.mjs` → docs/manual/manual-cabina-en-vivo.pdf
// Para actualizar las capturas antes: `npm run dev` y `node docs/manual/capturas.mjs`.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const DIR = path.dirname(fileURLToPath(import.meta.url));
const b = await chromium.launch();
const p = await b.newPage();
await p.goto(pathToFileURL(path.join(DIR, 'manual.html')).href, { waitUntil: 'networkidle' });
await p.pdf({ path: path.join(DIR, 'manual-cabina-en-vivo.pdf'), format: 'Letter', printBackground: true, preferCSSPageSize: true,
  displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: '<div style="width:100%;font:8px sans-serif;color:#8a8373;padding:0 15mm;display:flex;justify-content:space-between"><span>Cabina en Vivo · Manual de usuario</span><span class="pageNumber"></span></div>' });
await b.close();
console.log('Listo: docs/manual/manual-cabina-en-vivo.pdf');
