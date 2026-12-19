// Pruebas de la entrada a La casa por rol. Ejecutar: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.VISION_ADMIN_KEY = 'clave-de-prueba';
process.env.JUAN_CLAVE = '9090';
process.env.EQUIPO_CLAVE = '8080';
process.env.CARLOS_CLAVE = '7070';
const CASA = {
  eventos: [{ id: 'a', n: 'Evento', f: '2099-01-01', pendiente: 'nota interna', cosas: [{ k: 'plan', staff: true }, { k: 'inscripciones' }] }],
  temporadas: [{ anio: 2026, n: 'Pública' }, { anio: 2099, n: 'Secreta', revela: '2099-01-01', estado: 'Pronto' }],
  identidad: { lema: 'x' }, mapa: [{ g: 'Base' }], fechas: [['2099-01-01', 'x']], paneles: [['P', 'd', '/p']]
};
const marcas = new Map();
globalThis.__casaTestStore = {
  setJSON: async (k, v) => { marcas.set(k, v); },
  delete: async (k) => { marcas.delete(k); },
  list: async ({ prefix }) => ({ blobs: [...marcas.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
  getWithMetadata: async (k) => k === 'actual' ? { data: CASA } : k === 'exp/navidad' ? { data: '<h1>EXP</h1>' } : k === 'img/vision-escenario' ? { data: new Uint8Array([255, 216, 255]).buffer } : null };
const { default: handler, CHEQUEO } = await import('../netlify/functions/equipo.mjs');
const call = (key, ruta = '/api/equipo') => handler(new Request('http://x' + ruta, { headers: key == null ? {} : { 'x-equipo-key': key } }));

test('sin clave o con clave mala no entra nadie', async () => {
  assert.equal((await call()).status, 401);
  assert.equal((await call('1234')).status, 401);
});

test('la clave dice si entra Juan o el equipo', async () => {
  assert.equal((await (await call('8080')).json()).rol, 'equipo');
  assert.equal((await (await call('9090')).json()).rol, 'juan');
  assert.equal((await (await call('clave-de-prueba')).json()).rol, 'juan');
});

test('Juan recibe toda La casa', async () => {
  const r = await (await call('9090', '/api/equipo/casa')).json();
  assert.equal(r.casa.identidad.lema, 'x');
  assert.equal(r.casa.eventos[0].cosas.length, 2);
});

test('el equipo solo recibe lo suyo, sin notas internas ni la temporada secreta', async () => {
  const r = await (await call('8080', '/api/equipo/casa')).json();
  assert.equal(r.casa.identidad, null);
  assert.deepEqual(r.casa.mapa, []);
  assert.deepEqual(r.casa.paneles, []);
  assert.equal(r.casa.eventos[0].cosas.length, 1);
  assert.equal(r.casa.eventos[0].pendiente, undefined);
  assert.equal(r.casa.temporadas[1].n, 'Se revela pronto');
  assert.equal((await call('1234', '/api/equipo/casa')).status, 401);
});

test('el expediente privado solo abre con clave', async () => {
  assert.equal((await call('1234', '/api/equipo/exp/navidad')).status, 401);
  // Ninguna cosa de equipo enlaza «navidad»: el equipo no lo abre; Juan sí.
  assert.equal((await call('8080', '/api/equipo/exp/navidad')).status, 403);
  const r = await call('9090', '/api/equipo/exp/navidad');
  assert.equal(r.status, 200);
  assert.equal(await r.text(), '<h1>EXP</h1>');
  assert.equal((await call('9090', '/api/equipo/exp/otro')).status, 404);
});

test('las imágenes privadas del equipo solo abren con clave', async () => {
  assert.equal((await call(null, '/api/equipo/img/vision-escenario')).status, 401);
  assert.equal((await call('1234', '/api/equipo/img/vision-escenario')).status, 401);
  const r = await call('8080', '/api/equipo/img/vision-escenario');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.equal(new Uint8Array(await r.arrayBuffer())[0], 255);
  assert.equal((await call('9090', '/api/equipo/img/no-existe')).status, 404);
  assert.equal((await call('9090', '/api/equipo/img/../actual')).status, 404);
});

const marcar = (key, body) => handler(new Request('http://x/api/equipo/chequeo', { method: 'POST', headers: key == null ? {} : { 'x-equipo-key': key }, body: typeof body === 'string' ? body : JSON.stringify(body) }));
const hechas = async (key) => (await (await call(key, '/api/equipo/chequeo')).json()).hechas;

test('la lista de chequeo es compartida: lo que uno marca lo ven todos', async () => {
  assert.deepEqual(await hechas('8080'), []);
  assert.equal((await marcar('8080', { id: 'brindis', hecho: true })).status, 200);
  assert.deepEqual(await hechas('9090'), ['brindis']);
  await Promise.all([marcar('9090', { id: 'sala', hecho: true }), marcar('8080', { id: 'teckel', hecho: true })]);
  assert.deepEqual((await hechas('8080')).sort(), ['brindis', 'sala', 'teckel']);
  for (const id of ['brindis', 'sala', 'teckel']) await marcar('8080', { id, hecho: false });
  assert.deepEqual(await hechas('8080'), []);
});

test('sin clave no se ve ni se marca la lista', async () => {
  assert.equal((await call(null, '/api/equipo/chequeo')).status, 401);
  assert.equal((await marcar('1234', { id: 'brindis', hecho: true })).status, 401);
  assert.equal(marcas.size, 0);
});

test('solo se aceptan las tareas de la lista y nada más se puede escribir', async () => {
  for (const b of [{ id: 'otra', hecho: true }, { id: '../../actual', hecho: true }, { id: 'brindis' }, { id: 'brindis', hecho: 'si' }, {}, 'null', 'x', '']) assert.equal((await marcar('8080', b)).status, 400);
  const otro = await handler(new Request('http://x/api/equipo/casa', { method: 'POST', headers: { 'x-equipo-key': '9090' }, body: '{}' }));
  assert.equal(otro.status, 405);
  assert.equal((await handler(new Request('http://x/api/equipo/chequeo', { method: 'DELETE', headers: { 'x-equipo-key': '9090' } }))).status, 405);
  assert.equal(marcas.size, 0);
});

test('las tareas de la página y las de la función son las mismas', async () => {
  const { readFile } = await import('node:fs/promises');
  const html = await readFile(new URL('../equipo/vision/index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/^ \['([a-z-]+)','(?:antes|sabado)',/gm)].map((m) => m[1]);
  assert.deepEqual(ids, CHEQUEO);
  assert.equal(new Set(ids).size, ids.length);
});

test('Carlos: lo del equipo, Inscripciones dentro de cada evento y Paneles', async () => {
  assert.equal((await (await call('7070')).json()).rol, 'carlos');
  const casa = async (k) => (await (await call(k, '/api/equipo/casa')).json()).casa;
  const c = await casa('7070'), e = await casa('8080');
  assert.deepEqual(c.eventos[0].cosas.map((x) => x.k), ['plan', 'inscripciones']);
  assert.deepEqual(e.eventos[0].cosas.map((x) => x.k), ['plan']);
  assert.deepEqual(c.paneles, CASA.paneles); assert.deepEqual(e.paneles, []);
  assert.equal(c.identidad, null); assert.equal(c.eventos[0].pendiente, undefined);
});

test('los expedientes son solo de Juan: ni enlaces ni acceso para el equipo o Carlos', async () => {
  const antes = JSON.stringify(CASA);
  CASA.eventos[0].cosas.push({ k: 'expediente', staff: true, exp: 'navidad' });
  CASA.temporadas[0].mensajes = [{ code: 'M1', t: 'Uno', expPriv: 'navidad', links: { Video: 'v', Expediente: 'https://x/secreto' } }];
  for (const k of ['7070', '8080']) {
    const c = (await (await call(k, '/api/equipo/casa')).json()).casa;
    assert.deepEqual(c.temporadas[0].mensajes[0].links, { Video: 'v' });
    assert.ok(!/xpediente|navidad|expPriv/.test(JSON.stringify(c)));
    assert.equal((await call(k, '/api/equipo/exp/navidad')).status, 403);
  }
  assert.ok((await (await call('9090', '/api/equipo/casa')).json()).casa.temporadas[0].mensajes[0].links.Expediente);
  assert.equal((await call('9090', '/api/equipo/exp/navidad')).status, 200);
  Object.assign(CASA, JSON.parse(antes));
});
