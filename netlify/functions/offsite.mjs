// OFFSITE · la mesa de Juan y Lili (no es un evento de LHSCOL)
// Netlify Function (v2) + Netlify Blobs. Los nombres, teléfonos, pagos y fotos de la gente viven solo en Blobs.
//
// Invitado (con su enlace personal):
//   GET  /api/offsite/i/:token                   Su invitación. La página del Offsite solo se entrega si ya confirmó.
//   POST /api/offsite/i/:token/responder         { respuesta: 'si' | 'no', hijos: [{ nombre, edad }] }. Quien confirmó no puede desconfirmar solo.
//   POST /api/offsite/i/:token/pago              ?valor=&metodo=&recibio= y la foto del comprobante en el cuerpo
//   GET  /api/offsite/i/:token/archivo/:nombre   Fotos del grupo y audio (Blobs, archivo/<nombre>)
// Panel (cabecera x-admin-key; Juan todo, Carlos solo la plata):
//   GET  /api/offsite/admin/todo
//   GET  /api/offsite/admin/comprobante/:invitado/:pago
//   POST /api/offsite/admin/accion               { accion, ... }

import { getStore } from '@netlify/blobs';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { pagina, textos, PREGUNTAS, leerPreguntas } from '../lib/offsite_pagina.mjs';
import { MENSAJES, PARA, destinos, toca } from '../lib/offsite_mensajes.mjs';

export const config = { path: '/api/offsite/*' };

const CLAVE = 'edicion/2027';
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_PAGOS = 40;
const PRIVADOS = [1, 2, 3].flatMap((s) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => `o${s}_${k}`)).concat('comida', 'comida2'); // solo para quien confirmó
const ABIERTOS = ['audio', 'carta'];

const INICIAL = {
  ajustes: {
    valorPersona: 350000,
    fechas: ['2027-01-15', '2027-02-15', '2027-03-15', '2027-04-15', '2027-05-15'],
    confirmarHasta: '2026-12-31',
    cupo: 25, // la finca: niños incluidos
    costoFinca: 0,
    cuenta: '', // la escribe Juan en el panel
    mostrarHabitaciones: false,
    mostrarComidas: false,
  },
  invitados: [],
  gastos: [],
  habitaciones: [
    ...[1, 2, 3, 4, 5].map((n) => ({ id: 'h' + n, nombre: 'Habitación ' + n, camas: 'Cama doble', tope: 2 })),
    { id: 'h6', nombre: 'Habitación 6', camas: 'Cama doble y camarote', tope: 4 },
    ...[7, 8, 9, 10].map((n) => ({ id: 'h' + n, nombre: 'Habitación ' + n, camas: 'Camas sencillas', tope: n === 10 ? 2 : 3 })),
  ],
  comidas: [
    ['c1', 'Viernes', 'Cena de bienvenida'], ['c2', 'Sábado', 'Desayuno'], ['c3', 'Sábado', 'Almuerzo'], ['c4', 'Sábado', 'Asado'],
    ['c5', 'Domingo', 'Desayuno'], ['c6', 'Domingo', 'Almuerzo'], ['c7', 'Domingo', 'Cena'], ['c8', 'Lunes', 'Desayuno'],
  ].map(([id, dia, nombre]) => ({ id, dia, nombre, quienes: [], menu: '' })),
};

// ───────── utilidades ─────────
const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
class HttpError extends Error { constructor(status, code, m) { super(m); this.status = status; this.code = code; } }
const no = (status, code, m) => { throw new HttpError(status, code, m); };
const azar = (n) => randomBytes(n).toString('base64url');
const ahora = () => new Date().toISOString();
const hoyCo = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
const limpio = (v, max = 120) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const parrafo = (v, max) => String(v ?? '').replace(/[<>\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
const plata = (v) => Math.max(0, Math.min(1e9, Math.round(Number(String(v ?? '').replace(/\D/g, '')) || 0)));
const entero = (v, max) => Math.max(0, Math.min(max, parseInt(v, 10) || 0));
const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s + 'T12:00:00Z'));
const QUIEN = ['Juan', 'Carlos'];
const METODOS = ['transferencia', 'efectivo'];
function telefono(raw) {
  const s = String(raw ?? '').trim();
  let d = s.replace(/\D/g, '');
  if (s.startsWith('00')) d = d.slice(2);
  if (d.length === 10 && d.startsWith('3')) return '57' + d;
  if (d.length === 12 && d.startsWith('573')) return d;
  return /^(\+|00)/.test(s) && d.length >= 8 && d.length <= 15 ? d : null;
}

