import test from 'node:test';
import assert from 'node:assert/strict';
import { paginaSinSecretos, sinSecretos, destinoSeguro } from '../public/js/secretos.js';

test('los reportes de errores no llevan la contraseña de OBS ni códigos', () => {
  assert.equal(paginaSinSecretos({ pathname: '/overlay', search: '?sala=abc&capa=camaras&clave=MiClave123&puerto=4455' }), '/overlay?sala=abc&capa=camaras&clave&puerto');
  assert.equal(paginaSinSecretos({ pathname: '/control', search: '' }), '/control');
  const t = sinSecretos('Falló https://x.app/overlay?sala=1&clave=MiClave123&b=2 y #access_token=abc.def');
  assert.doesNotMatch(t, /MiClave123|abc\.def/);
  assert.match(t, /clave=…&b=2/);
});

test('después de iniciar sesión solo se regresa a páginas de este sitio', () => {
  const o = 'https://transmisioneslldm.vercel.app';
  assert.equal(destinoSeguro('/control?sala=1', o), '/control?sala=1');
  for (const malo of ['//otro.com', '/\\otro.com', 'https://otro.com', '/\t/otro.com', 'javascript:alert(1)', '']) assert.equal(destinoSeguro(malo, o), null, malo);
});
