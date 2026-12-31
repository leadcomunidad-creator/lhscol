// GENEROSIDAD: recibe el comprobante y lo muestra en el panel privado.
//
//   POST /api/generosidad/inicio             Registrar quién va a pagar, antes de mostrarle la cuenta (JSON: para, detalle, valor, nombre, whatsapp)
//   POST /api/generosidad                    Enviar el comprobante (formulario: id, para, detalle, valor, nombre, whatsapp, archivo)
//   GET  /api/generosidad/eventos            Eventos abiertos (si no hay, la página no muestra «Evento»)
//   GET  /api/generosidad/stars/:cuenta      Cómo va la donación de una cuenta de la app STARS (La Constelación): { estado, hasta }, sin datos personales
// Administración (cabecera x-admin-key: la misma del panel de Visión (VISION_ADMIN_KEY; si no existe, MESA_ADMIN_KEY)):
//   GET  /api/generosidad/admin              Lista de aportes
//   GET  /api/generosidad/admin/file/:id     Ver el comprobante
//   POST /api/generosidad/admin/nuevo        Anotar plata que entró a la cuenta y no se sabe de quién es
//   POST /api/generosidad/admin/eventos      Abrir o cerrar un evento
//   POST /api/generosidad/admin/:id/cruzar   Unir un pago registrado con una plata sin identificar
//   POST /api/generosidad/admin/:id          Corregir destino, valor o nombre, marcar revisado o anulado

import { getStore } from '@netlify/blobs';
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';

export const config = { path: ['/api/generosidad', '/api/generosidad/*'] };

const MAX_BYTES = 5 * 1024 * 1024;
// iniciado: dejó sus datos y no ha enviado comprobante · nuevo: por confirmar · revisado: confirmado en la cuenta · sinid: entró plata y no se sabe de quién es · cruzado: era una «sinid» y ya se unió a su pago
const STATES = ['iniciado', 'nuevo', 'revisado', 'anulado', 'sinid'];
// Concepto. La misma lista está en generosidad/index.html y en generosidad/admin/index.html.
// «STARS» (La Constelación) solo llega desde la app, por eso no sale en generosidad/index.html.
const PARA = ['Donación', 'El Coffee', 'Evento', 'STARS'];
const PARTES = { 'El Coffee': ['Cafetería', 'Café en bolsa', 'Libros', 'Merch'], STARS: ['Cada mes', 'Una vez'] };
const store = () => globalThis.__generosidadTestStore || getStore({ name: 'generosidad-lhscol', consistency: 'strong' });

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (status, message) => json({ ok: false, message }, status);
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// Eventos: [{ nombre, abierto }]. Los cerrados se guardan para que sus pagos conserven el nombre.
const events = async () => (await store().getWithMetadata('eventos', { type: 'json' }))?.data || [];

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
async function conceptOf(p, d) {
  const para = String(p ?? ''), detalle = clean(d, 60);
  if (!PARA.includes(para)) return 'Elige el concepto. Si no ves la opción, actualiza la página.';
  if (PARTES[para] && !PARTES[para].includes(detalle)) return `Elige qué es de ${para}.`;
  // Vale también uno recién cerrado: quien ya transfirió puede terminar de enviar su comprobante.
  if (para === 'Evento' && !(await events()).some((e) => e.nombre === detalle)) return 'Elige cuál evento.';
  return { para, detalle: para === 'Donación' ? '' : detalle };
}

function sniff(buf) {
  const b = new Uint8Array(buf.slice(0, 8));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'application/pdf';
  return null;
}

// Concepto, valor, nombre y WhatsApp: lo mismo al empezar y al enviar. Devuelve los datos o el mensaje de lo que falta.
async function dataOf(get) {
  const concept = await conceptOf(get('para'), get('detalle'));
  if (typeof concept === 'string') return concept;
  const name = clean(get('nombre'), 80);
  if (name.length < 3) return 'Escribe tu nombre y apellido.';
  const whatsapp = phoneOf(get('whatsapp'));
  if (!whatsapp) return 'Escribe tu WhatsApp, con los 10 números.';
  const amount = amountOf(get('valor'));
  if (!amount) return 'Escribe el valor.';
  const cuenta = concept.para === 'STARS' ? cuentaOf(get('cuenta')) : null;
  if (concept.para === 'STARS' && !cuenta) return 'Entra a STARS para donar.';
  return { ...concept, amount, name, whatsapp, ...(cuenta && { cuenta }) };
}

