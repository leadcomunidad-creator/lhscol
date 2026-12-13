// Pruebas del PLAN de La House con almacenamiento simulado. Ejecutar: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

const data = new Map();
globalThis.__planTestStore = {
  async setJSON(k, v) { data.set(k, { data: JSON.stringify(v) }); },
  async getWithMetadata(k, { type } = {}) {
    const v = data.get(k);
    return v ? { data: type === 'json' ? JSON.parse(v.data) : v.data, metadata: v.metadata || {} } : null;
  },
};
process.env.VISION_ADMIN_KEY = 'clave-de-prueba';
process.env.JUAN_CLAVE = '4321';
const { default: handler } = await import('../netlify/functions/plan.mjs');
const call = (path, init = {}, key = 'clave-de-prueba') =>
  handler(new Request('http://x/api/plan' + path, { ...init, headers: { 'x-admin-key': key, 'content-type': 'application/json' } }));
const poner = (id, hecho, key) => call('/hecho', { method: 'POST', body: JSON.stringify({ id, hecho }) }, key);

test('sin clave no se ve nada', async () => {
  assert.equal((await call('', {}, 'mala')).status, 401);
  assert.equal((await call('', {}, '')).status, 401);
  assert.equal((await poner('x', true, '0000')).status, 401);
});

test('sin plan cargado avisa', async () => {
  assert.equal((await call('')).status, 404);
});

test('marca tareas de cualquiera y lo que espera por Juan, con la clave corta', async () => {
  data.set('actual', { data: JSON.stringify({
    esperando: [{ id: 'e-mesa' }],
    trabajos: [{ id: 'w-1' }],
    dias: [{ fecha: '2026-12-14', items: [{ id: 't1', quien: 'juan' }, { id: 't2', quien: 'equipo' }] }],
  }) });
  for (const id of ['t1', 't2', 'e-mesa', 'w-1']) assert.equal((await poner(id, true, '4321')).status, 200);
  let r = await (await call('')).json();
  assert.ok(r.hechos.t1 && r.hechos.t2 && r.hechos['e-mesa']);
  await poner('t2', false);
  r = await (await call('')).json();
  assert.equal(r.hechos.t2, undefined);
});

test('las marcas sobreviven a un plan nuevo', async () => {
  data.set('actual', { data: JSON.stringify({ esperando: [], dias: [{ fecha: '2026-12-21', items: [{ id: 't1' }] }] }) });
  const r = await (await call('')).json();
  assert.ok(r.hechos.t1);
});

test('rechaza id raros o que no están en el plan', async () => {
  assert.equal((await poner('../x', true)).status, 400);
  assert.equal((await poner('no-existe', true)).status, 404);
});

test('imágenes: nombres raros y faltantes', async () => {
  data.set('img/w07', { data: new Uint8Array([1, 2]).buffer, metadata: { type: 'image/jpeg' } });
  assert.equal((await call('/img/w07')).status, 200);
  assert.equal((await call('/img/..%2Fx')).status, 400);
  assert.equal((await call('/img/no-hay')).status, 404);
});