// ───────── cuentas ─────────
export const pagan = (i) => (i.tipo === 'pareja' ? 2 : 1);
export const cabezas = (i) => pagan(i) + i.hijos.length;
// Niños que van (no pagan, pero ocupan cupo): [{ nombre, edad }]
function losHijos(l) {
  const r = (Array.isArray(l) ? l : []).map((h) => ({ nombre: limpio(h?.nombre, 40), edad: String(h?.edad ?? '').trim() })).filter((h) => h.nombre || h.edad);
  if (r.length > 8) no(400, 'hijos', 'Son muchos niños para una sola invitación. Escríbele a Juan.');
  for (const h of r) if (h.nombre.length < 2 || !/^\d{1,2}$/.test(h.edad) || Number(h.edad) > 17) no(400, 'hijos', 'Escribe el nombre y la edad de cada niño (de 0 a 17 años).');
  return r.map((h) => ({ nombre: h.nombre, edad: Number(h.edad) }));
}
export function cuenta(a, i, hoy = hoyCo()) {
  const total = a.valorPersona * pagan(i), n = a.fechas.length, base = Math.floor(total / n);
  const pagado = i.pagos.filter((p) => p.estado === 'aprobado').reduce((s, p) => s + p.valor, 0);
  const revision = i.pagos.filter((p) => p.estado === 'revision').reduce((s, p) => s + p.valor, 0);
  let suma = 0, sigue = false;
  const cuotas = a.fechas.map((fecha, k) => {
    const valor = k === n - 1 ? total - base * (n - 1) : base;
    suma += valor;
    let estado = 'pendiente';
    if (pagado >= suma) estado = 'recibida';
    else if (pagado + revision >= suma) estado = 'revision';
    else if (fecha < hoy) estado = 'atrasada';
    else if (!sigue) estado = 'sigue';
    if (estado === 'atrasada' || estado === 'sigue') sigue = true;
    return { fecha, valor, estado, falta: Math.max(0, Math.min(valor, suma - pagado)) };
  });
  const debe = cuotas.filter((c) => c.fecha < hoy).reduce((s, c) => s + c.falta, 0);
  return { total, pagado, revision, falta: Math.max(0, total - pagado), debe, cuotas, proxima: cuotas.find((c) => c.estado === 'atrasada' || c.estado === 'sigue') || null };
}
const preguntas = (e) => e.preguntas || PREGUNTAS; // hasta que Juan cambie la primera
const mensajes = (e) => (e.mensajes || MENSAJES).map(({ enviados, ...m }) => {
  const d = destinos({ ...m, enviados }, vivos(e), (i) => cuenta(e.ajustes, i));
  return { ...m, destinos: d, toca: toca(m, hoyCo()) && d.some((x) => !x.at) };
}).sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
const vivos = (e) => e.invitados.filter((i) => !i.quitadoAt);
export function resumen(e) {
  const g = vivos(e), si = g.filter((i) => i.estado === 'confirmado');
  const pagos = e.invitados.flatMap((i) => i.pagos), ok = pagos.filter((p) => p.estado === 'aprobado'), gastos = e.gastos.filter((x) => !x.anuladoAt);
  const s = (l) => l.reduce((t, x) => t + x.valor, 0);
  const caja = {};
  for (const q of QUIEN) caja[q] = s(ok.filter((p) => p.recibio === q)) - s(gastos.filter((x) => x.quien === q));
  return {
    invitaciones: g.length, invitados: g.reduce((t, i) => t + cabezas(i), 0),
    confirmados: si.reduce((t, i) => t + cabezas(i), 0), pagan: si.reduce((t, i) => t + pagan(i), 0), ninos: si.reduce((t, i) => t + i.hijos.length, 0),
    sinResponder: g.filter((i) => i.estado === 'invitado').length, noPueden: g.filter((i) => i.estado === 'no').length,
    esperado: si.reduce((t, i) => t + e.ajustes.valorPersona * pagan(i), 0), recibido: s(ok), gastado: s(gastos), saldo: s(ok) - s(gastos), caja,
    porRevisar: pagos.filter((p) => p.estado === 'revision').length,
    atrasado: si.reduce((t, i) => t + cuenta(e.ajustes, i).debe, 0),
  };
}