// La Constelación de STARS: al confirmar una donación, la zona queda abierta un mes. Si ya estaba abierta, el mes se suma al final.
// «cuenta» es la huella de la cuenta de STARS (la app nunca envía el identificador real). s/<cuenta> = lista de sus donaciones.
const cuentaOf = (v) => (/^[a-f0-9]{64}$/.test(String(v ?? '')) ? String(v) : null);
// La app STARS vive en otra dirección: estas respuestas se pueden leer desde ella.
const abierto = (r) => { r.headers.set('access-control-allow-origin', '*'); return r; };
const leer = async (k) => (await store().getWithMetadata(k, { type: 'json' }))?.data;
const deCuenta = async (cuenta) => (await Promise.all(((await leer('s/' + cuenta)) || []).map((id) => leer('d/' + id)))).filter((i) => i && i.para === 'STARS' && i.cuenta === cuenta);
async function anotarCuenta(item) {
  if (item.para !== 'STARS' || !item.cuenta) return;
  const ids = (await leer('s/' + item.cuenta)) || [];
  if (!ids.includes(item.id)) await store().setJSON('s/' + item.cuenta, [...ids, item.id].slice(-60));
}
function unMes(desde) {
  const d = new Date(desde), dia = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(Math.min(dia, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.toISOString();
}
// Se llama cada vez que cambia el estado de una donación.
async function vigencia(item) {
  if (item.para !== 'STARS' || !item.cuenta || item.status !== 'revisado') { delete item.hasta; return; }
  if (item.hasta) return;
  const ahora = new Date().toISOString();
  const otras = (await deCuenta(item.cuenta)).filter((i) => i.id !== item.id && i.status === 'revisado' && i.hasta).map((i) => i.hasta);
  item.hasta = unMes([ahora, ...otras].sort().pop());
}
async function estadoStars(v) {
  const cuenta = cuentaOf(v);
  if (!cuenta) return fail(400, 'Cuenta no válida.');
  const items = await deCuenta(cuenta);
  const hasta = items.filter((i) => i.status === 'revisado' && i.hasta).map((i) => i.hasta).sort().pop() || '';
  const ultima = items.sort((a, b) => b.at.localeCompare(a.at))[0];
  return json({ ok: true, activa: hasta > new Date().toISOString(), hasta, pendiente: items.some((i) => i.status === 'nuevo'), cada: ultima ? ultima.detalle : '', valor: ultima ? ultima.amount : 0 });
}

const newId = () => Date.now().toString(36) + '-' + randomUUID().slice(0, 8);
// El registro que la misma persona empezó y que todavía no tiene comprobante.
const started = async (id) => {
  const item = /^[a-z0-9]+-[a-f0-9]{8}$/.test(String(id ?? '')) && (await store().getWithMetadata('d/' + id, { type: 'json' }))?.data;
  return item && item.sinComp ? item : null;
};

async function start(req) {
  const b = await req.json().catch(() => ({}));
  if (b.web) return json({ ok: true, id: newId() }); // campo trampa para robots
  const datos = await dataOf((k) => b[k]);
  if (typeof datos === 'string') return fail(400, datos);
  const antes = await started(b.id);
  const sigue = antes && antes.status === 'iniciado'; // «Cambiar» corrige el mismo registro
  const id = sigue ? antes.id : newId();
  const item = { id, at: sigue ? antes.at : new Date().toISOString(), ...datos, status: 'iniciado', sinComp: true };
  await store().setJSON('d/' + id, item);
  await anotarCuenta(item);
  return json({ ok: true, id });
}

async function submit(req) {
  if (Number(req.headers.get('content-length') || 0) > MAX_BYTES + 20000) return fail(413, 'El archivo supera los 5 MB. Prueba con una captura.');
  let form;
  try { form = await req.formData(); } catch { return fail(400, 'No pudimos leer el envío. Intenta de nuevo.'); }
  if (form.get('web')) return json({ ok: true }); // campo trampa para robots
  const datos = await dataOf((k) => form.get(k));
  if (typeof datos === 'string') return fail(400, datos);
  const file = form.get('archivo');
  if (!file || typeof file === 'string' || !file.size) return fail(400, 'Adjunta la foto o el PDF del comprobante.');
  if (file.size > MAX_BYTES) return fail(413, 'El archivo supera los 5 MB. Prueba con una captura.');
  const buf = await file.arrayBuffer();
  const type = sniff(buf);
  if (!type) return fail(400, 'Solo se aceptan archivos JPG, PNG o PDF.');
  const antes = await started(form.get('id'));
  const id = antes ? antes.id : newId();
  await store().set('f/' + id, buf, { metadata: { type } });
  // La huella del archivo avisa en el panel si el mismo comprobante se envió dos veces.
  const huella = createHash('sha256').update(Buffer.from(buf)).digest('hex').slice(0, 20);
  // Si ya lo habían confirmado sin comprobante, se queda confirmado, con lo que corrigió el panel, y solo se le agrega el archivo.
  const { sinComp, ...previo } = antes || {};
  const item = previo.status === 'revisado' ? { ...previo, huella } : { id, at: new Date().toISOString(), ...datos, huella, status: 'nuevo' };
  await store().setJSON('d/' + id, item);
  await anotarCuenta(item);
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
  return json({ ok: true, eventos: await events(), items: items.filter(Boolean).sort((a, b) => b.at.localeCompare(a.at)) });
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
  const id = newId();
  const item = { id, at: at.toISOString(), amount, name: '', nota: clean(b.nota, 120), status: 'sinid', manual: true };
  await store().setJSON('d/' + id, item);
  return json({ ok: true, item });
}

async function setEvent(req) {
  const b = await req.json().catch(() => ({}));
  const nombre = clean(b.nombre, 60);
  if (nombre.length < 3) return fail(400, 'Escribe el nombre del evento.');
  const eventos = await events();
  const e = eventos.find((x) => x.nombre.toLowerCase() === nombre.toLowerCase());
  if (e) e.abierto = b.abierto === true;
  else if (b.abierto === true) eventos.push({ nombre, abierto: true });
  else return fail(404, 'Evento no encontrado.');
  await store().setJSON('eventos', eventos);
  return json({ ok: true, eventos });
}

async function cross(req, id) {
  const b = await req.json().catch(() => ({}));
  const pago = (await store().getWithMetadata('d/' + id, { type: 'json' }))?.data;
  const plata = (await store().getWithMetadata('d/' + String(b.con), { type: 'json' }))?.data;
  if (!pago || !plata) return fail(404, 'Aporte no encontrado.');
  if (!['nuevo', 'iniciado'].includes(pago.status) || plata.status !== 'sinid') return fail(400, 'Uno de los dos ya estaba resuelto. Actualiza el panel.');
  if (pago.amount !== plata.amount) return fail(400, 'Los valores no son iguales.');
  plata.status = 'cruzado'; plata.con = pago.id;
  pago.status = 'revisado'; pago.con = plata.id; pago.entro = plata.at;
  await vigencia(pago);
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
    const concept = await conceptOf(b.para, b.detalle);
    if (typeof concept === 'string') return fail(400, concept);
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
  await vigencia(item);
  await store().setJSON('d/' + id, item);
  return json({ ok: true, item });
}

export default async (req) => {
  const parts = new URL(req.url).pathname.replace(/^\/api\/generosidad\/?/, '').split('/').filter(Boolean);
  const m = req.method;
  try {
    if (!parts.length && m === 'POST') return abierto(await submit(req));
    if (parts[0] === 'inicio' && parts.length === 1 && m === 'POST') return abierto(await start(req));
    if (parts[0] === 'eventos' && parts.length === 1 && m === 'GET') return json({ ok: true, eventos: (await events()).filter((e) => e.abierto).map((e) => e.nombre) });
    if (parts[0] === 'stars' && parts.length === 2 && m === 'GET') return abierto(await estadoStars(parts[1]));
    if (parts[0] === 'admin') {
      const denied = await checkKey(req);
      if (denied) return denied;
      if (parts.length === 1 && m === 'GET') return await list();
      if (parts[1] === 'file' && parts[2] && m === 'GET') return await getFile(parts[2]);
      if (parts.length === 2 && parts[1] === 'nuevo' && m === 'POST') return await addUnknown(req);
      if (parts.length === 2 && parts[1] === 'eventos' && m === 'POST') return await setEvent(req);
      if (parts.length === 3 && parts[2] === 'cruzar' && m === 'POST') return await cross(req, parts[1]);
      if (parts.length === 2 && m === 'POST') return await update(req, parts[1]);
    }
    return fail(404, 'No existe.');
  } catch (e) {
    console.error('generosidad', e);
    return abierto(fail(500, 'Algo falló. Intenta de nuevo.'));
  }
};
