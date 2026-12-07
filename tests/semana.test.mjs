// Pruebas de LA SEMANA con almacenamiento simulado. Ejecutar: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

const data = new Map();
globalThis.__semanaTestStore = {
  async set(k, buf, { metadata } = {}) { data.set(k, { data: buf, metadata }); },
  async setJSON(k, v) { data.set(k, { data: JSON.stringify(v) }); },
  async getWithMetadata(k, { type } = {}) {
    const v = data.get(k);
    return v ? { data: type === 'json' ? JSON.parse(v.data) : v.data, metadata: v.metadata || {} } : null;
  },
};
process.env.CASA_ADMIN_KEY = 'clave-de-prueba';
process.env.VISION_ADMIN_KEY = 'otra-clave-de-panel';
const { default: handler } = await import('../netlify/functions/semana.mjs');
const call = (path, init = {}, key = 'clave-de-prueba') =>
  handler(new Request('http://x/api/semana' + path, { ...init, headers: { 'x-admin-key': key, 'content-type': 'application/json' } }));

test('sin la llave de la casa no se ve nada, ni con la de Visión', async () => {
  assert.equal((await call('', {}, 'otra-clave-de-panel')).status, 401);
  assert.equal((await call('', {}, 'mala')).status, 401);
  assert.equal((await call('/img/a', {}, '')).status, 401);
});

test('sin semana cargada avisa', async () => {
  assert.equal((await call('')).status, 404);
});

test('lee la semana y guarda lo marcado', async () => {
  data.set('actual', { data: JSON.stringify({ semana: '2026-12-07', dias: [] }) });
  let r = await (await call('')).json();
  assert.equal(r.ok, true); assert.deepEqual(r.hechos, {});
  assert.equal((await call('/hecho', { method: 'POST', body: JSON.stringify({ id: 'l1', hecho: true }) })).status, 200);
  r = await (await call('')).json();
  assert.ok(r.hechos.l1);
  await call('/hecho', { method: 'POST', body: JSON.stringify({ id: 'l1', hecho: false }) });
  r = await (await call('')).json();
  assert.equal(r.hechos.l1, undefined);
  assert.equal((await call('/hecho', { method: 'POST', body: JSON.stringify({ id: '../x' }) })).status, 400);
});

test('entrega imágenes y rechaza nombres raros', async () => {
  data.set('img/nb-h03', { data: new Uint8Array([1, 2, 3]).buffer, metadata: { type: 'image/jpeg' } });
  const r = await call('/img/nb-h03');
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.equal((await call('/img/..%2Fx')).status, 400);
  assert.equal((await call('/img/no-hay')).status, 404);
});
