// EL PLAN DE LA HOUSE: tablero privado de Juan dentro de La casa (/admin, sección Hoy).
// Sale de un solo archivo, D:\01_JUAN_MEJIA\PLAN_LA_HOUSE.json, que se sube aquí; no vive en el repositorio (es público).
// Todo pide la cabecera x-admin-key: la clave del panel (VISION_ADMIN_KEY; si no existe, MESA_ADMIN_KEY) o la de Juan (JUAN_CLAVE).
//   GET  /api/plan           El plan y lo que ya está marcado
//   POST /api/plan/hecho     Marcar o desmarcar { id, hecho } (tareas de cualquiera y lo que espera por Juan)
//   GET  /api/plan/img/:k    Imagen de una pieza
// Almacén "plan-lhscol": "actual" = el plan, "hechos" = { id: fecha }, "img/<k>" = imágenes.
// Las marcas no dependen de la semana: un id marcado sigue marcado aunque se cargue un plan nuevo.

import { getStore } from '@netlify/blobs';
import { createHash, timingSafeEqual } from 'node:crypto';

export const config = { path: ['/api/plan', '/api/plan/*'] };

const store = () => globalThis.__planTestStore || getStore({ name: 'plan-lhscol', consistency: 'strong' });
const ID = /^[a-z0-9-]{1,40}$/i;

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

// Todos los id que se pueden marcar: lo que espera por Juan, los trabajos del tablero y las tareas de cada día.
const ids = (plan) => new Set([
  ...(plan.esperando || []).map((e) => e.id),
  ...(plan.trabajos || []).map((t) => t.id),
  ...(plan.dias || []).flatMap((d) => (d.items || []).map((i) => i.id)),
]);

async function leer() {
  const plan = await leerJSON('actual');
  if (!plan) return fail(404, 'Todavía no hay plan cargado.');
  return json({ ok: true, plan, hechos: (await leerJSON('hechos')) || {} });
}

async function marcar(req) {
  const b = await req.json().catch(() => ({}));
  const id = String(b.id || '');
  if (!ID.test(id)) return fail(400, 'Elemento no válido.');
  const plan = await leerJSON('actual');
  if (!plan) return fail(404, 'Todavía no hay plan cargado.');
  if (!ids(plan).has(id)) return fail(404, 'Ese elemento no está en el plan.');
  const h = (await leerJSON('hechos')) || {};
  if (b.hecho) h[id] = h[id] || new Date().toISOString(); else delete h[id];
  await store().setJSON('hechos', h);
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
  const path = new URL(req.url).pathname.replace(/^\/api\/plan\/?/, '').replace(/\/$/, '');
  try {
    if (path === '' && req.method === 'GET') return await leer();
    if (path === 'hecho' && req.method === 'POST') return await marcar(req);
    if (path.startsWith('img/') && req.method === 'GET') return await imagen(path.slice(4));
    return fail(404, 'No encontrado.');
  } catch {
    return fail(500, 'Algo falló. Intenta de nuevo.');
  }
};
