// LA SEMANA: tablero privado de Juan (/admin/semana).
// Todo pide la cabecera x-admin-key: la misma clave del panel de Visión (VISION_ADMIN_KEY; si no existe, MESA_ADMIN_KEY).
//   GET  /api/semana            La semana actual y lo que ya está marcado
//   POST /api/semana/hecho      Marcar o desmarcar { id, hecho }
//   GET  /api/semana/img/:k     Imagen de una pieza
// El contenido de cada semana no vive en el repositorio: se carga directamente en Netlify Blobs
// (almacén "semana-lhscol": "actual" = JSON de la semana, "img/<k>" = imágenes).

import { getStore } from '@netlify/blobs';
import { createHash, timingSafeEqual } from 'node:crypto';

export const config = { path: ['/api/semana', '/api/semana/*'] };

const store = () => globalThis.__semanaTestStore || getStore({ name: 'semana-lhscol', consistency: 'strong' });
const ID = /^[a-z0-9-]{1,40}$/i;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (status, message) => json({ ok: false, message }, status);

// Entra la clave del panel (VISION_ADMIN_KEY; si no existe, MESA_ADMIN_KEY) o la clave corta de Juan (JUAN_CLAVE).
async function checkKey(req) {
  const expected = process.env.VISION_ADMIN_KEY || process.env.MESA_ADMIN_KEY || '';
  const corta = process.env.JUAN_CLAVE || '';
  if (expected.length < 8 && corta.length < 4) return fail(503, 'Falta configurar la contraseña del panel en Netlify.');
  const h = (s) => createHash('sha256').update(s).digest();
  const given = h(req.headers.get('x-admin-key') || '');
  const ok = (k, min) => k.length >= min && timingSafeEqual(h(k), given);
  if (ok(expected, 8) || ok(corta, 4)) return null;
  await new Promise((r) => setTimeout(r, 600)); // frena los intentos al azar
  return fail(401, 'Contraseña incorrecta.');
}

async function actual() {
  const r = await store().getWithMetadata('actual', { type: 'json' });
  return r ? r.data : null;
}

async function leer() {
  const datos = await actual();
  if (!datos) return fail(404, 'Todavía no hay semana cargada.');
  const h = await store().getWithMetadata('hechos/' + datos.semana, { type: 'json' });
  return json({ ok: true, datos, hechos: h ? h.data : {} });
}

async function marcar(req) {
  const b = await req.json().catch(() => ({}));
  if (!ID.test(String(b.id || ''))) return fail(400, 'Elemento no válido.');
  const datos = await actual();
  if (!datos) return fail(404, 'Todavía no hay semana cargada.');
  const key = 'hechos/' + datos.semana;
  const h = (await store().getWithMetadata(key, { type: 'json' }))?.data || {};
  if (b.hecho) h[b.id] = new Date().toISOString(); else delete h[b.id];
  await store().setJSON(key, h);
  return json({ ok: true, hechos: h });
}

async function imagen(k) {
  if (!ID.test(k)) return fail(400, 'Imagen no válida.');
  const r = await store().getWithMetadata('img/' + k, { type: 'arrayBuffer' });
  if (!r) return fail(404, 'Imagen no encontrada.');
  return new Response(r.data, { headers: { 'content-type': r.metadata?.type || 'image/jpeg', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' } });
}

export default async (req) => {
  const denied = await checkKey(req);
  if (denied) return denied;
  const path = new URL(req.url).pathname.replace(/^\/api\/semana\/?/, '').replace(/\/$/, '');
  try {
    if (path === '' && req.method === 'GET') return await leer();
    if (path === 'hecho' && req.method === 'POST') return await marcar(req);
    if (path.startsWith('img/') && req.method === 'GET') return await imagen(path.slice(4));
    return fail(404, 'No encontrado.');
  } catch {
    return fail(500, 'Algo falló. Intenta de nuevo.');
  }
};
