// LA CASA: dice quién entra según la clave de 4 dígitos (cabecera x-equipo-key).
//   JUAN_CLAVE o la clave del panel (VISION_ADMIN_KEY / MESA_ADMIN_KEY) → { rol: 'juan' }   toda la casa
//   EQUIPO_CLAVE                                                         → { rol: 'equipo' } solo la habitación Equipo
//   CARLOS_CLAVE                                                         → { rol: 'carlos' } lo del equipo y, aparte, las inscripciones y la caja de Visión (vision.mjs)
//   GET /api/equipo        quién entra
//   GET /api/equipo/casa   lo que hay dentro de La casa (proyectos de la web, biblioteca, identidad, mapa…).
//     No vive en el repositorio (es público): se carga en Netlify Blobs, almacén "casa-lhscol", clave "actual".
//     Al equipo solo le llega lo suyo: eventos (plan e ingreso) y enseñanzas, sin la temporada que aún es secreta.
//   GET /api/equipo/exp/:id  expediente que aún no está publicado en la web de la temporada (mismo almacén, clave "exp/<id>").
//     Si el expediente trae lector con voz (window.VOZ, molde 2027), sus audios van en el mismo almacén, "exp/<id>/audio/<archivo>.mp3".
//     Al entregar el expediente se le cambia la carpeta de los audios por una dirección firmada que vence en 12 horas:
//   GET /api/equipo/voz/:id/:vence.:firma/:archivo.mp3   un audio del lector. No pide la clave (el audio no puede mandar cabeceras):
//     la firma solo la da quien ya abrió el expediente con la clave, y solo sirve para ese expediente.
//   GET /api/equipo/img/:id  imagen privada del equipo (p. ej. renders del escenario de Visión), mismo almacén, clave "img/<id>" (JPEG).
//   GET  /api/equipo/chequeo  { hechas: [id…] }  lista de chequeo de Visión 2027, compartida por todo el equipo.
//   POST /api/equipo/chequeo  { id, hecho }      marca o desmarca una tarea. Solo acepta los id de CHEQUEO.
//     Cada tarea hecha es su propia clave, "chequeo/vision/<id>": si dos personas marcan a la vez, no se pisan.

import { getStore } from '@netlify/blobs';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const config = { path: ['/api/equipo', '/api/equipo/casa', '/api/equipo/exp/*', '/api/equipo/voz/*', '/api/equipo/img/*', '/api/equipo/chequeo'] };

// Los mismos id de la constante CK en equipo/vision/index.html (una prueba revisa que coincidan).
export const CHEQUEO = [
  'fondos', 'probar-fondos', 'videos-media', 'video-intro', 'video-temporada', 'video-conteo', 'peticiones', 'mensaje-inscritos',
  'acompanan', 'brindis', 'permiso', 'gerardo', 'musica-fondo', 'tomas', 'mauro', 'sala-music',
  'sala', 'edades', 'recreacion', 'cajitas', 'granizado', 'teckel', 'extras', 'revisar-plan',
  'paneles', 'llegar', 'negro', 'pegar-videos', 'prueba-videos', 'calcomanias', 'bajar', 'sin-boleta', 'ninos-auditorio', 'sacar-mesa', 'volcanes-piso', 'repartir-brindis',
  'anunciar-comida', 'pines'
];
const CK = 'chequeo/vision/';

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
  if (ok(process.env.CARLOS_CLAVE || '', 4)) return 'carlos';
  return null;
}

