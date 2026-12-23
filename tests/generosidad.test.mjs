// Pruebas de GENEROSIDAD con almacenamiento simulado. Ejecutar: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

const data = new Map();
globalThis.__generosidadTestStore = {
  async set(k, buf, { metadata } = {}) { data.set(k, { data: buf, metadata }); },
  async setJSON(k, v) { data.set(k, { data: JSON.stringify(v) }); },
  async getWithMetadata(k, { type } = {}) {
    const v = data.get(k);
    return v ? { data: type === 'json' ? JSON.parse(v.data) : v.data, metadata: v.metadata || {} } : null;
  },
  async list({ prefix }) { return { blobs: [...data.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
};
process.env.VISION_ADMIN_KEY = 'clave-de-prueba';
const { default: handler } = await import('../netlify/functions/generosidad.mjs');

let caido = false;
const doc = (id, nombre, precio, abierto = true) => ({ name: 'x/catalogo/' + id, fields: { nombre: { stringValue: nombre }, precio: { integerValue: String(precio) }, abierto: { booleanValue: abierto } } });
globalThis.__cursosTestFetch = async () => { if (caido) throw new Error('sin red'); return Response.json({ documents: [doc('metanoia', 'Protocolo Metanoia', 100000), doc('cerrado', 'Cerrado', 50000, false)] }); };

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
const send = (campos, bytes = png) => {
  const fields = { nombre: 'Prueba Uno', whatsapp: '300 123 4567', ...campos };
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  if (bytes) f.set('archivo', new Blob([bytes]), 'comprobante.png');
  return handler(new Request('http://x/api/generosidad', { method: 'POST', body: f }));
};
const admin = (path, init = {}, key = 'clave-de-prueba') =>
  handler(new Request('http://x/api/generosidad/admin' + path, { ...init, headers: { 'x-admin-key': key } }));

test('rechaza envíos incompletos o con archivo no permitido', async () => {
  assert.equal((await send({ para: 'Donación', valor: '' })).status, 400);
  assert.equal((await send({ para: 'Donación', valor: '$50.000' }, null)).status, 400);
  assert.equal((await send({ para: 'Donación', valor: '$50.000' }, new TextEncoder().encode('<html>'))).status, 400);
  assert.equal(data.size, 0);
});

test('guarda el comprobante y solo el panel con clave lo ve', async () => {
  assert.equal((await send({ para: 'El Coffee', detalle: 'Libros', valor: '$50.000', nombre: 'Prueba <b>' })).status, 200);
  assert.equal((await admin('', {}, 'mala')).status, 401);
  const { items } = await (await admin('')).json();
  assert.equal(items.length, 1);
  assert.equal(items[0].amount, 50000);
  assert.equal(items[0].detalle, 'Libros');
  assert.equal(items[0].name, 'Prueba b');
  const file = await admin('/file/' + items[0].id);
  assert.equal(file.headers.get('content-type'), 'image/png');
  assert.equal((await admin('/file/' + items[0].id, {}, '')).status, 401);
  const r = await (await admin('/' + items[0].id, { method: 'POST', body: JSON.stringify({ status: 'revisado', amount: '60000' }) })).json();
  assert.equal(r.item.status, 'revisado');
  assert.equal(r.item.amount, 60000);
});

test('el campo trampa no guarda nada', async () => {
  const before = data.size;
  assert.equal((await send({ valor: '50000', web: 'spam' })).status, 200);
  assert.equal(data.size, before);
});

test('Carlos revisa los aportes con su clave; el equipo no', async () => {
  process.env.CARLOS_CLAVE = '7070'; process.env.EQUIPO_CLAVE = '8080';
  assert.equal((await admin('', {}, '7070')).status, 200);
  assert.equal((await admin('', {}, '8080')).status, 401);
});

test('siempre exige el concepto y su detalle', async () => {
  const before = data.size;
  assert.equal((await send({ valor: '$50.000' })).status, 400);
  assert.equal((await send({ para: 'Otra cosa', valor: '$50.000' })).status, 400);
  assert.equal((await send({ para: 'El Coffee', valor: '$50.000' })).status, 400);
  assert.equal((await send({ para: 'El College', detalle: 'Libros', valor: '$50.000' })).status, 400);
  assert.equal((await send({ para: 'Evento', detalle: ' ', valor: '$50.000' })).status, 400);
  assert.equal(data.size, before);
  const { items } = await (await admin('')).json();
  const cambio = (para, detalle) => admin('/' + items[0].id, { method: 'POST', body: JSON.stringify({ para, detalle }) });
  assert.equal((await cambio('inventado')).status, 400);
  assert.equal((await (await cambio('El College', 'STARS')).json()).item.detalle, 'STARS');
  assert.equal((await (await cambio('Evento', 'Oxígeno')).json()).item.detalle, 'Oxígeno');
});

test('exige nombre, WhatsApp y el precio exacto del curso', async () => {
  const c = { para: 'El College', detalle: 'THE WAY', curso: 'metanoia', valor: '$100.000' };
  caido = true;
  assert.equal((await send(c)).status, 200); // si THE WAY no responde, el pago no se pierde
  caido = false;
  const lista = await (await handler(new Request('http://x/api/generosidad/cursos'))).json();
  assert.deepEqual(lista.cursos.map((x) => x.id), ['metanoia']); // solo los abiertos
  assert.equal((await send({ ...c, curso: '' })).status, 400);
  assert.equal((await send({ ...c, curso: 'cerrado', valor: '$50.000' })).status, 400);
  assert.equal((await send({ ...c, nombre: '' })).status, 400);
  assert.equal((await send({ ...c, whatsapp: '123' })).status, 400);
  assert.equal((await send({ ...c, valor: '$50.000' })).status, 400);
  assert.equal((await send(c)).status, 200);
  const { items } = await (await admin('')).json();
  const p = items.find((i) => i.detalle === 'THE WAY · Protocolo Metanoia');
  assert.equal(p.curso, 'metanoia');
  assert.equal(p.whatsapp, '573001234567');
  assert.equal(items.filter((i) => i.huella === p.huella).length, 3); // el mismo comprobante, repetido
});

test('la plata sin identificar se une a su pago y se puede deshacer', async () => {
  const post = async (path, body, key) => { const r = await admin(path, { method: 'POST', body: JSON.stringify(body) }, key); return { status: r.status, ...(await r.json()) }; };
  assert.equal((await post('/nuevo', { amount: '70000', at: '2026-12-23T10:42:00-05:00' }, 'mala')).status, 401);
  assert.equal((await post('/nuevo', { amount: '70000' })).status, 400);
  const plata = (await post('/nuevo', { amount: '$70.000', at: '2026-12-23T10:42:00-05:00', nota: 'QR' })).item;
  assert.equal((await post('/' + plata.id, { status: 'revisado' })).status, 400); // sin dueño no se confirma
  await send({ para: 'Donación', valor: '70000' }); await send({ para: 'Donación', valor: '71000' });
  const ver = async () => (await (await admin('')).json()).items;
  const pago = (await ver()).find((i) => i.amount === 70000 && !i.manual), otro = (await ver()).find((i) => i.amount === 71000);
  assert.equal((await post('/' + otro.id + '/cruzar', { con: plata.id })).status, 400);
  assert.equal((await post('/' + pago.id + '/cruzar', { con: plata.id })).status, 200);
  assert.equal((await post('/' + pago.id + '/cruzar', { con: plata.id })).status, 400);
  const estado = async (id) => (await ver()).find((i) => i.id === id).status;
  assert.deepEqual([await estado(pago.id), await estado(plata.id)], ['revisado', 'cruzado']);
  await post('/' + pago.id, { status: 'nuevo' });
  assert.deepEqual([await estado(pago.id), await estado(plata.id)], ['nuevo', 'sinid']);
  assert.equal((await post('/' + plata.id, { name: 'Ana', para: 'Donación', status: 'revisado' })).status, 200);
});
