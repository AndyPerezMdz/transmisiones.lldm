import test from 'node:test';
import assert from 'node:assert/strict';
import { transformar, desdeTransform, normalizar, desdePlantilla, acomodoActivo, mezclar, vista, PRUEBA_DURA } from '../public/js/camaras.js';

test('una cámara 16:9 en una ranura angosta se recorta a los lados, sin deformarse', () => {
  const t = transformar({ x: 0, y: 0, w: 960, h: 1080, zoom: 1, fx: 0.5, fy: 0.5 }, { w: 1280, h: 720 });
  assert.equal(t.boundsWidth, 960); assert.equal(t.boundsHeight, 1080);
  assert.equal(t.cropLeft, 320); assert.equal(t.cropRight, 320);
  assert.equal(t.cropTop, 0); assert.equal(t.cropBottom, 0);
  assert.equal(t.boundsType, 'OBS_BOUNDS_STRETCH'); assert.equal(t.alignment, 5);
});

test('el acercamiento y el enfoque recortan alrededor del punto elegido sin salirse de la imagen', () => {
  const r = { x: 100, y: 50, w: 640, h: 360, zoom: 2, fx: 1, fy: 0 };
  const t = transformar(r, { w: 1920, h: 1080 });
  // a 2x se ve la mitad (960 × 540), pegada a la esquina de arriba a la derecha
  assert.equal(t.cropLeft, 960); assert.equal(t.cropRight, 0); assert.equal(t.cropTop, 0); assert.equal(t.cropBottom, 540);
  assert.equal(t.positionX, 100); assert.equal(t.positionY, 50);
});

test('un lienzo de OBS que no es 1920 × 1080 escala las posiciones', () => {
  const t = transformar({ x: 960, y: 540, w: 960, h: 540, zoom: 1, fx: 0.5, fy: 0.5 }, { w: 1920, h: 1080 }, { w: 1280, h: 720 });
  assert.equal(t.positionX, 640); assert.equal(t.positionY, 360); assert.equal(t.boundsWidth, 640);
});

test('copiar de OBS: de la transformación se regresa a la misma ranura', () => {
  const r = { x: 980, y: 292, w: 880, h: 495, zoom: 1.5, fx: 0.4, fy: 0.6 };
  const src = { w: 1920, h: 1080 };
  const t = { ...transformar(r, src), sourceWidth: 1920, sourceHeight: 1080 };
  const v = desdeTransform(t);
  for (const k of ['x', 'y', 'w', 'h']) assert.equal(v[k], r[k], k);
  assert.ok(Math.abs(v.zoom - 1.5) < 0.02); assert.ok(Math.abs(v.fx - 0.4) < 0.01); assert.ok(Math.abs(v.fy - 0.6) < 0.01);
  // Acomodada a mano (sin "bounds", anclada al centro)
  const mano = desdeTransform({ positionX: 960, positionY: 540, alignment: 0, width: 960, height: 540, boundsType: 'OBS_BOUNDS_NONE', sourceWidth: 1920, sourceHeight: 1080 });
  assert.deepEqual([mano.x, mano.y, mano.w, mano.h, mano.zoom], [480, 270, 960, 540, 1]);
});

test('lo guardado mal o viejo no truena: se completa con lo de base', () => {
  const c = normalizar({ acomodos: [{ nombre: 'X', ranuras: [{ x: 'a', w: 99999, fuente: 'nadie' }] }], anim: 'raro' });
  assert.equal(c.fuentes.length, 2);
  assert.equal(c.acomodos[0].ranuras[0].fuente, 'c1');
  assert.equal(c.acomodos[0].ranuras[0].w, 3840);
  assert.equal(c.anim, 'suave');
  assert.equal(c.acomodos[0].marco.tipo, 'ninguno');
});

test('una plantilla con más cámaras de las que hay agrega las que faltan', () => {
  const c = normalizar(null);
  const a = desdePlantilla('cuatro', c);
  assert.equal(c.fuentes.length, 4);
  assert.equal(new Set(a.ranuras.map(r => r.fuente)).size, 4);
});

test('el acomodo al aire es el último elegido: cabina o "Probar en OBS"', () => {
  const c = normalizar({ acomodos: [{ id: 'a1', nombre: 'Uno', ranuras: [] }, { id: 'a2', nombre: 'Dos', ranuras: [] }] });
  assert.equal(acomodoActivo({ camaras: { acomodo: 'a2', at: 10 } }, c).acomodo.nombre, 'Dos');
  c.prueba = { at: 20, acomodo: { id: 'p', nombre: 'Prueba', ranuras: [] } };
  assert.equal(acomodoActivo({ camaras: { acomodo: 'a2', at: 10 } }, c, 1000).acomodo.nombre, 'Prueba');
  assert.equal(acomodoActivo({ camaras: { acomodo: 'a1', at: 30 } }, c, 1000).acomodo.nombre, 'Uno');
  // La prueba se apaga sola a los 20 minutos: vuelve lo de la cabina (o nada).
  assert.equal(acomodoActivo({ camaras: { acomodo: 'a2', at: 10 } }, c, 20 + PRUEBA_DURA).acomodo.nombre, 'Dos');
  assert.equal(acomodoActivo({}, c, 20 + PRUEBA_DURA), null);
  assert.equal(acomodoActivo({}, normalizar(null)), null);
});

test('la animación pasa por en medio y el recorte siempre es entero', () => {
  const m = mezclar({ positionX: 0, cropLeft: 0, boundsWidth: 100 }, { positionX: 100, cropLeft: 11, boundsWidth: 200, positionY: 0, boundsHeight: 1, cropTop: 0, cropRight: 0, cropBottom: 0 }, 0.5);
  assert.equal(m.positionX, 50); assert.equal(m.cropLeft, 6); assert.equal(m.boundsWidth, 150);
  assert.ok(vista({ w: 100, h: 100, zoom: 1 }, { w: 200, h: 100 }).vw === 100);
});
