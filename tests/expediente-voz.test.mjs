// Pruebas de los audios del lector del expediente (voz de Algieba) detrás de la clave. Ejecutar: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.VISION_ADMIN_KEY = 'clave-de-prueba';
process.env.JUAN_CLAVE = '9090';
process.env.EQUIPO_CLAVE = '8080';
const MP3 = new Uint8Array([73, 68, 51, 4, 0, 0, 0, 0, 0, 9, 1, 2, 3, 4, 5, 6]);
const datos = {
  'exp/vision': '<html><head><script>window.VOZ={"carpeta":"audio/","archivos":{"a1b2c3d4-1f":"a1b2c3d4-1f.mp3"}};</script></head><body>EXP</body></html>',
  'exp/sinvoz': '<html><head></head><body>VIEJO</body></html>',
  'exp/vision/audio/a1b2c3d4-1f.mp3': MP3.buffer,
  'exp/privado': '<html><head><script>window.VOZ={"carpeta":"audio/","archivos":{}};</script></head><body>SOLO JUAN</body></html>',
  'exp/privado/audio/a1b2c3d4-1f.mp3': MP3.buffer,
  actual: { eventos: [{ id: 'v', cosas: [{ k: 'plan', staff: true, exp: 'vision' }, { k: 'expediente', exp: 'privado' }] }],
    temporadas: [{ anio: 2026, mensajes: [{ t: 'Uno', expPriv: 'privado', links: {} }, { t: 'Dos', soloJuan: true, links: {} }] }] },
};
globalThis.__casaTestStore = { getWithMetadata: async (k) => (k in datos ? { data: datos[k] } : null) };
const { default: handler, carpetaVoz } = await import('../netlify/functions/equipo.mjs');
const call = (ruta, h = {}) => handler(new Request('https://casa.test' + ruta, { headers: h }));
const conClave = (k) => ({ 'x-equipo-key': k });

test('el expediente sale con la carpeta de audios firmada (Juan y equipo); sin clave, nada', async () => {
  assert.equal((await call('/api/equipo/exp/vision')).status, 401);
  for (const k of ['9090', '8080']) {
    const html = await (await call('/api/equipo/exp/vision', conClave(k))).text();
    assert.match(html, /window\.VOZ\.carpeta="https:\/\/casa\.test\/api\/equipo\/voz\/vision\/\d{10}\.[je]\.[0-9a-f]{32}\/"/);
    assert.ok(html.indexOf('window.VOZ={') < html.indexOf('window.VOZ.carpeta='), 'el cambio va después de VOZ');
  }
});

test('un expediente sin lector sale igual que antes', async () => {
  assert.equal(await (await call('/api/equipo/exp/sinvoz', conClave('9090'))).text(), datos['exp/sinvoz']);
});

test('con la dirección firmada el audio suena, entero o por partes', async () => {
  const base = carpetaVoz('https://casa.test', 'vision').replace('https://casa.test', '');
  const r = await call(base + 'a1b2c3d4-1f.mp3');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'audio/mpeg');
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), MP3);
  const p = await call(base + 'a1b2c3d4-1f.mp3', { range: 'bytes=4-7' });
  assert.equal(p.status, 206);
  assert.equal(p.headers.get('content-range'), 'bytes 4-7/16');
  assert.deepEqual([...new Uint8Array(await p.arrayBuffer())], [0, 0, 0, 0]);
  assert.equal((await call(base + 'a1b2c3d4-1f.mp3', { range: 'bytes=99-' })).status, 416);
  assert.equal((await call(base + 'ffffffff-1.mp3')).status, 404);
});

test('firma vencida, falsa o de otro expediente: no hay audio', async () => {
  const vieja = carpetaVoz('', 'vision', Date.now() - 13 * 3600 * 1000);
  assert.equal((await call(vieja + 'a1b2c3d4-1f.mp3')).status, 403);
  const buena = carpetaVoz('', 'vision');
  const falsa = buena.replace(/\.([0-9a-f])/, (m, c) => '.' + (c === '0' ? '1' : '0'));
  assert.equal((await call(falsa + 'a1b2c3d4-1f.mp3')).status, 403);
  assert.equal((await call(buena.replace('/vision/', '/sinvoz/') + 'a1b2c3d4-1f.mp3')).status, 403);
  assert.equal((await call('/api/equipo/voz/vision/1234/a1b2c3d4-1f.mp3')).status, 403);
});

test('solo se piden audios con nombre de huella', async () => {
  const base = carpetaVoz('', 'vision');
  assert.equal((await call(base + '..%2Factual')).status, 400);
  assert.equal((await call(base + 'actual')).status, 400);
});

test('equipo: solo abre los expedientes de sus cosas; lo de Juan da 403 (también los audios)', async () => {
  assert.equal((await call('/api/equipo/exp/privado', conClave('8080'))).status, 403);
  assert.equal((await call('/api/equipo/exp/vision', conClave('8080'))).status, 200);
  const html = await (await call('/api/equipo/exp/privado', conClave('9090'))).text();
  assert.match(html, /SOLO JUAN/);
  const deEquipo = carpetaVoz('', 'privado', Date.now(), 'equipo');
  assert.equal((await call(deEquipo + 'a1b2c3d4-1f.mp3')).status, 403);
  assert.equal((await call(carpetaVoz('', 'privado') + 'a1b2c3d4-1f.mp3')).status, 200);
  assert.equal((await call(carpetaVoz('', 'vision', Date.now(), 'equipo') + 'a1b2c3d4-1f.mp3')).status, 200);
  const hEq = await (await call('/api/equipo/exp/vision', conClave('8080'))).text();
  assert.match(hEq, /voz\/vision\/\d{10}\.e\./);
});

test('equipo: la casa llega sin lo de Juan; Juan la recibe completa', async () => {
  const eq = (await (await call('/api/equipo/casa', conClave('8080'))).json()).casa;
  assert.deepEqual(eq.eventos[0].cosas.map((c) => c.k), ['plan']);
  assert.deepEqual(eq.temporadas[0].mensajes.map((m) => m.t), ['Uno']);
  assert.ok(!('expPriv' in eq.temporadas[0].mensajes[0]));
  const ju = (await (await call('/api/equipo/casa', conClave('9090'))).json()).casa;
  assert.equal(ju.temporadas[0].mensajes.length, 2);
  assert.equal(ju.eventos[0].cosas.length, 2);
});
