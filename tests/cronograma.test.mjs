// Pruebas del CRONOGRAMA DEL AÑO con almacenamiento simulado. Ejecutar: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

const data = new Map();
globalThis.__cronTestStore = {
  async setJSON(k, v) { data.set(k, JSON.stringify(v)); },
  async getWithMetadata(k, { type } = {}) {
    const v = data.get(k);
    return v ? { data: type === 'json' ? JSON.parse(v) : v, metadata: {} } : null;
  },
};
process.env.VISION_ADMIN_KEY = 'clave-de-prueba';
process.env.JUAN_CLAVE = '4321';
process.env.EQUIPO_CLAVE = '8765';
const { default: handler } = await import('../netlify/functions/cronograma.mjs');
const call = (path, init = {}, key = '4321') =>
  handler(new Request('http://x/api/cronograma' + path, { ...init, headers: { 'x-equipo-key': encodeURIComponent(key), 'content-type': 'application/json' } }));
const poner = (id, hecho, key) => call('/hecho', { method: 'POST', body: JSON.stringify({ id, hecho }) }, key);

const CRON = {
  ano: 2027,
  dias: [
    { id: 'dom-2027-01-24', fecha: '2027-01-24', tipo: 'domingo', experiencia: true, predica: 'J',
      pasos: ['Mensaje listo', 'Expediente', 'Pantalla'], batuta: true, recorte: { orden: 2 },
      cosas: [{ k: 'expediente', n: 'Expediente del mensaje', equipo: false }, { k: 'plan', n: 'Plan del equipo', equipo: true }] },
    { id: 'fest-2027-01-11', fecha: '2027-01-11', tipo: 'festivo', nombre: 'Reyes Magos' },
  ],
};

test('sin clave o con clave mala no se ve nada', async () => {
  assert.equal((await call('', {}, '')).status, 401);
  assert.equal((await call('', {}, '0000')).status, 401);
  assert.equal((await poner('dom-2027-01-24#0', true, '0000')).status, 401);
});

test('sin cronograma cargado avisa', async () => {
  assert.equal((await call('')).status, 404);
});

test('Juan ve todo y marca y desmarca', async () => {
  data.set('actual', JSON.stringify(CRON));
  let r = await (await call('')).json();
  assert.equal(r.rol, 'juan');
  assert.equal(r.cron.dias[0].pasos.length, 3);
  assert.equal(r.cron.dias[0].cosas.length, 2);
  assert.equal((await poner('dom-2027-01-24#2', true)).status, 200);
  assert.equal((await poner('dom-2027-01-24#0', true, 'clave-de-prueba')).status, 200);
  r = await (await call('')).json();
  assert.ok(r.hechos['dom-2027-01-24#2'] && r.hechos['dom-2027-01-24#0']);
  await poner('dom-2027-01-24#2', false);
  r = await (await call('')).json();
  assert.equal(r.hechos['dom-2027-01-24#2'], undefined);
});

test('el equipo ve el calendario sin casillas ni marcas, y no puede marcar', async () => {
  const r = await (await call('', {}, '8765')).json();
  assert.equal(r.rol, 'equipo');
  assert.equal(r.cron.dias.length, 2);
  assert.equal(r.cron.dias[0].pasos, undefined);
  assert.equal(r.cron.dias[0].batuta, undefined);
  assert.equal(r.cron.dias[0].recorte, undefined);
  assert.deepEqual(r.cron.dias[0].cosas.map((c) => c.k), ['plan']);
  assert.deepEqual(r.hechos, {});
  assert.equal((await poner('dom-2027-01-24#1', true, '8765')).status, 403);
});

test('rechaza casillas raras o que no existen', async () => {
  assert.equal((await poner('../x', true)).status, 400);
  assert.equal((await poner('dom-2027-01-24', true)).status, 400);
  assert.equal((await poner('dom-2027-01-24#3', true)).status, 404);
  assert.equal((await poner('fest-2027-01-11#0', true)).status, 404);
  assert.equal((await poner('no-existe#0', true)).status, 404);
});
