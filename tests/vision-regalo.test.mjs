// Pruebas del regalo para quienes ingresaron y de la búsqueda por celular (17-12-2026)
// Mismo almacenamiento simulado de vision.test.mjs
// que imita las escrituras condicionales (ETag) de Netlify Blobs.
// Ejecutar: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const data = new Map();
const etagOf = (v) => '"' + createHash('sha1').update(typeof v === 'string' ? v : Buffer.from(v)).digest('hex') + '"';
const delay = () => new Promise((r) => setTimeout(r, Math.random() * 15));
const mkStore = (ns) => ({
  async getWithMetadata(key, { type } = {}) {
    await delay(); const v = data.get(ns + key); if (v === undefined) return null;
    return { data: type === 'arrayBuffer' ? v.buf : JSON.parse(v.s), etag: etagOf(v.s ?? v.buf), metadata: v.meta || {} };
  },
  async setJSON(key, value, opts = {}) {
    await delay();
    const cur = data.get(ns + key);
    if (opts.onlyIfNew && cur !== undefined) return { modified: false };
    if (opts.onlyIfMatch && (cur === undefined || etagOf(cur.s) !== opts.onlyIfMatch)) return { modified: false };
    const s = JSON.stringify(value); data.set(ns + key, { s }); return { modified: true, etag: etagOf(s) };
  },
  async set(key, buf, { metadata } = {}) { data.set(ns + key, { buf, meta: metadata }); return { modified: true }; },
});
globalThis.__visionTestStore = mkStore('v:');
globalThis.__mesaTestStore = mkStore('m:');
await globalThis.__mesaTestStore.setJSON('config/mesas', { mesas: ['Juan y Lili', 'Daniela y Esteban'] });
process.env.VISION_ADMIN_KEY = 'clave-de-prueba';
const { default: handler } = await import('../netlify/functions/vision.mjs');
const K = { 'x-admin-key': 'clave-de-prueba' };
async function call(path, { method = 'GET', body, raw, headers = {} } = {}) {
  const init = { method, headers: { 'content-type': raw ? 'application/octet-stream' : 'application/json', ...headers } };
  if (raw) init.body = raw; else if (body) init.body = JSON.stringify(body);
  const res = await handler(new Request('http://x/api/vision' + path, init), { ip: '1.2.3.4' });
  const ct = res.headers.get('content-type') || '';
  return ct.includes('json') ? { code: res.status, ...(await res.json()) } : { code: res.status, ct, buf: await res.arrayBuffer() };
}
const S = { 'x-staff-key': encodeURIComponent('montaña-2027') };
const ov = async () => (await call('/admin/overview', { headers: K })).edition;

test('regalo: enlace y mensaje privados, solo con la clave del panel; los fondos, solo en la boleta de quien ingresó', async () => {
  process.env.VISION_TEMPORADA = 'Nombre de prueba';
  await call('/admin/staffkey', { method: 'POST', headers: K, body: { key: 'montaña-2027' } });
  const add = await call('/admin/add', { method: 'POST', headers: K, body: { phone: '3157778899', adults: [{ firstName: 'Lucía', lastName: 'Mora' }], children: [] } });
  const lucia = add.group.attendees[0];
  await call('/staff/scan', { method: 'POST', headers: S, body: { code: lucia.ticket.code, station: 'ingreso', by: 'Ana' } });
  const URL_ = 'https://drive.google.com/drive/folders/prueba';
  assert.equal((await call('/admin/regalo', { method: 'POST', body: { url: URL_ } })).code, 401);
  assert.equal((await call('/admin/regalo', { method: 'POST', headers: K, body: { url: 'http://x' } })).error, 'url');
  assert.equal((await call('/admin/regalo', { method: 'POST', headers: K, body: { message: 'Gracias, sin enlace' } })).error, 'message');
  const r = await call('/admin/regalo', { method: 'POST', headers: K, body: { url: URL_, message: 'Gracias.\nDescárgalos aquí: [ENLACE]' } });
  assert.equal(r.gift.url, URL_);
  assert.equal((await ov()).gift.message, 'Gracias.\nDescárgalos aquí: [ENLACE]');
  // Ni la página pública ni la boleta llevan el enlace o el mensaje.
  for (const x of [await call('/event'), await call('/t/' + lucia.ticket.token)]) {
    const j = JSON.stringify(x); assert.ok(!j.includes('drive.google') && !j.includes('gift') && !j.includes('Gracias.'), j.slice(0, 80));
  }
  assert.equal((await call('/t/' + lucia.ticket.token)).regalo, true);
  const no = await call('/admin/add', { method: 'POST', headers: K, body: { phone: '3001112222', adults: [{ firstName: 'Iván', lastName: 'Ruiz' }, { firstName: 'Eva', lastName: 'Ruiz' }], children: [] } });
  const [ivan, eva] = no.group.attendees;
  assert.equal((await call('/t/' + ivan.ticket.token)).regalo, false);
  // «Sí estuvo»: se marca a mano desde el panel y solo cambia esa persona.
  await call('/admin/checkin', { method: 'POST', headers: K, body: { groupId: no.group.id, attendeeId: ivan.id, value: true } });
  assert.equal((await call('/t/' + ivan.ticket.token)).regalo, true);
  assert.equal((await call('/t/' + eva.ticket.token)).regalo, false);
});

