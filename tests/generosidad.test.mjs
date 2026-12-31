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
  assert.equal((await cambio('El College', 'STARS')).status, 400);
  assert.equal((await (await cambio('El Coffee', 'Merch')).json()).item.detalle, 'Merch');
});

test('exige nombre y WhatsApp, y reconoce un comprobante repetido', async () => {
  const c = { para: 'Donación', valor: '$90.000' };
  assert.equal((await send({ ...c, nombre: '' })).status, 400);
  assert.equal((await send({ ...c, whatsapp: '123' })).status, 400);
  await send(c); await send(c);
  const p = (await (await admin('')).json()).items.filter((i) => i.amount === 90000);
  assert.equal(p[0].whatsapp, '573001234567');
  assert.equal(p[0].huella, p[1].huella);
});

test('«Evento» solo existe cuando Juan o Carlos lo abren', async () => {
  const abiertos = async () => (await (await handler(new Request('http://x/api/generosidad/eventos'))).json()).eventos;
  const mover = async (nombre, abierto, key) => (await admin('/eventos', { method: 'POST', body: JSON.stringify({ nombre, abierto }) }, key)).status;
  const pago = { para: 'Evento', detalle: 'Visión 2028', valor: '$40.000' };
  assert.deepEqual(await abiertos(), []);
  assert.equal((await send(pago)).status, 400);
  assert.equal(await mover('Visión 2028', true, '8080'), 401); // el equipo no
  assert.equal(await mover('Visión 2028', true, '7070'), 200); // Carlos sí
  assert.deepEqual(await abiertos(), ['Visión 2028']);
  assert.equal((await send(pago)).status, 200);
  assert.equal(await mover('visión 2028', false), 200);
  assert.deepEqual(await abiertos(), []);
  assert.equal((await send(pago)).status, 200); // quien ya había transferido termina de enviar
  assert.equal(await mover('No existe', false), 404);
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

test('primero queda registrada la persona y después llega el comprobante', async () => {
  const inicio = async (b) => { const r = await handler(new Request('http://x/api/generosidad/inicio', { method: 'POST', body: JSON.stringify(b) })); return { status: r.status, ...(await r.json()) }; };
  const uno = async (id) => (await (await admin('')).json()).items.find((i) => i.id === id);
  const poner = (id, b) => admin('/' + id, { method: 'POST', body: JSON.stringify(b) });
  const d = { para: 'Donación', valor: '$33.000', nombre: 'Marta Prueba', whatsapp: '3001234567' };
  for (const k of ['para', 'valor', 'nombre', 'whatsapp']) assert.equal((await inicio({ ...d, [k]: '' })).status, 400);
  const { id } = await inicio(d);
  assert.deepEqual([(await uno(id)).status, (await uno(id)).name], ['iniciado', 'Marta Prueba']); // aunque nunca envíe el comprobante
  assert.equal((await inicio({ ...d, valor: '$34.000', id })).id, id); // «Cambiar» no crea otro
  assert.equal((await uno(id)).amount, 34000);
  assert.equal((await send({ ...d, valor: '$34.000', id })).status, 200);
  assert.deepEqual([(await uno(id)).status, (await uno(id)).sinComp], ['nuevo', undefined]);
  assert.notEqual((await inicio({ ...d, id })).id, id); // uno ya enviado no se puede pisar
  const otro = (await inicio(d)).id;
  await poner(otro, { status: 'revisado', amount: '35000' }); await send({ ...d, id: otro });
  const o = await uno(otro);
  assert.deepEqual([o.status, o.amount, !!o.huella], ['revisado', 35000, true]); // confirmado sin comprobante: solo se agrega el archivo
});

test('STARS: la zona se abre al confirmar, suma un mes y se cierra al deshacer', async () => {
  const cuenta = 'a'.repeat(64);
  const estado = async (c = cuenta) => (await handler(new Request('http://x/api/generosidad/stars/' + c))).json();
  const poner = (id, b) => admin('/' + id, { method: 'POST', body: JSON.stringify(b) });
  assert.equal((await send({ para: 'STARS', detalle: 'Cada mes', valor: '$50.000' })).status, 400);
  assert.equal((await send({ para: 'STARS', detalle: 'Anual', valor: '$50.000', cuenta })).status, 400);
  assert.equal((await handler(new Request('http://x/api/generosidad/stars/abc'))).status, 400);
  assert.deepEqual([(await estado()).activa, (await estado()).pendiente], [false, false]);
  const ini = await handler(new Request('http://x/api/generosidad/inicio', { method: 'POST', body: JSON.stringify({ para: 'STARS', detalle: 'Cada mes', valor: '50000', nombre: 'Estrella Uno', whatsapp: '3001234567', cuenta }) }));
  assert.equal(ini.headers.get('access-control-allow-origin'), '*');
  const { id } = await ini.json();
  assert.equal((await estado()).pendiente, false);
  assert.equal((await send({ id, para: 'STARS', detalle: 'Cada mes', valor: '$50.000', cuenta })).status, 200);
  let e = await estado();
  assert.deepEqual([e.activa, e.pendiente, e.cada, e.valor], [false, true, 'Cada mes', 50000]);
  assert.equal(JSON.stringify(e).includes('Estrella'), false);
  await poner(id, { status: 'revisado' });
  e = await estado(); const uno = e.hasta;
  assert.equal(e.activa, true);
  const dias = (new Date(uno) - Date.now()) / 864e5;
  assert.ok(dias > 27.9 && dias < 31.1);
  await poner(id, { name: 'Estrella Dos' }); // corregir un dato no regala días
  assert.equal((await estado()).hasta, uno);
  await send({ para: 'STARS', detalle: 'Una vez', valor: '$20.000', cuenta }, new Uint8Array([...png, 77]));
  const { items } = await (await admin('')).json();
  const dos = items.find((i) => i.cuenta === cuenta && i.status === 'nuevo');
  await poner(dos.id, { status: 'revisado' });
  assert.ok((new Date((await estado()).hasta) - new Date(uno)) / 864e5 > 27.9);
  await poner(dos.id, { status: 'nuevo' });
  assert.equal((await estado()).hasta, uno);
  await poner(id, { status: 'nuevo' });
  assert.equal((await estado()).activa, false);
  assert.equal((await estado('b'.repeat(64))).activa, false);
  // Cruzar con plata sin identificar también abre la zona
  const { item } = await (await admin('/nuevo', { method: 'POST', body: JSON.stringify({ amount: '50000', at: new Date().toISOString() }) })).json();
  assert.equal((await admin('/' + id + '/cruzar', { method: 'POST', body: JSON.stringify({ con: item.id }) })).status, 200);
  assert.equal((await estado()).activa, true);
});
