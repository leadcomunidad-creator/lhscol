// Pruebas de la entrada a La casa por rol. Ejecutar: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.VISION_ADMIN_KEY = 'clave-de-prueba';
process.env.JUAN_CLAVE = '9090';
process.env.EQUIPO_CLAVE = '8080';
const CASA = {
  eventos: [{ id: 'a', n: 'Evento', f: '2099-01-01', pendiente: 'nota interna', cosas: [{ k: 'plan', staff: true }, { k: 'inscripciones' }] }],
  temporadas: [{ anio: 2026, n: 'Pública' }, { anio: 2099, n: 'Secreta', revela: '2099-01-01', estado: 'Pronto' }],
  identidad: { lema: 'x' }, mapa: [{ g: 'Base' }], fechas: [['2099-01-01', 'x']], paneles: [['P', 'd', '/p']]
};
globalThis.__casaTestStore = { getWithMetadata: async (k) => k === 'actual' ? { data: CASA } : k === 'exp/navidad' ? { data: '<h1>EXP</h1>' } : k === 'img/vision-escenario' ? { data: new Uint8Array([255, 216, 255]).buffer } : null };
const { default: handler } = await import('../netlify/functions/equipo.mjs');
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
  const r = await call('8080', '/api/equipo/exp/navidad');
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