test('regalo: el texto de base toma el nombre de Netlify solo después de revelar, se puede cambiar y se marca enviado', async () => {
  process.env.VISION_TEMPORADA = 'Nombre de prueba';
  // Antes de revelar, el texto de base no lleva el nombre ni en el panel.
  await call('/admin/revelar', { method: 'POST', headers: K, body: { on: false } });
  assert.ok(!(await ov()).giftDefault.includes('Nombre de prueba'));
  await call('/admin/revelar', { method: 'POST', headers: K, body: { on: true } });
  const e = await ov();
  assert.match(e.giftDefault, /«Nombre de prueba»/);
  assert.match(e.giftDefault, /\[ENLACE\]/);
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(e.giftDefault), 'sin emojis');
  delete process.env.VISION_TEMPORADA;
  assert.ok(!(await ov()).giftDefault.includes('«'));
  const r = await call('/admin/regalo', { method: 'POST', headers: K, body: { message: 'Gracias.\r\nDescárgalos aquí: [ENLACE]' } });
  assert.equal(r.gift.message, 'Gracias.\nDescárgalos aquí: [ENLACE]');
  const add = await call('/admin/add', { method: 'POST', headers: K, body: { phone: '3001234567', adults: [{ firstName: 'Ana', lastName: 'Paz' }], children: [] } });
  const f = await call('/admin/flags', { method: 'POST', headers: K, body: { groupId: add.group.id, graciasAt: true } });
  assert.ok(f.group.graciasAt);
});

test('voluntarios: buscar por celular sin ver el número completo', async () => {
  await call('/admin/staffkey', { method: 'POST', headers: K, body: { key: 'montaña-2027' } });
  await call('/admin/add', { method: 'POST', headers: K, body: { phone: '3209876543', adults: [{ firstName: 'Rosa', lastName: 'Vélez' }], children: [] } });
  const q = (x) => call('/staff/search', { method: 'POST', headers: S, body: { q: x } });
  for (const x of ['6543', '320 987 6543', '+57 320 987 6543', '98765']) {
    const r = await q(x);
    assert.equal(r.groups.length, 1, x);
    assert.equal(r.groups[0].responsible, 'Rosa Vélez');
    assert.equal(r.groups[0].phoneHint, '•••• 6543');
    assert.ok(!/3209876543|987654/.test(JSON.stringify(r)), 'no sale el número completo');
  }
  assert.equal((await q('654')).groups.length, 0);          // menos de 4 dígitos: no busca
  assert.equal((await q('0000')).groups.length, 0);
  // Por nombre sigue igual y sin pista del celular.
  const n = await q('rosa velez');
  assert.equal(n.groups.length, 1);
  assert.ok(!('phoneHint' in n.groups[0]));
  // Sin clave de voluntarios no busca.
  assert.equal((await call('/staff/search', { method: 'POST', body: { q: '6543' } })).code, 401);
});

test('pantalla de voluntarios: textos de la búsqueda', () => {
  const html = readFileSync(new URL('../vision/entregas/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('Sin boleta: nombre o celular'));
  assert.ok(html.includes('No está inscrito. Avisa a Carlos.'));
  assert.ok(!html.includes('mesa de inscripción'));
});

test('panel: «Enviar regalo» solo en grupos con ingreso y con el mensaje guardado', async () => {
  const html = readFileSync(new URL('../vision/admin/index.html', import.meta.url), 'utf8');
  assert.match(html, /giftReady\(\) && wentIn\(g\)/);
  assert.match(html, /function giftReady\(\)\{ return !!\(E && E\.gift && E\.gift\.message\); \}/);
  assert.match(html, /function wentIn\(g\)\{ return g\.eff === 'aprobado' && g\.attendees\.some\(function\(a\)\{ return a\.attended; \}\); \}/);
  const boleta = readFileSync(new URL('../vision/boleta/index.html', import.meta.url), 'utf8');
  assert.match(boleta, /if \(x\.regalo\) regalo\(\);/);
  assert.match(boleta, /id="regalo" hidden/);
  assert.match(html, /boleta\/\?t=' \+ a\.ticket\.token \+ '#regalo'/);
});
