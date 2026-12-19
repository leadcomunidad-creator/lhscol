// Permisos de Carlos (CARLOS_CLAVE) en el panel de Visión. Ejecutar: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

const data = new Map(); let n = 0;
const mk = (ns) => ({
  async getWithMetadata(k) { const v = data.get(ns + k); return v ? { data: JSON.parse(v.s), etag: v.e, metadata: {} } : null; },
  async setJSON(k, v, o = {}) {
    const c = data.get(ns + k);
    if ((o.onlyIfNew && c) || (o.onlyIfMatch && c?.e !== o.onlyIfMatch)) return { modified: false };
    data.set(ns + k, { s: JSON.stringify(v), e: String(++n) }); return { modified: true };
  },
});
globalThis.__visionTestStore = mk('v:'); globalThis.__mesaTestStore = mk('m:');
process.env.VISION_ADMIN_KEY = 'clave-de-prueba'; process.env.JUAN_CLAVE = '9090'; process.env.EQUIPO_CLAVE = '8080'; process.env.CARLOS_CLAVE = '7070';
const { default: handler } = await import('../netlify/functions/vision.mjs');
const call = async (key, path, body) => {
  const r = await handler(new Request('http://x/api/vision/admin/' + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-admin-key': key }, ...(body ? { body: JSON.stringify(body) } : {}) }), { ip: '1.2.3.4' });
  return { code: r.status, ...(await r.json()) };
};

test('Carlos ve las inscripciones y lleva la caja: anota, corrige y quita gastos', async () => {
  const o = await call('7070', 'overview');
  assert.equal(o.code, 200); assert.equal(o.rol, 'carlos');
  const a = await call('7070', 'caja', { by: 'Carlos', op: 'save', type: 'gasto', concept: 'Prueba', budget: 1000, amount: 500 });
  assert.equal(a.code, 200, JSON.stringify(a));
  const id = a.caja.items[0].id;
  assert.equal((await call('7070', 'caja', { by: 'Carlos', op: 'save', id, type: 'gasto', concept: 'Prueba', budget: 1000, amount: 700 })).caja.items[0].amount, 700);
  assert.ok((await call('7070', 'caja', { by: 'Carlos', op: 'delete', id })).caja.items[0].deletedAt);
});

test('Carlos no cambia el evento, el equipo, las claves ni el regalo, y no revela la temporada', async () => {
  for (const p of ['edition', 'qr', 'equipo', 'staffkey', 'revelar', 'regalo']) assert.equal((await call('7070', p, { on: true, key: 'otra-clave' })).code, 403, p);
});

test('Juan sigue entrando a todo y la clave del equipo no entra al panel', async () => {
  assert.equal((await call('9090', 'overview')).rol, 'juan');
  assert.equal((await call('9090', 'revelar', { on: false })).code, 200);
  assert.equal((await call('8080', 'overview')).code, 401);
  process.env.CARLOS_CLAVE = ''; assert.equal((await call('', 'overview')).code, 401); assert.equal((await call('7070', 'overview')).code, 401);
  process.env.CARLOS_CLAVE = '8080'; assert.equal((await call('8080', 'overview')).code, 401);
});
