// GENEROSIDAD: recibe el comprobante y lo muestra en el panel privado.
//
//   POST /api/generosidad                    Enviar (formulario: para, detalle, valor, nombre, whatsapp, archivo)
//   GET  /api/generosidad/cursos             Cursos abiertos de THE WAY, con su precio
// Administración (cabecera x-admin-key: la misma del panel de Visión (VISION_ADMIN_KEY; si no existe, MESA_ADMIN_KEY)):
//   GET  /api/generosidad/admin              Lista de aportes
//   GET  /api/generosidad/admin/file/:id     Ver el comprobante
//   POST /api/generosidad/admin/nuevo        Anotar plata que entró a la cuenta y no se sabe de quién es
//   POST /api/generosidad/admin/:id/cruzar   Unir un pago registrado con una plata sin identificar
//   POST /api/generosidad/admin/:id          Corregir destino, valor o nombre, marcar revisado o anulado

import { getStore } from '@netlify/blobs';
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';

export const config = { path: ['/api/generosidad', '/api/generosidad/*'] };

const MAX_BYTES = 5 * 1024 * 1024;
// nuevo: por confirmar · revisado: confirmado en la cuenta · sinid: entró plata y no se sabe de quién es · cruzado: era una «sinid» y ya se unió a su pago
const STATES = ['nuevo', 'revisado', 'anulado', 'sinid'];
// Concepto. La misma lista está en generosidad/index.html y en generosidad/admin/index.html.
const PARA = ['Donación', 'El College', 'El Coffee', 'Evento'];
const PARTES = { 'El College': ['STARS', 'THE WAY'], 'El Coffee': ['Cafetería', 'Café en bolsa', 'Libros', 'Merch'] };
const store = () => globalThis.__generosidadTestStore || getStore({ name: 'generosidad-lhscol', consistency: 'strong' });

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (status, message) => json({ ok: false, message }, status);
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// Catálogo público de THE WAY («Cursos y pagos» de su panel): el mismo que muestra su página de inscripción. Se guarda 5 minutos.
const CATALOGO = 'https://firestore.googleapis.com/v1/projects/stars-plus/databases/(default)/documents/catalogo?pageSize=300';
let catalogo = { t: 0, cursos: [] };
async function courses() {
  if (Date.now() - catalogo.t < 300000) return catalogo.cursos;
  const r = await (globalThis.__cursosTestFetch || fetch)(CATALOGO, { signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error('catálogo ' + r.status);
  const cursos = ((await r.json()).documents || []).map(({ name, fields: f = {} }) => ({
    id: name.split('/').pop(), nombre: clean(f.nombre?.stringValue, 80), precio: Number(f.precio?.integerValue ?? f.precio?.doubleValue ?? 0),
    pareja: f.pareja?.booleanValue === true, abierto: f.abierto?.booleanValue === true,
  })).filter((c) => c.abierto && c.nombre && c.precio > 0).map(({ abierto, ...c }) => c).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  catalogo = { t: Date.now(), cursos };
  return cursos;
}

function phoneOf(v) {
  const n = String(v ?? '').replace(/\D/g, '');
  if (n.length < 10 || n.length > 15) return null;
  return n.length === 10 && n[0] === '3' ? '57' + n : n;
}

function amountOf(v) {
  const n = Number(String(v ?? '').replace(/[$.\s]/g, ''));
  return Number.isInteger(n) && n >= 1000 && n <= 1000000000 ? n : null;
}

// Devuelve { para, detalle } o el mensaje de lo que falta.
function conceptOf(p, d) {
  const para = String(p ?? ''), detalle = clean(d, 60);
  if (!PARA.includes(para)) return 'Elige el concepto. Si no ves la opción, actualiza la página.';
  if (PARTES[para] && !PARTES[para].includes(detalle)) return `Elige qué es de ${para}.`;
  if (para === 'Evento' && !detalle) return 'Escribe cuál evento.';
  return { para, detalle: para === 'Donación' ? '' : detalle };
}

function sniff(buf) {
  const b = new Uint8Array(buf.slice(0, 8));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'application/pdf';
  return null;
}

async function submit(req) {
  if (Number(req.headers.get('content-length') || 0) > MAX_BYTES + 20000) return fail(413, 'El archivo supera los 5 MB. Prueba con una captura.');
  let form;
  try { form = await req.formData(); } catch { return fail(400, 'No pudimos leer el envío. Intenta de nuevo.'); }
  if (form.get('web')) return json({ ok: true }); // campo trampa para robots
  const concept = conceptOf(form.get('para'), form.get('detalle'));
  if (typeof concept === 'string') return fail(400, concept);
  const amount = amountOf(form.get('valor'));
  if (!amount) return fail(400, 'Escribe el valor que enviaste.');
  if (concept.detalle === 'THE WAY') {
    const id = clean(form.get('curso'), 40);
    if (!id) return fail(400, 'Elige el curso.');
    let lista = null;
    try { lista = await courses(); } catch (e) { console.error('catálogo de THE WAY', e); }
    const curso = lista?.find((c) => c.id === id);
    if (lista && !curso) return fail(400, 'Ese curso ya no está abierto. Actualiza la página.');
    if (curso && amount !== curso.precio) return fail(400, 'El valor no es el del curso. Actualiza la página.');
    // Si THE WAY no responde en ese momento, el pago no se pierde: queda con el nombre corto del curso.
    concept.curso = id; concept.detalle = 'THE WAY · ' + (curso?.nombre || id);
  }
  const name = clean(form.get('nombre'), 80);
  if (name.length < 3) return fail(400, 'Escribe tu nombre y apellido.');
  const whatsapp = phoneOf(form.get('whatsapp'));
  if (!whatsapp) return fail(400, 'Escribe tu WhatsApp, con los 10 números.');
  const file = form.get('archivo');
  if (!file || typeof file === 'string' || !file.size) return fail(400, 'Adjunta la foto o el PDF del comprobante.');
  if (file.size > MAX_BYTES) return fail(413, 'El archivo supera los 5 MB. Prueba con una captura.');
  const buf = await file.arrayBuffer();
  const type = sniff(buf);
  if (!type) return fail(400, 'Solo se aceptan archivos JPG, PNG o PDF.');
  const id = Date.now().toString(36) + '-' + randomUUID().slice(0, 8);
  await store().set('f/' + id, buf, { metadata: { type } });
  // La huella del archivo avisa en el panel si el mismo comprobante se envió dos veces.
  const huella = createHash('sha256').update(Buffer.from(buf)).digest('hex').slice(0, 20);
  await store().setJSON('d/' + id, { id, at: new Date().toISOString(), ...concept, amount, name, whatsapp, huella, status: 'nuevo' });
  return json({ ok: true });
}

// Entra la clave del panel (VISION_ADMIN_KEY; si no existe, MESA_ADMIN_KEY) o la clave corta de Juan (JUAN_CLAVE).
async function checkKey(req) {
  const expected = process.env.VISION_ADMIN_KEY || process.env.MESA_ADMIN_KEY || '';
  const corta = process.env.JUAN_CLAVE || '';
  if (expected.length < 8 && corta.length < 4) return fail(503, 'Falta configurar la contraseña del panel en Netlify.');
  const h = (s) => createHash('sha256').update(s).digest();
  const given = h(req.headers.get('x-admin-key') || '');
  const ok = (k, min) => k.length >= min && timingSafeEqual(h(k), given);
  if (ok(expected, 8) || ok(corta, 4)) return null;
  // Carlos lleva las finanzas: revisa los aportes con su clave.
  const carlos = process.env.CARLOS_CLAVE || '';
  if (carlos !== (process.env.EQUIPO_CLAVE || '') && ok(carlos, 4)) return null;
  await new Promise((r) => setTimeout(r, 600)); // frena los intentos al azar
  return fail(401, 'Contraseña incorrecta.');
}

async function list() {
  const { blobs } = await store().list({ prefix: 'd/' });
  const items = await Promise.all(blobs.map(async (b) => (await store().getWithMetadata(b.key, { type: 'json' }))?.data));
  return json({ ok: true, items: items.filter(Boolean).sort((a, b) => b.at.localeCompare(a.at)) });
}

async function getFile(id) {
  const r = await store().getWithMetadata('f/' + id, { type: 'arrayBuffer' });
  if (!r) return fail(404, 'Comprobante no encontrado.');
  return new Response(r.data, { headers: { 'content-type': r.metadata.type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}

async function addUnknown(req) {
  const b = await req.json().catch(() => ({}));
  const amount = amountOf(b.amount);
  if (!amount) return fail(400, 'Escribe el valor que entró.');
  const at = new Date(b.at || NaN);
  if (Number.isNaN(at.getTime())) return fail(400, 'Escribe la fecha y la hora en que entró.');
  const id = Date.now().toString(36) + '-' + randomUUID().slice(0, 8);
  const item = { id, at: at.toISOString(), amount, name: '', nota: clean(b.nota, 120), status: 'sinid', manual: true };
  await store().setJSON('d/' + id, item);
  return json({ ok: true, item });
}

async function cross(req, id) {
  const b = await req.json().catch(() => ({}));
  const pago = (await store().getWithMetadata('d/' + id, { type: 'json' }))?.data;
  const plata = (await store().getWithMetadata('d/' + String(b.con), { type: 'json' }))?.data;
  if (!pago || !plata) return fail(404, 'Aporte no encontrado.');
  if (pago.status !== 'nuevo' || plata.status !== 'sinid') return fail(400, 'Uno de los dos ya estaba resuelto. Actualiza el panel.');
  if (pago.amount !== plata.amount) return fail(400, 'Los valores no son iguales.');
  plata.status = 'cruzado'; plata.con = pago.id;
  pago.status = 'revisado'; pago.con = plata.id; pago.entro = plata.at;
  await store().setJSON('d/' + plata.id, plata);
  await store().setJSON('d/' + pago.id, pago);
  return json({ ok: true, items: [pago, plata] });
}

async function update(req, id) {
  const r = await store().getWithMetadata('d/' + id, { type: 'json' });
  if (!r) return fail(404, 'Aporte no encontrado.');
  const b = await req.json().catch(() => ({}));
  const item = r.data;
  if (item.status === 'cruzado') return fail(400, 'Esta plata ya quedó unida a un pago.');
  if (b.amount !== undefined) {
    const amount = amountOf(b.amount);
    if (!amount) return fail(400, 'Valor no válido.');
    item.amount = amount;
  }
  if (b.para !== undefined) {
    const concept = conceptOf(b.para, b.detalle);
    if (typeof concept === 'string') return fail(400, concept);
    if (item.curso && !concept.detalle.startsWith('THE WAY')) delete item.curso;
    if (concept.detalle === 'THE WAY' && b.curso) { concept.curso = clean(b.curso, 40); concept.detalle = 'THE WAY · ' + clean(b.cursoNombre || b.curso, 80); }
    if (concept.detalle === 'THE WAY') return fail(400, 'Elige el curso.');
    Object.assign(item, concept);
  }
  if (b.name !== undefined) item.name = clean(b.name, 80);
  if (b.whatsapp !== undefined) {
    const whatsapp = String(b.whatsapp).trim() ? phoneOf(b.whatsapp) : '';
    if (whatsapp === null) return fail(400, 'WhatsApp no válido.');
    item.whatsapp = whatsapp;
  }
  if (b.status !== undefined) {
    if (!STATES.includes(b.status)) return fail(400, 'Estado no válido.');
    if (b.status === 'revisado' && item.manual && (!item.para || !item.name)) return fail(400, 'Antes de confirmar, escribe de quién es y el concepto.');
    if (item.con && b.status !== 'revisado') { // si se deshace un cruce, la plata vuelve a «sin identificar»
      const plata = (await store().getWithMetadata('d/' + item.con, { type: 'json' }))?.data;
      if (plata) { plata.status = 'sinid'; delete plata.con; await store().setJSON('d/' + plata.id, plata); }
      delete item.con; delete item.entro;
    }
    item.status = b.status;
  }
  await store().setJSON('d/' + id, item);
  return json({ ok: true, item });
}

export default async (req) => {
  const parts = new URL(req.url).pathname.replace(/^\/api\/generosidad\/?/, '').split('/').filter(Boolean);
  const m = req.method;
  try {
    if (!parts.length && m === 'POST') return await submit(req);
    if (parts[0] === 'cursos' && parts.length === 1 && m === 'GET') return json({ ok: true, cursos: await courses() });
    if (parts[0] === 'admin') {
      const denied = await checkKey(req);
      if (denied) return denied;
      if (parts.length === 1 && m === 'GET') return await list();
      if (parts[1] === 'file' && parts[2] && m === 'GET') return await getFile(parts[2]);
      if (parts.length === 2 && parts[1] === 'nuevo' && m === 'POST') return await addUnknown(req);
      if (parts.length === 3 && parts[2] === 'cruzar' && m === 'POST') return await cross(req, parts[1]);
      if (parts.length === 2 && m === 'POST') return await update(req, parts[1]);
    }
    return fail(404, 'No existe.');
  } catch (e) {
    console.error('generosidad', e);
    return fail(500, 'Algo falló. Intenta de nuevo.');
  }
};
