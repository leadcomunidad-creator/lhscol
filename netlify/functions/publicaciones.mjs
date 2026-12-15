// PUBLICACIONES: lo que sale cada día en historias, WhatsApp General y feed (La casita, /admin/publicaciones/).
// Sale de un archivo de Canales, 03_PROGRAMACION/PUBLICACIONES.json, que se sube aquí con publicar_plan.py --publicaciones.
// Ni el archivo ni las imágenes viven en el repositorio (es público): todo está en el almacén privado y pide la clave.
// Todo pide la cabecera x-admin-key: la clave del panel (VISION_ADMIN_KEY; si no existe, MESA_ADMIN_KEY) o la de Juan (JUAN_CLAVE).
//   GET  /api/publicaciones           Las publicaciones y lo que ya está marcado como publicado
//   POST /api/publicaciones/hecho     Marcar o desmarcar { id, hecho }
//   GET  /api/publicaciones/img/:k    Miniatura de una pieza
//   GET  /api/publicaciones/orig/:k   La pieza en tamaño original (para descargar)
// Almacén "publicaciones-lhscol": "actual" = las publicaciones, "hechos" = { id: fecha }, "img/<k>" y "orig/<k>" = imágenes.

import { getStore } from '@netlify/blobs';
import { createHash, timingSafeEqual } from 'node:crypto';

export const config = { path: ['/api/publicaciones', '/api/publicaciones/*'] };

const store = () => globalThis.__pubTestStore || getStore({ name: 'publicaciones-lhscol', consistency: 'strong' });
const ID = /^[a-z0-9-]{1,60}$/i;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (status, message) => json({ ok: false, message }, status);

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

const leerJSON = async (k) => (await store().getWithMetadata(k, { type: 'json' }))?.data ?? null;

// Todos los id que se pueden marcar como publicados.
const ids = (pub) => new Set([
  ...(pub.dias || []).flatMap((d) => (d.publicaciones || []).map((p) => p.id)),
  ...(pub.sin_fecha || []).map((p) => p.id),
]);

async function leer() {
  const pub = await leerJSON('actual');
  if (!pub) return fail(404, 'Todavía no hay publicaciones cargadas.');
  return json({ ok: true, pub, hechos: (await leerJSON('hechos')) || {} });
}

async function marcar(req) {
  const b = await req.json().catch(() => ({}));
  const id = String(b.id || '');
  if (!ID.test(id)) return fail(400, 'Publicación no válida.');
  const pub = await leerJSON('actual');
  if (!pub) return fail(404, 'Todavía no hay publicaciones cargadas.');
  if (!ids(pub).has(id)) return fail(404, 'Esa publicación no está en la lista.');
  const h = (await leerJSON('hechos')) || {};
  if (b.hecho) h[id] = h[id] || new Date().toISOString(); else delete h[id];
  await store().setJSON('hechos', h);
  return json({ ok: true, hechos: h });
}

// Las imágenes se suben con netlify-cli, que no guarda el tipo: se reconoce por los primeros bytes.
function tipoDe(buf) {
  const b = new Uint8Array(buf.slice(0, 12));
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp';
  return 'image/jpeg';
}

// El nombre del archivo para descargar sale de la lista (cada imagen es { k, nombre }).
async function nombreDe(k) {
  const pub = await leerJSON('actual');
  const todas = [...(pub?.dias || []).flatMap((d) => d.publicaciones || []), ...(pub?.sin_fecha || [])];
  for (const p of todas) for (const x of p.imagenes || []) if (x && x.k === k) return x.nombre;
  return '';
}

async function imagen(tipo, k) {
  if (!ID.test(k)) return fail(400, 'Imagen no válida.');
  const r = await store().getWithMetadata(tipo + '/' + k, { type: 'arrayBuffer' });
  if (!r) return fail(404, 'Imagen no encontrada.');
  const headers = { 'content-type': r.metadata?.type || tipoDe(r.data), 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' };
  if (tipo === 'orig') {
    const n = String(r.metadata?.nombre || (await nombreDe(k)) || k).replace(/[^a-z0-9._-]/gi, '_');
    headers['content-disposition'] = 'attachment; filename="' + n + '"';
  }
  return new Response(r.data, { headers });
}

export default async (req) => {
  const denied = await checkKey(req);
  if (denied) return denied;
  const path = new URL(req.url).pathname.replace(/^\/api\/publicaciones\/?/, '').replace(/\/$/, '');
  try {
    if (path === '' && req.method === 'GET') return await leer();
    if (path === 'hecho' && req.method === 'POST') return await marcar(req);
    if (path.startsWith('img/') && req.method === 'GET') return await imagen('img', path.slice(4));
    if (path.startsWith('orig/') && req.method === 'GET') return await imagen('orig', path.slice(5));
    return fail(404, 'No encontrado.');
  } catch {
    return fail(500, 'Algo falló. Intenta de nuevo.');
  }
};