// ───────── almacén ─────────
const almacen = () => globalThis.__offsiteTestStore || getStore({ name: 'offsite-2027', consistency: 'strong' });
async function leer(k) { const r = await almacen().getWithMetadata(k, { type: 'json' }); return r ? { data: r.data, etag: r.etag } : { data: null, etag: null }; }
const edicion = async () => (await leer(CLAVE)).data || structuredClone(INICIAL);
async function cambiar(fn) {
  for (let k = 0; k < 16; k++) {
    const { data, etag } = await leer(CLAVE);
    const e = data || structuredClone(INICIAL);
    const r = await fn(e);
    if (r === false) return e;
    const w = await almacen().setJSON(CLAVE, e, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
    if (w.modified) return e;
    await new Promise((x) => setTimeout(x, 20 + Math.random() * 60 * Math.min(k + 1, 6)));
  }
  no(503, 'ocupado', 'Hay mucho movimiento al mismo tiempo. Intenta de nuevo en un momento.');
}
async function archivo(k) {
  const r = await almacen().getWithMetadata(k, { type: 'arrayBuffer' });
  return r || null;
}
const servir = (r, tipo) => new Response(r.data, { headers: { 'content-type': r.metadata?.tipo || tipo, 'cache-control': 'private, max-age=600', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff' } });

// ───────── invitado ─────────
function buscar(e, t) {
  const a = createHash('sha256').update(String(t)).digest();
  const i = vivos(e).find((x) => timingSafeEqual(a, createHash('sha256').update(x.token).digest()));
  return i || no(404, 'no_existe', 'No encontramos esta invitación. Escríbele a Juan o a Lili.');
}
const cerrada = (e) => hoyCo() > e.ajustes.confirmarHasta;
function vista(e, i, { ver = false } = {}) {
  const a = e.ajustes, r = { ok: true, estado: i.estado, tipo: i.tipo, t: textos(i, a), linea: i.linea || '', hijos: i.hijos, cerrada: cerrada(e) && i.estado !== 'confirmado' };
  if (ver) r.ver = true;
  if (i.estado === 'confirmado' || ver) {
    const h = a.mostrarHabitaciones ? e.habitaciones.find((x) => x.id === i.habitacion) : null;
    const c = a.mostrarComidas ? e.comidas.filter((x) => x.quienes.includes(i.id)) : null;
    r.pagina = pagina(i, a, cuenta(a, i), { habitacion: h, comidas: c, preguntas: leerPreguntas(preguntas(e), a, i.tipo === 'persona'), token: i.token });
  }
  return r;
}
async function verInvitacion(req, t) {
  const ver = new URL(req.url).searchParams.get('ver') === '1';
  if (ver) { await quienEs(req); const e = await edicion(); return json(vista(e, buscar(e, t), { ver: true })); }
  let e = await edicion();
  if (!buscar(e, t).abiertoAt) e = await cambiar((x) => { const i = buscar(x, t); if (i.abiertoAt) return false; i.abiertoAt = ahora(); });
  return json(vista(e, buscar(e, t)));
}
async function responder(req, t) {
  const b = await req.json().catch(() => ({}));
  if (b.respuesta !== 'si' && b.respuesta !== 'no') no(400, 'respuesta', 'No entendimos la respuesta.');
  const hijos = b.respuesta === 'si' && b.hijos !== undefined ? losHijos(b.hijos) : null;
  const e = await cambiar((x) => {
    const i = buscar(x, t);
    if (i.estado === 'confirmado') { if (b.respuesta === 'no') no(409, 'ya_confirmo', 'Ya habías confirmado. Si algo cambió, habla con Juan o con Lili.'); return false; }
    if (cerrada(x)) no(409, 'cerrada', 'Ya cerramos la lista. Escríbele a Juan o a Lili.');
    i.estado = b.respuesta === 'si' ? 'confirmado' : 'no';
    if (hijos) i.hijos = hijos;
    i.respondioAt = ahora();
  });
  return json(vista(e, buscar(e, t)));
}
function tipoDe(buf) {
  const b = new Uint8Array(buf.slice(0, 4));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'application/pdf';
  return null;
}
async function reportar(req, t) {
  const q = new URL(req.url).searchParams;
  const valor = plata(q.get('valor')), metodo = q.get('metodo'), recibio = q.get('recibio');
  if (Number(req.headers.get('content-length') || 0) > MAX_BYTES) no(413, 'pesa', 'La foto pesa mucho. Prueba con una captura de pantalla.');
  const buf = await req.arrayBuffer();
  if (buf.byteLength > MAX_BYTES) no(413, 'pesa', 'La foto pesa mucho. Prueba con una captura de pantalla.');
  if (valor < 1000) no(400, 'valor', 'Escribe el valor que pagaste.');
  if (!METODOS.includes(metodo)) no(400, 'metodo', 'Escoge cómo se pagó.');
  if (!QUIEN.includes(recibio)) no(400, 'recibio', 'Escoge a quién se le pagó.');
  const tipo = buf.byteLength ? tipoDe(buf) : null;
  if (metodo === 'transferencia' && !buf.byteLength) no(400, 'foto', 'Falta la foto del comprobante.');
  if (buf.byteLength && !tipo) no(400, 'foto', 'El comprobante debe ser una foto o un PDF.');
  const huella = tipo ? createHash('sha256').update(Buffer.from(buf)).digest('hex') : '';
  const id = azar(6), previo = buscar(await edicion(), t);
  if (previo.estado !== 'confirmado') no(409, 'sin_confirmar', 'Primero confirma que vas.');
  if (tipo) await almacen().set(`comprobante/${previo.id}/${id}`, buf, { metadata: { tipo } });
  const e = await cambiar((x) => {
    const i = buscar(x, t);
    if (i.estado !== 'confirmado') no(409, 'sin_confirmar', 'Primero confirma que vas.');
    if (i.pagos.length >= MAX_PAGOS) no(409, 'muchos', 'Ya hay muchos pagos reportados. Escríbele a Juan.');
    const repetido = !!huella && x.invitados.some((o) => o.pagos.some((p) => p.huella === huella && p.estado !== 'rechazado' && p.estado !== 'anulado'));
    i.pagos.push({ id, at: ahora(), dijo: valor, valor, metodo, recibio, estado: 'revision', ...(tipo ? { tipo, huella } : {}), ...(repetido ? { repetido } : {}) });
  });
  return json(vista(e, buscar(e, t)));
}
async function archivoInvitado(req, t, nombre) {
  const e = await edicion(), i = buscar(e, t);
  if (!ABIERTOS.includes(nombre) && !PRIVADOS.includes(nombre)) no(404, 'no_existe', 'No existe.');
  if (PRIVADOS.includes(nombre) && i.estado !== 'confirmado' && !(await quienEs(req).catch(() => null))) no(403, 'sin_confirmar', 'Primero confirma que vas.');
  const r = await archivo('archivo/' + nombre);
  return r ? servir(r, nombre === 'audio' ? 'audio/mpeg' : 'image/jpeg') : no(404, 'no_existe', 'No existe.');
}

// ───────── panel ─────────
async function quienEs(req) {
  const larga = process.env.VISION_ADMIN_KEY || process.env.MESA_ADMIN_KEY || '', corta = process.env.JUAN_CLAVE || '', carlos = process.env.CARLOS_CLAVE || '';
  if (larga.length < 8 && corta.length < 4) no(503, 'sin_clave', 'Falta configurar la clave en Netlify.');
  const a = createHash('sha256').update(req.headers.get('x-admin-key') || '').digest();
  const es = (k, min) => k.length >= min && timingSafeEqual(a, createHash('sha256').update(k).digest());
  if (es(larga, 8) || es(corta, 4)) return 'juan';
  if (carlos !== (process.env.EQUIPO_CLAVE || '') && es(carlos, 4)) return 'carlos';
  await new Promise((r) => setTimeout(r, 600));
  no(401, 'clave', 'Clave incorrecta.');
}
const todo = (e, rol) => ({
  ok: true, rol, hoy: hoyCo(), ajustes: e.ajustes, resumen: resumen(e), habitaciones: e.habitaciones, comidas: e.comidas, preguntas: leerPreguntas(preguntas(e), e.ajustes),
  gastos: e.gastos.filter((g) => !g.anuladoAt),
  ...(rol === 'juan' ? { mensajes: mensajes(e) } : {}),
  invitados: vivos(e).map(({ token, ...i }) => ({ ...i, ...(rol === 'juan' || i.estado === 'confirmado' ? { token } : {}), cuenta: cuenta(e.ajustes, i) })),
});
const DE_CARLOS = new Set(['aprobar', 'rechazar', 'anular', 'pago', 'gasto', 'gasto-anular', 'marca']);

function datosInvitado(e, b, i) {
  const nombre = limpio(b.nombre, 60);
  if (nombre.length < 2) no(400, 'nombre', 'Escribe el nombre como quieres que salga en el sobre.');
  const tel = String(b.tel || '').trim() ? telefono(b.tel) : ''; // vacío: Juan la envía a un grupo
  if (!tel && String(b.tel || '').trim()) no(400, 'tel', 'Escribe un WhatsApp válido (10 dígitos) o déjalo vacío.');
  if (tel && vivos(e).some((o) => o !== i && o.tel === tel)) no(409, 'repetido', 'Ese WhatsApp ya está en otra invitación.');
  const tipo = b.tipo === 'pareja' ? 'pareja' : 'persona';
  return { nombre, tel, tipo, genero: tipo === 'persona' && ['h', 'm'].includes(b.genero) ? b.genero : '', hijos: losHijos(b.hijos), linea: parrafo(b.linea, 240), nota: parrafo(b.nota, 300) };
}
async function accion(req, rol) {
  const b = await req.json().catch(() => ({}));
  if (rol !== 'juan' && !DE_CARLOS.has(b.accion)) no(403, 'solo_juan', 'Esto solo lo cambia Juan.');
  const e = await cambiar((x) => {
    const at = ahora();
    const inv = () => vivos(x).find((i) => i.id === b.id) || no(404, 'no_existe', 'No encontramos esa invitación.');
    const pago = (i) => i.pagos.find((p) => p.id === b.pago) || no(404, 'no_existe', 'No encontramos ese pago.');
    const quien = () => (QUIEN.includes(b.quien) ? b.quien : no(400, 'quien', 'Escoge si fue Juan o Carlos.'));
    const lista = () => (x.preguntas ||= structuredClone(PREGUNTAS));
    const una = () => lista().find((y) => y.id === b.id) || no(404, 'no_existe', 'No encontramos esa pregunta.');
    const msjs = () => (x.mensajes ||= structuredClone(MENSAJES));
    const msj = () => msjs().find((y) => y.id === b.id) || no(404, 'no_existe', 'No encontramos ese mensaje.');
    const A = {
      agregar() { x.invitados.push({ id: azar(6), token: azar(18), ...datosInvitado(x, b), estado: 'invitado', habitacion: '', pagos: [], creadoAt: at }); },
      editar() { const i = inv(); Object.assign(i, datosInvitado(x, b, i)); },
      estado() { const i = inv(); if (!['invitado', 'confirmado', 'no'].includes(b.estado)) no(400, 'estado', 'Estado desconocido.'); i.estado = b.estado; i.cambioJuanAt = at; if (b.estado !== 'confirmado') { i.habitacion = ''; x.comidas.forEach((c) => { c.quienes = c.quienes.filter((q) => q !== i.id); }); } },
      quitar() { const i = inv(); if (i.pagos.some((p) => p.estado === 'aprobado' || p.estado === 'revision')) no(409, 'con_pagos', 'Tiene pagos registrados. Anúlalos primero, cuando le devuelvas la plata.'); i.quitadoAt = at; x.comidas.forEach((c) => { c.quienes = c.quienes.filter((q) => q !== i.id); }); },
      marca() { const i = inv(); if (!['enviadoAt', 'recordadoAt', 'cuotaAt'].includes(b.marca)) no(400, 'marca', 'Marca desconocida.'); i[b.marca] = at; },
      aprobar() { const p = pago(inv()); if (p.estado !== 'revision') no(409, 'revisado', 'Ese pago ya se había revisado.'); const v = plata(b.valor); if (!v) no(400, 'valor', 'Escribe el valor que llegó.'); Object.assign(p, { estado: 'aprobado', valor: v, recibio: quien(), revisadoAt: at, reviso: rol }); },
      rechazar() { const p = pago(inv()); if (p.estado !== 'revision') no(409, 'revisado', 'Ese pago ya se había revisado.'); Object.assign(p, { estado: 'rechazado', revisadoAt: at, reviso: rol }); },
      anular() { const p = pago(inv()); if (p.estado !== 'aprobado') no(409, 'revisado', 'Ese pago no está aprobado.'); Object.assign(p, { estado: 'anulado', anuladoAt: at, reviso: rol }); },
      pago() { const i = inv(); if (i.estado !== 'confirmado') no(409, 'sin_confirmar', 'Esa invitación no está confirmada.'); const v = plata(b.valor); if (!v) no(400, 'valor', 'Escribe el valor.'); i.pagos.push({ id: azar(6), at, dijo: v, valor: v, metodo: METODOS.includes(b.metodo) ? b.metodo : 'efectivo', recibio: quien(), estado: 'aprobado', revisadoAt: at, reviso: rol, aMano: true }); },
      gasto() { const v = plata(b.valor), que = limpio(b.que, 100); if (!que) no(400, 'que', 'Escribe en qué se gastó.'); if (!v) no(400, 'valor', 'Escribe el valor.'); x.gastos.push({ id: azar(6), at, fecha: esFecha(b.fecha) ? b.fecha : hoyCo(), que, valor: v, quien: quien(), anoto: rol }); },
      'gasto-anular'() { const g = x.gastos.find((y) => y.id === b.id && !y.anuladoAt) || no(404, 'no_existe', 'No encontramos ese gasto.'); g.anuladoAt = at; g.anulo = rol; },
      asignar() { const i = inv(); if (i.estado !== 'confirmado') no(409, 'sin_confirmar', 'Esa invitación no está confirmada.'); if (b.habitacion && !x.habitaciones.some((h) => h.id === b.habitacion)) no(400, 'habitacion', 'No existe esa habitación.'); i.habitacion = b.habitacion || ''; },
      habitacion() { const h = x.habitaciones.find((y) => y.id === b.id) || no(404, 'no_existe', 'No existe esa habitación.'); Object.assign(h, { nombre: limpio(b.nombre, 40) || h.nombre, camas: limpio(b.camas, 60), tope: Math.max(1, entero(b.tope, 12)) }); },
      comida() { const c = x.comidas.find((y) => y.id === b.id) || no(404, 'no_existe', 'No existe esa comida.'); const ids = new Set(vivos(x).filter((i) => i.estado === 'confirmado').map((i) => i.id)); c.quienes = [...new Set(Array.isArray(b.quienes) ? b.quienes : [])].filter((q) => ids.has(q)); c.menu = limpio(b.menu, 160); },
      mensaje() {
        const m = { fecha: b.fecha, titulo: limpio(b.titulo, 60), texto: parrafo(b.texto, 700), para: b.para, link: b.link === true }, l = msjs();
        if (!esFecha(m.fecha)) no(400, 'fecha', 'Escoge la fecha.');
        if (!m.titulo) no(400, 'titulo', 'Ponle un nombre al mensaje.');
        if (!m.texto) no(400, 'texto', 'Escribe el mensaje.');
        if (!PARA.includes(m.para)) no(400, 'para', 'Escoge a quién va.');
        if (b.id) Object.assign(msj(), m);
        else { if (l.length >= 60) no(409, 'muchos', 'Ya hay 60 mensajes. Quita alguno primero.'); l.push({ id: azar(6), ...m }); }
      },
      'mensaje-enviado'() { const i = vivos(x).find((y) => y.id === b.inv) || no(404, 'no_existe', 'No encontramos esa invitación.'); (msj().enviados ||= {})[i.id] = at; },
      'mensaje-quitar'() { const l = msjs(); l.splice(l.indexOf(msj()), 1); },
      pregunta() {
        const q = limpio(b.q, 140), r = parrafo(b.r, 700), l = lista();
        if (q.length < 3) no(400, 'q', 'Escribe la pregunta.');
        if (!r) no(400, 'r', 'Escribe la respuesta.');
        if (b.id) { const y = una(), [v] = leerPreguntas([y], x.ajustes); if (v.q !== q || v.r !== r) l[l.indexOf(y)] = { id: y.id, q, r }; }
        else { if (l.length >= 40) no(409, 'muchas', 'Ya hay 40 preguntas. Quita alguna primero.'); l.push({ id: azar(6), q, r }); }
      },
      'pregunta-mover'() { const l = lista(), k = l.indexOf(una()), d = k + (b.a === 'subir' ? -1 : 1); if (d >= 0 && d < l.length) [l[k], l[d]] = [l[d], l[k]]; },
      'pregunta-quitar'() { const l = lista(); l.splice(l.indexOf(una()), 1); },
      ajustes() {
        const fechas = (Array.isArray(b.fechas) ? b.fechas : []).filter(Boolean);
        if (!fechas.length || fechas.length > 12 || !fechas.every(esFecha)) no(400, 'fechas', 'Revisa las fechas de las cuotas.');
        const valorPersona = plata(b.valorPersona);
        if (valorPersona < 1000) no(400, 'valor', 'Escribe el valor por persona.');
        if (!esFecha(b.confirmarHasta)) no(400, 'fecha', 'Revisa la fecha para confirmar.');
        Object.assign(x.ajustes, { valorPersona, fechas: [...new Set(fechas)].sort(), confirmarHasta: b.confirmarHasta, cupo: Math.max(1, entero(b.cupo, 200)), costoFinca: plata(b.costoFinca), cuenta: parrafo(b.cuenta, 400), mostrarHabitaciones: b.mostrarHabitaciones === true, mostrarComidas: b.mostrarComidas === true });
      },
    };
    if (!Object.hasOwn(A, b.accion)) no(400, 'accion', 'Acción desconocida.');
    A[b.accion]();
  });
  return json(todo(e, rol));
}

// ───────── rutas ─────────
export default async (req) => {
  try {
    const [a, b, c, d] = new URL(req.url).pathname.replace(/^\/api\/offsite\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    const m = req.method;
    if (a === 'i' && b) {
      if (!c && m === 'GET') return await verInvitacion(req, b);
      if (c === 'responder' && m === 'POST') return await responder(req, b);
      if (c === 'pago' && m === 'POST') return await reportar(req, b);
      if (c === 'archivo' && d && m === 'GET') return await archivoInvitado(req, b, d);
    }
    if (a === 'admin') {
      const rol = await quienEs(req);
      if (b === 'avisos' && m === 'GET') { // para Hoy, en Staff
        if (rol !== 'juan') no(403, 'solo_juan', 'Esto solo lo ve Juan.');
        return json({ ok: true, mensajes: mensajes(await edicion()).filter((x) => x.toca).map((x) => ({ id: x.id, titulo: x.titulo, faltan: x.destinos.filter((y) => !y.at).length })) });
      }
      if (b === 'todo' && m === 'GET') return json(todo(await edicion(), rol));
      if (b === 'comprobante' && c && d && m === 'GET') {
        const r = /^[\w-]+$/.test(c + d) ? await archivo(`comprobante/${c}/${d}`) : null;
        return r ? servir(r, 'application/octet-stream') : no(404, 'no_existe', 'No está el comprobante.');
      }
      if (b === 'accion' && m === 'POST') return await accion(req, rol);
    }
    return json({ ok: false, error: 'no_existe', message: 'No existe.' }, 404);
  } catch (err) {
    if (err instanceof HttpError) return json({ ok: false, error: err.code, message: err.message }, err.status);
    console.error(err);
    return json({ ok: false, error: 'falla', message: 'Algo salió mal. Intenta de nuevo en un momento.' }, 500);
  }
};