// Firma de los audios: sale de las claves que ya existen (si cambian, las direcciones viejas dejan de servir).
const VOZ_HORAS = 12;
const AUDIO = /^[0-9a-f]{8}-[0-9a-f]{1,6}\.mp3$/;
const secreto = () => createHash('sha256').update('exp-voz|' + (process.env.VISION_ADMIN_KEY || process.env.MESA_ADMIN_KEY || '') + '|' + (process.env.JUAN_CLAVE || '')).digest();
// La firma lleva quién abrió el expediente (j = Juan, e = equipo): la del equipo solo sirve para sus expedientes.
const firmar = (id, vence, r) => createHmac('sha256', secreto()).update(id + '.' + vence + '.' + r).digest('hex').slice(0, 32);
export function carpetaVoz(origen, id, ahora = Date.now(), rol = 'juan') {
  const vence = Math.floor(ahora / 1000) + VOZ_HORAS * 3600, r = rol === 'juan' ? 'j' : 'e';
  return `${origen}/api/equipo/voz/${id}/${vence}.${r}.${firmar(id, vence, r)}/`;
}
// Devuelve 'j' o 'e' si la firma sirve; si no, null.
function firmaValida(id, token, ahora = Date.now()) {
  const m = /^(\d{10})\.([je])\.([0-9a-f]{32})$/.exec(token || '');
  if (!m || +m[1] < Math.floor(ahora / 1000) || +m[1] > Math.floor(ahora / 1000) + VOZ_HORAS * 3600 + 60) return null;
  const a = Buffer.from(firmar(id, m[1], m[2])), b = Buffer.from(m[3]);
  return a.length === b.length && timingSafeEqual(a, b) ? m[2] : null;
}
// Expedientes que el equipo puede abrir: solo los que una cosa de equipo (staff) de algún evento enlaza.
async function delEquipo(id) {
  const r = await store().getWithMetadata('actual', { type: 'json' }).catch(() => null);
  return !!(r && r.data && (r.data.eventos || []).some((e) => (e.cosas || []).some((c) => c.staff && c.exp === id)));
}
const soloJuanResp = () => json({ ok: false, message: 'Esto es solo para Juan.' }, 403);
// El expediente se arma con window.VOZ = { carpeta: 'audio/', … }: aquí se cambia la carpeta por la dirección firmada.
function conVoz(html, origen, id, rol) {
  if (!/window\.VOZ\s*=/.test(html)) return html;
  const s = `<script>if(window.VOZ)window.VOZ.carpeta=${JSON.stringify(carpetaVoz(origen, id, Date.now(), rol))};</script>`;
  return html.includes('</head>') ? html.replace('</head>', s + '</head>') : s + html;
}
async function audio(req, id, token, archivo) {
  const quien = firmaValida(id, token);
  if (!quien) {
    await new Promise((r) => setTimeout(r, 600));
    return json({ ok: false, message: 'Dirección vencida. Vuelve a abrir el expediente.' }, 403);
  }
  if (quien === 'e' && !(await delEquipo(id))) return soloJuanResp();
  const r = await store().getWithMetadata(`exp/${id}/audio/${archivo}`, { type: 'arrayBuffer' }).catch(() => null);
  if (!r) return json({ ok: false, message: 'Audio no encontrado.' }, 404);
  const todo = new Uint8Array(r.data), n = todo.length;
  const h = { 'content-type': 'audio/mpeg', 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' };
  const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (rg && (rg[1] || rg[2])) {
    let ini = rg[1] ? +rg[1] : Math.max(0, n - +rg[2]), fin = rg[1] && rg[2] ? Math.min(+rg[2], n - 1) : n - 1;
    if (ini >= n || ini > fin) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${n}` } });
    return new Response(todo.slice(ini, fin + 1), { status: 206, headers: { ...h, 'content-range': `bytes ${ini}-${fin}/${n}`, 'content-length': String(fin - ini + 1) } });
  }
  return new Response(todo, { headers: { ...h, 'content-length': String(n) } });
}

export default async (req) => {
  const path = new URL(req.url).pathname.replace(/\/$/, '');
  if (req.method !== 'GET' && !(req.method === 'POST' && path === '/api/equipo/chequeo')) return json({ ok: false, message: 'Método no permitido.' }, 405);
  const voz = /^\/api\/equipo\/voz\/([a-z0-9-]{1,40})\/([^/]{1,60})\/([^/]{1,40})$/.exec(path);
  if (voz) return AUDIO.test(voz[3]) ? audio(req, voz[1], voz[2], voz[3]) : json({ ok: false, message: 'Audio no válido.' }, 400);
  const rol = rolDe(req);
  if (!rol) {
    await new Promise((r) => setTimeout(r, 600)); // frena los intentos al azar
    return json({ ok: false, message: 'Clave incorrecta.' }, 401);
  }
  if (path === '/api/equipo/chequeo') return chequeo(req);
  if (path === '/api/equipo') return json({ ok: true, rol });
  const exp = /^\/api\/equipo\/exp\/([a-z0-9-]{1,40})$/.exec(path);
  if (exp) {
    if (rol !== 'juan' && !(await delEquipo(exp[1]))) return soloJuanResp();
    const r = await store().getWithMetadata('exp/' + exp[1], { type: 'text' }).catch(() => null);
    if (!r) return json({ ok: false, message: 'Expediente no encontrado.' }, 404);
    return new Response(conVoz(r.data, new URL(req.url).origin, exp[1], rol), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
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
    return json({ ok: true, rol, casa: rol === 'juan' ? r.data : soloEquipo(rol === 'carlos' ? conInscripciones(r.data) : r.data) });
  } catch {
    return json({ ok: false, message: 'Algo falló. Intenta de nuevo.' }, 500);
  }
};

async function chequeo(req) {
  try {
    if (req.method === 'POST') {
      let b = null;
      try { b = JSON.parse((await req.text()).slice(0, 500)); } catch { /* mal formado */ }
      if (!b || !CHEQUEO.includes(b.id) || typeof b.hecho !== 'boolean') return json({ ok: false, message: 'Esa tarea no está en la lista.' }, 400);
      if (b.hecho) await store().setJSON(CK + b.id, { hecho: new Date().toISOString() });
      else await store().delete(CK + b.id);
      return json({ ok: true, id: b.id, hecho: b.hecho });
    }
    const { blobs } = await store().list({ prefix: CK });
    const hay = new Set(blobs.map((x) => x.key.slice(CK.length)));
    return json({ ok: true, hechas: CHEQUEO.filter((id) => hay.has(id)) });
  } catch {
    return json({ ok: false, message: 'Algo falló. Intenta de nuevo.' }, 500);
  }
}

// Carlos ve lo del equipo y, dentro de Visión, también Inscripciones (el panel donde sirve su clave). No lleva menú aparte.
const conInscripciones = (casa) => ({ ...casa, eventos: (casa.eventos || []).map((e) => ({ ...e, cosas: (e.cosas || []).map((c) => c.k === 'inscripciones' && c.href === '/vision/admin/' ? { ...c, staff: true } : c) })) });

// Lo que ve el equipo: eventos con sus cosas de equipo y la biblioteca, sin lo que es solo de Juan. Nada más.
export function soloEquipo(casa) {
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Bogota' });
  const eventos = (casa.eventos || []).map((e) => {
    const { pendiente, ...resto } = e; // las notas internas no salen
    return { ...resto, cosas: (e.cosas || []).filter((c) => c.staff) };
  });
  // Mensajes: fuera lo marcado solo para Juan; los expedientes privados (expPriv) no se le muestran al equipo.
  const mensajes = (ms) => ms && ms.filter((m) => !m.soloJuan).map(({ expPriv, ...m }) => m);
  const temporadas = (casa.temporadas || []).map((t) =>
    t.revela && t.revela > hoy ? { anio: t.anio, n: 'Se revela pronto', eje: '', estado: t.estado, productos: [] }
      : (t.mensajes ? { ...t, mensajes: mensajes(t.mensajes) } : t));
  return { eventos, temporadas, fechas: [], identidad: null, mapa: [], rutina: null, canales: [], paneles: [] };
}
