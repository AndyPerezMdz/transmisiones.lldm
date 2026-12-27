// Empaqueta supabase-js en un solo archivo dentro de public/vendor,
// para no depender de un CDN el día del culto.
import { build } from 'esbuild';
await build({
  stdin: { contents: "export { createClient } from '@supabase/supabase-js';", resolveDir: process.cwd() },
  bundle: true, format: 'esm', minify: true, target: 'es2020', platform: 'browser',
  outfile: 'public/vendor/supabase.js', legalComments: 'eof'
});
console.log('public/vendor/supabase.js listo');

// Lector de fotos de cantos (Tesseract): el código, el motor (WebAssembly, con y sin SIMD) y el español.
// Así "Leer de una foto" no depende de un CDN (ni de que esté arriba ni de que no lo cambien).
import { mkdirSync, copyFileSync } from 'node:fs';
const T = 'public/vendor/tesseract/';
mkdirSync(T, { recursive: true });
for (const [de, a] of [
  ['node_modules/tesseract.js/dist/tesseract.esm.min.js', 'tesseract.esm.min.js'],
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['node_modules/@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz', 'spa.traineddata.gz']
]) copyFileSync(de, T + a);
console.log(T + ' listo');
