// CRONOGRAMA DEL AÑO: la sábana de 2027 dentro de La Casita (/admin/ano/). La ven Juan y el equipo.
// Sale de un archivo de Canales, 03_PROGRAMACION/CRONOGRAMA_2027/CRONOGRAMA_2027.json (lo arma generar_sabana.py
// a partir del cronograma), que se sube aquí con generar_sabana.py --subir. No vive en el repositorio (es público).
// La clave va en la cabecera x-equipo-key, como en /api/equipo:
//   JUAN_CLAVE o la clave del panel (VISION_ADMIN_KEY / MESA_ADMIN_KEY) → rol "juan": todo, y puede marcar lo hecho
//   EQUIPO_CLAVE                                                         → rol "equipo": el calendario y lo suyo de cada evento
//   GET  /api/cronograma          { ok, rol, cron, hechos }  (al equipo no le llegan las casillas ni las marcas)
//   POST /api/cronograma/hecho    { id: "<fecha-id>#<n>", hecho }  marca o desmarca una casilla (solo Juan)
// Almacén "cronograma-lhscol": "actual" = el cronograma, "hechos" = { "<fecha-id>#<n>": fecha }.

import { getStore } from '@netlify/blobs';
import { createHash, timingSafeEqual } from 'node:crypto';

export const config = { path: ['/api/cronograma', '/api/cronograma/*'] };

const store = () => globalThis.__cronTestStore || getStore({ name: 'cronograma-lhscol', consistency: 'strong' });
const MARCA = /^([a-z0-9_-]{1,40})#(\d{1,2})$/i;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (status, message) => json({ ok: false, message }, status);

function rolDe(req) {
  let given = '';
  try { given = decodeURIComponent(req.headers.get('x-equipo-key') || '').trim(); } catch { /* mal formada */ }
  if (!given) return null;
  const h = (s) => createHash('sha256').update(s).digest();
  const g = h(given);
  const ok = (k, min) => k.length >= min && timingSafeEqual(h(k), g);
  if (ok(process.env.JUAN_CLAVE || '', 4) || ok(process.env.VISION_ADMIN_KEY || process.env.MESA_ADMIN_KEY || '', 8)) return 'juan';
  if (ok(process.env.EQUIPO_CLAVE || '', 4) || ok(process.env.CARLOS_CLAVE || '', 4)) return 'equipo';
  return null;
}

const leerJSON = async (k) => (await store().getWithMetadata(k, { type: 'json' }))?.data ?? null;

// Lo que ve el equipo: el mismo calendario, sin las casillas de Juan, con solo las cosas de cada evento que le tocan
// y sin los datos del contrato (qué fechas se contratan y el orden de recorte: eso es de Juan).
function paraEquipo(cron) {
  const { batuta: _b, ...totales } = cron.totales || {};
  return {
    ...cron,
    totales,
    dias: (cron.dias || []).map(({ pasos, cosas, batuta, recorte, ...d }) => (cosas ? { ...d, cosas: cosas.filter((c) => c.equipo) } : d)),
  };
}

async function leer(rol) {
  const cron = await leerJSON('actual');
  if (!cron) return fail(404, 'Todavía no hay cronograma cargado.');
  if (rol === 'equipo') return json({ ok: true, rol, cron: paraEquipo(cron), hechos: {} });
  return json({ ok: true, rol, cron, hechos: (await leerJSON('hechos')) || {} });
}

async function marcar(req, rol) {
  if (rol !== 'juan') return fail(403, 'Solo Juan marca lo hecho.');
  const b = await req.json().catch(() => ({}));
  const m = MARCA.exec(String(b.id || ''));
  if (!m) return fail(400, 'Casilla no válida.');
  const cron = await leerJSON('actual');
  if (!cron) return fail(404, 'Todavía no hay cronograma cargado.');
  const dia = (cron.dias || []).find((d) => d.id === m[1]);
  if (!dia || !Array.isArray(dia.pasos) || +m[2] >= dia.pasos.length) return fail(404, 'Esa casilla no está en el cronograma.');
  const h = (await leerJSON('hechos')) || {};
  if (b.hecho) h[b.id] = h[b.id] || new Date().toISOString(); else delete h[b.id];
  await store().setJSON('hechos', h);
  return json({ ok: true, hechos: h });
}

export default async (req) => {
  const rol = rolDe(req);
  if (!rol) {
    await new Promise((r) => setTimeout(r, 600)); // frena los intentos al azar
    return fail(401, 'Clave incorrecta.');
  }
  const path = new URL(req.url).pathname.replace(/^\/api\/cronograma\/?/, '').replace(/\/$/, '');
  try {
    if (path === '' && req.method === 'GET') return await leer(rol);
    if (path === 'hecho' && req.method === 'POST') return await marcar(req, rol);
    return fail(404, 'No encontrado.');
  } catch {
    return fail(500, 'Algo falló. Intenta de nuevo.');
  }
};
