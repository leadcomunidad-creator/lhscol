// Pruebas de PUBLICACIONES con almacenamiento simulado. Ejecutar: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

const data = new Map();
globalThis.__pubTestStore = {
  async setJSON(k, v) { data.set(k, { data: JSON.stringify(v) }); },
  async getWithMetadata(k, { type } = {}) {
    const v = data.get(k);
    return v ? { data: type === 'json' ? JSON.parse(v.data) : v.data, metadata: v.metadata || {} } : null;
  },
};
process.env.VISION_ADMIN_KEY = 'clave-de-prueba';
process.env.JUAN_CLAVE = '4321';
const { default: handler } = await import('../netlify/functions/publicaciones.mjs');
const call = (path, init = {}, key = 'clave-de-prueba') =>
  handler(new Request('http://x/api/publicaciones' + path, { ...init, headers: { 'x-admin-key': key, 'content-type': 'application/json' } }));
const poner = (id, hecho, key) => call('/hecho', { method: 'POST', body: JSON.stringify({ id, hecho }) }, key);

test('sin clave no se ve nada, ni las imágenes', async () => {
  data.set('img/v1', { data: new Uint8Array([1]).buffer });
  assert.equal((await call('', {}, 'mala')).status, 401);
  assert.equal((await call('', {}, '')).status, 401);
  assert.equal((await call('/img/v1', {}, '')).status, 401);
  assert.equal((await call('/orig/v1', {}, '1111')).status, 401);
  assert.equal((await poner('x', true, '0000')).status, 401);
});

test('sin publicaciones cargadas avisa', async () => {
  assert.equal((await call('')).status, 404);
});

test('marca y desmarca con la clave corta de Juan', async () => {
  data.set('actual', { data: JSON.stringify({
    dias: [{ fecha: '2026-12-15', publicaciones: [{ id: 'p1' }, { id: 'p2' }] }],
    sin_fecha: [{ id: 'p3' }],
  }) });
  for (const id of ['p1', 'p2', 'p3']) assert.equal((await poner(id, true, '4321')).status, 200);
  let r = await (await call('', {}, '4321')).json();
  assert.ok(r.hechos.p1 && r.hechos.p2 && r.hechos.p3);
  await poner('p2', false);
  r = await (await call('')).json();
  assert.equal(r.hechos.p2, undefined);
});

test('rechaza id raros o que no están en la lista', async () => {
  assert.equal((await poner('../x', true)).status, 400);
  assert.equal((await poner('no-existe', true)).status, 404);
});

test('imágenes: miniatura, original para descargar y nombres raros', async () => {
  data.set('img/v1', { data: new Uint8Array([1, 2]).buffer, metadata: { type: 'image/jpeg' } });
  data.set('orig/v1', { data: new Uint8Array([1, 2, 3]).buffer, metadata: { type: 'image/png', nombre: 'vision-mar.png' } });
  assert.equal((await call('/img/v1')).status, 200);
  const o = await call('/orig/v1');
  assert.equal(o.status, 200);
  assert.equal(o.headers.get('content-type'), 'image/png');
  assert.match(o.headers.get('content-disposition'), /vision-mar\.png/);
  assert.equal((await call('/img/..%2Fx')).status, 400);
  assert.equal((await call('/orig/no-hay')).status, 404);
});

test('sin datos extra: reconoce PNG y toma el nombre de la lista', async () => {
  data.set('actual', { data: JSON.stringify({ dias: [{ fecha: '2026-12-15', publicaciones: [{ id: 'p1', imagenes: [{ k: 'p1-1', nombre: 'abrimos 2 días.png' }] }] }] }) });
  data.set('orig/p1-1', { data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]).buffer });
  const o = await call('/orig/p1-1');
  assert.equal(o.headers.get('content-type'), 'image/png');
  assert.match(o.headers.get('content-disposition'), /abrimos_2_d_as\.png/);
});
