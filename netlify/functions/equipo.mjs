// LA CASA: dice quién entra según la clave de 4 dígitos (cabecera x-equipo-key).
//   JUAN_CLAVE o la clave del panel (VISION_ADMIN_KEY / MESA_ADMIN_KEY) → { rol: 'juan' }   toda la casa
//   EQUIPO_CLAVE                                                         → { rol: 'equipo' } solo la habitación Equipo
//   GET /api/equipo        quién entra
//   GET /api/equipo/casa   lo que hay dentro de La casa (proyectos de la web, biblioteca, identidad, mapa…).
//     No vive en el repositorio (es público): se carga en Netlify Blobs, almacén "casa-lhscol", clave "actual".
//     Al equipo solo le llega lo suyo: eventos (plan e ingreso) y enseñanzas, sin la temporada que aún es secreta.
//   GET /api/equipo/exp/:id  expediente que aún no está publicado en la web de la temporada (mismo almacén, clave "exp/<id>").
//   GET /api/equipo/img/:id  imagen privada del equipo (p. ej. renders del escenario de Visión), mismo almacén, clave "img/<id>" (JPEG).

import { getStore } from '@netlify/blobs';
import { createHash, timingSafeEqual } from 'node:crypto';

export const config = { path: ['/api/equipo', '/api/equipo/casa', '/api/equipo/exp/*', '/api/equipo/img/*'] };

const store = () => globalThis.__casaTestStore || getStore({ name: 'casa-lhscol', consistency: 'strong' });

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

function rolDe(req) {
  let given = '';
  try { given = decodeURIComponent(req.headers.get('x-equipo-key') || '').trim(); } catch { /* mal formada */ }
  if (!given) return null;
  const h = (s) => createHash('sha256').update(s).digest();
  const g = h(given);
  const ok = (k, min) => k.length >= min && timingSafeEqual(h(k), g);
  if (ok(process.env.JUAN_CLAVE || '', 4) || ok(process.env.VISION_ADMIN_KEY || process.env.MESA_ADMIN_KEY || '', 8)) return 'juan';
  if (ok(process.env.EQUIPO_CLAVE || '', 4)) return 'equipo';
  return null;
}

export default async (req) => {
  if (req.method !== 'GET') return json({ ok: false, message: 'Método no permitido.' }, 405);
  const rol = rolDe(req);
  if (!rol) {
    await new Promise((r) => setTimeout(r, 600)); // frena los intentos al azar
    return json({ ok: false, message: 'Clave incorrecta.' }, 401);
  }
  const path = new URL(req.url).pathname.replace(/\/$/, '');
  if (path === '/api/equipo') return json({ ok: true, rol });
  const exp = /^\/api\/equipo\/exp\/([a-z0-9-]{1,40})$/.exec(path);
  if (exp) {
    const r = await store().getWithMetadata('exp/' + exp[1], { type: 'text' }).catch(() => null);
    if (!r) return json({ ok: false, message: 'Expediente no encontrado.' }, 404);
    return new Response(r.data, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
  }
  const img = /^\/api\/equipo\/img\/([a-z0-9_-]{1,60})$/.exec(path);
  if (img) {
    const r = await store().getWithMetadata('img/' + img[1], { type: 'arrayBuffer' }).catch(() => null);
    if (!r) return json({ ok: false, message: 'Imagen no encontrada.' }, 404);
    return new Response(r.data, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' } });
  }
  if (path !== '/api/equipo/casa') return json({ ok: false, message: 'No encontrado.' }, 404);
  try {
    const r = await store().getWithMetadata('actual', { type: 'json' });
    if (!r) return json({ ok: false, message: 'Todavía no hay datos de La casa.' }, 404);
    return json({ ok: true, rol, casa: rol === 'juan' ? r.data : soloEquipo(r.data) });
  } catch {
    return json({ ok: false, message: 'Algo falló. Intenta de nuevo.' }, 500);
  }
};

// Lo que ve el equipo: eventos con sus cosas de equipo y la biblioteca. Nada más.
export function soloEquipo(casa) {
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bogota' });
  const eventos = (casa.eventos || []).map((e) => {
    const { pendiente, ...resto } = e; // las notas internas no salen
    return { ...resto, cosas: (e.cosas || []).filter((c) => c.staff) };
  });
  const temporadas = (casa.temporadas || []).map((t) =>
    t.revela && t.revela > hoy ? { anio: t.anio, n: 'Se revela pronto', eje: '', estado: t.estado, productos: [] } : t);
  return { eventos, temporadas, fechas: [], identidad: null, mapa: [], rutina: null, canales: [], paneles: [] };
}
