// Pruebas de la API del Offsite con un almacén simulado. Ejecutar: node --test tests/offsite.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const data = new Map();
const et = (v) => '"' + createHash('sha1').update(v).digest('hex') + '"';
const espera = () => new Promise((r) => setTimeout(r, Math.random() * 6));
globalThis.__offsiteTestStore = {
  async getWithMetadata(k, { type } = {}) { await espera(); const v = data.get(k); return v === undefined ? null : type === 'arrayBuffer' ? { data: v.buf, metadata: v.meta } : { data: JSON.parse(v.s), etag: et(v.s) }; },
  async setJSON(k, value, o = {}) { await espera(); const c = data.get(k); if ((o.onlyIfNew && c) || (o.onlyIfMatch && (!c || et(c.s) !== o.onlyIfMatch))) return { modified: false }; data.set(k, { s: JSON.stringify(value) }); return { modified: true }; },
  async set(k, buf, { metadata } = {}) { data.set(k, { buf, meta: metadata }); },
};
Object.assign(process.env, { VISION_ADMIN_KEY: 'clave-de-prueba', CARLOS_CLAVE: 'prueba-c', EQUIPO_CLAVE: 'prueba-e' });
const { default: h, cuenta } = await import('../netlify/functions/offsite.mjs');
const J = { 'x-admin-key': 'clave-de-prueba' }, C = { 'x-admin-key': 'prueba-c' };
async function call(path, { method = 'GET', body, raw, headers = {} } = {}) {
  const r = await h(new Request('http://x/api/offsite' + path, { method, headers, ...(raw ? { body: raw } : body ? { body: JSON.stringify(body) } : {}) }));
  return { code: r.status, ...((r.headers.get('content-type') || '').includes('json') ? await r.json() : { tipo: r.headers.get('content-type') }) };
}
const ac = (body, headers = J) => call('/admin/accion', { method: 'POST', body, headers });
const resp = (t, respuesta) => call(`/i/${t}/responder`, { method: 'POST', body: { respuesta } });
const JPG = (n) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n]);
let par, sol;
data.set('archivo/o1_1', { buf: JPG(1).buffer, meta: { tipo: 'image/jpeg' } });
data.set('archivo/carta', { buf: JPG(1).buffer, meta: { tipo: 'image/jpeg' } });

test('Juan agrega invitados; teléfono repetido o malo no entra; sin clave o con la del equipo, tampoco', async () => {
  let r = await ac({ accion: 'agregar', nombre: 'Pareja <b>Prueba</b>', tel: '3001112233', tipo: 'pareja', hijos: [{ nombre: 'Uno', edad: 6 }, { nombre: 'Dos', edad: '3' }] });
  assert.equal(r.code, 200); par = r.invitados[0]; assert.ok(!par.nombre.includes('<'));
  r = await ac({ accion: 'agregar', nombre: 'Sola', tel: '300 111 2244', tipo: 'persona', genero: 'm' }); sol = r.invitados[1];
  assert.equal((await ac({ accion: 'agregar', nombre: 'Otra', tel: '3001112233' })).code, 409);
  assert.equal((await ac({ accion: 'agregar', nombre: 'Otra', tel: '12' })).code, 400);
  assert.equal((await call('/admin/todo')).code, 401);
  assert.equal((await call('/admin/todo', { headers: { 'x-admin-key': 'prueba-e' } })).code, 401);
  assert.equal(r.resumen.invitados, 5);
});
test('sin confirmar no se entrega la página, ni las fotos del grupo, ni se reportan pagos', async () => {
  const r = await call('/i/' + par.token);
  assert.equal(r.estado, 'invitado'); assert.equal(r.pagina, undefined);
  assert.ok(!/70\.000|700\.000|cuota/i.test(JSON.stringify(r))); assert.ok(!JSON.stringify(r).includes('3001112233'));
  assert.equal((await call(`/i/${par.token}/archivo/o1_1`)).code, 403);
  assert.equal((await call(`/i/${par.token}/archivo/carta`)).code, 200);
  assert.equal((await call(`/i/${par.token}/pago?valor=140000&metodo=efectivo&recibio=Juan`, { method: 'POST' })).code, 409);
  assert.equal((await call('/i/no-existe')).code, 404);
  assert.ok((await call('/admin/todo', { headers: J })).invitados[0].abiertoAt);
});
test('confirma, ve la página y no puede desconfirmar solo; Juan sí lo cambia', async () => {
  const r = await resp(par.token, 'si');
  assert.equal(r.estado, 'confirmado'); assert.ok(r.pagina.includes('$700.000') && r.pagina.includes('$140.000'));
  assert.ok(r.pagina.includes('Valor estimado') && r.pagina.includes('Este valor puede cambiar') && r.pagina.includes('$350.000 por persona es un estimado'));
  assert.equal((await resp(par.token, 'no')).code, 409);
  assert.ok((await call('/i/' + par.token)).pagina);
  assert.equal((await call(`/i/${par.token}/archivo/o1_1`)).code, 200);
  assert.equal((await resp(sol.token, 'no')).estado, 'no');
  assert.ok((await resp(sol.token, 'si')).pagina.includes('$70.000'));
  assert.equal((await ac({ accion: 'estado', id: sol.id, estado: 'no' })).resumen.confirmados, 4);
  assert.equal((await call('/i/' + sol.token)).pagina, undefined);
  await ac({ accion: 'estado', id: sol.id, estado: 'confirmado' });
});
test('la carta dice el valor estimado antes de confirmar', async () => {
  const r = await ac({ accion: 'agregar', nombre: 'Antes', tel: '3001118888', tipo: 'persona', genero: 'h' }), i = r.invitados.at(-1);
  const d = await call('/i/' + i.token);
  assert.ok(JSON.stringify(d).includes('Valor estimado: $350.000 por persona. Puede cambiar') && !d.pagina);
  await ac({ accion: 'quitar', id: i.id });
});
test('niños: los escribe quien confirma, no pagan, ocupan cupo y se validan', async () => {
  const antes = (await call('/admin/todo', { headers: J })).resumen;
  const r = await ac({ accion: 'agregar', nombre: 'Con niños', tel: '3001119999', tipo: 'pareja' }), i = r.invitados.at(-1);
  const si = (hijos) => call(`/i/${i.token}/responder`, { method: 'POST', body: { respuesta: 'si', hijos } });
  for (const h of [[{ nombre: 'Samuel', edad: '' }], [{ nombre: '', edad: 4 }], [{ nombre: 'Samuel', edad: 25 }], Array(9).fill({ nombre: 'Samuel', edad: 4 })]) assert.equal((await si(h)).code, 400);
  assert.equal((await call('/i/' + i.token)).estado, 'invitado');
  const p = await si([{ nombre: 'Samuel', edad: '6' }, { nombre: 'Luna <i>', edad: 0 }]);
  assert.ok(p.pagina.includes('Samuel (6) y Luna i (0)') && p.pagina.includes('$700.000'));
  const d = await call('/admin/todo', { headers: J });
  assert.equal(d.resumen.confirmados, antes.confirmados + 4); assert.equal(d.resumen.ninos, antes.ninos + 2); assert.equal(d.resumen.esperado, antes.esperado + 700000);
  await ac({ accion: 'quitar', id: i.id });
});
test('pagos: comprobante obligatorio en transferencia, aprobación, caja de cada uno y saldo', async () => {
  const p = (q, raw) => call(`/i/${par.token}/pago?${q}`, { method: 'POST', raw });
  assert.equal((await p('valor=140000&metodo=transferencia&recibio=Juan')).code, 400);
  assert.equal((await p('valor=140000&metodo=transferencia&recibio=Juan', new Uint8Array([1, 2, 3, 4]))).code, 400);
  assert.ok((await p('valor=$140.000&metodo=transferencia&recibio=Juan', JPG(7))).pagina.includes('En revisión'));
  await p('valor=140000&metodo=transferencia&recibio=Juan', JPG(7));
  let r = await call('/admin/todo', { headers: C });
  const [a, b] = r.invitados[0].pagos; assert.ok(!a.repetido && b.repetido);
  assert.equal((await call(`/admin/comprobante/${par.id}/${a.id}`, { headers: C })).tipo, 'image/jpeg');
  r = await ac({ accion: 'aprobar', id: par.id, pago: a.id, valor: 140000, quien: 'Carlos' }, C);
  assert.equal(r.resumen.recibido, 140000); assert.equal(r.resumen.caja.Carlos, 140000);
  await ac({ accion: 'rechazar', id: par.id, pago: b.id }, C);
  assert.equal((await ac({ accion: 'aprobar', id: par.id, pago: a.id, valor: 1, quien: 'Juan' })).code, 409);
  r = await ac({ accion: 'gasto', que: 'Reserva', valor: '100.000', quien: 'Carlos' }, C);
  assert.equal(r.resumen.saldo, 40000); assert.equal(r.resumen.caja.Carlos, 40000);
  r = await ac({ accion: 'gasto-anular', id: r.gastos[0].id }, C); assert.equal(r.resumen.saldo, 140000);
  assert.equal(r.invitados[0].cuenta.falta, 560000);
});
test('Carlos solo mueve la plata', async () => {
  for (const accion of ['agregar', 'editar', 'estado', 'quitar', 'ajustes', 'asignar', 'comida']) assert.equal((await ac({ accion, id: par.id }, C)).code, 403);
});
test('habitaciones y comidas se le muestran al invitado solo cuando Juan lo activa', async () => {
  await ac({ accion: 'asignar', id: par.id, habitacion: 'h6' });
  await ac({ accion: 'comida', id: 'c3', quienes: [par.id, 'falso'], menu: 'Secreto' });
  assert.ok(!(await call('/i/' + par.token)).pagina.includes('Habitación 6'));
  const a = (await call('/admin/todo', { headers: J })).ajustes;
  await ac({ accion: 'ajustes', ...a, mostrarHabitaciones: true, mostrarComidas: true });
  const g = (await call('/i/' + par.token)).pagina;
  assert.ok(g.includes('Habitación 6') && g.includes('almuerzo del sábado') && !g.includes('Secreto'));
  const r = await ac({ accion: 'estado', id: par.id, estado: 'no' });
  assert.equal(r.invitados[0].habitacion, ''); assert.deepEqual(r.comidas[2].quienes, []);
  await ac({ accion: 'estado', id: par.id, estado: 'confirmado' });
});
test('no se quita a quien tiene pagos; después de anularlos, sí, y su link deja de abrir', async () => {
  assert.equal((await ac({ accion: 'quitar', id: par.id })).code, 409);
  const p = (await call('/admin/todo', { headers: J })).invitados[0].pagos[0];
  await ac({ accion: 'anular', id: par.id, pago: p.id });
  assert.equal((await ac({ accion: 'quitar', id: par.id })).code, 200);
  assert.equal((await call('/i/' + par.token)).code, 404);
});
test('pasada la fecha ya no se confirma, pero quien confirmó sigue entrando', async () => {
  let r = await ac({ accion: 'agregar', nombre: 'Tarde', tel: '3001112255' }); const t = r.invitados.at(-1).token;
  await ac({ accion: 'ajustes', ...r.ajustes, confirmarHasta: '2020-01-01' });
  assert.equal((await call('/i/' + t)).cerrada, true); assert.equal((await resp(t, 'si')).code, 409);
  assert.ok((await call('/i/' + sol.token)).pagina);
  await ac({ accion: 'ajustes', ...r.ajustes });
});
test('vista de prueba: pide clave y no cambia nada', async () => {
  const r = await ac({ accion: 'agregar', nombre: 'Vista', tel: '3001112266' }), i = r.invitados.at(-1);
  assert.equal((await call(`/i/${i.token}?ver=1`)).code, 401);
  assert.ok((await call(`/i/${i.token}?ver=1`, { headers: J })).pagina);
  assert.ok(!(await call('/admin/todo', { headers: J })).invitados.at(-1).abiertoAt);
});
test('cuotas: atrasada, abono parcial y todo pagado', () => {
  const a = { valorPersona: 350000, fechas: ['2027-01-15', '2027-02-15', '2027-03-15', '2027-04-15', '2027-05-15'] };
  const c = (v, hoy) => cuenta(a, { tipo: 'persona', pagos: v ? [{ estado: 'aprobado', valor: v }] : [] }, hoy);
  assert.equal(c(0, '2027-01-15').debe, 0); assert.equal(c(0, '2027-01-16').debe, 70000);
  const x = c(100000, '2027-02-20'); assert.equal(x.debe, 40000); assert.deepEqual(x.cuotas.map((q) => q.estado), ['recibida', 'atrasada', 'pendiente', 'pendiente', 'pendiente']);
  assert.equal(c(350000, '2027-06-01').falta, 0); assert.equal(c(350000, '2027-06-01').proxima, null);
});
test('muchos a la vez: no se pierde ninguna confirmación', async () => {
  let r; for (let k = 0; k < 10; k++) r = await ac({ accion: 'agregar', nombre: 'Grupo ' + k, tel: '30022200' + (10 + k) });
  const antes = r.resumen.confirmados, ts = r.invitados.slice(-10).map((i) => i.token);
  assert.ok((await Promise.all(ts.map((t) => resp(t, 'si')))).every((x) => x.estado === 'confirmado'));
  assert.equal((await call('/admin/todo', { headers: J })).resumen.confirmados, antes + 10);
});

test('sin número también entra (se envía a un grupo) y dos sin número no chocan', async () => {
  const a = await ac({ accion: 'agregar', nombre: 'De grupo uno', tel: '' }), b = await ac({ accion: 'agregar', nombre: 'De grupo dos' });
  assert.ok(a.ok && b.ok); assert.equal(b.invitados.at(-1).tel, ''); assert.notEqual(b.invitados.at(-1).token, b.invitados.at(-2).token);
});

test('preguntas: arrancan 10; Juan agrega, cambia, ordena y quita', async () => {
  const s = (await ac({ accion: 'agregar', nombre: 'Pre uno', tipo: 'persona', genero: 'h' })).invitados.at(-1), q = (await ac({ accion: 'agregar', nombre: 'Pre y dos', tipo: 'pareja' })).invitados.at(-1);
  const ve = async (g = s) => (await call('/i/' + g.token)).pagina, n = (x) => (x.match(/<details>/g) || []).length;
  await resp(s.token, 'si'); await resp(q.token, 'si');
  let x = await ve(), y = await ve(q);
  assert.equal(n(x), 10); assert.ok(x.includes('¿Cómo pago?') && x.includes('te avisamos con tiempo') && !x.includes('{valor}')); assert.ok(y.includes('¿Cómo pagamos?') && y.includes('Hablen directamente'));
  let r = await ac({ accion: 'pregunta', q: '¿Hay <b>señal</b>?', r: 'Sí.\nTambién hay wifi.' }); const id = r.preguntas.at(-1).id;
  x = await ve(); assert.ok(x.includes('También hay wifi') && x.includes('<br>') && !x.includes('<b>señal')); assert.equal(n(x), 11);
  const p4 = r.preguntas.find((z) => z.id === 'p4');
  await ac({ ...p4, accion: 'pregunta' }); assert.ok((await ve()).includes('¿Cómo pago?')); // guardar sin cambios no la toca
  await ac({ accion: 'pregunta', id: 'p4', q: '¿Cómo es el pago?', r: 'En efectivo.' }); assert.ok((await ve()).includes('¿Cómo es el pago?') && (await ve(q)).includes('¿Cómo es el pago?'));
  r = await ac({ accion: 'pregunta-mover', id, a: 'subir' }); assert.equal(r.preguntas.at(-2).id, id);
  r = await ac({ accion: 'pregunta-quitar', id }); assert.equal(r.preguntas.length, 10); assert.ok(!(await ve()).includes('También hay wifi'));
  assert.equal((await ac({ accion: 'pregunta', q: '', r: 'x' })).code, 400); assert.equal((await ac({ accion: 'pregunta', q: 'Hola?', r: ' ' })).code, 400); assert.equal((await ac({ accion: 'pregunta-quitar', id: 'zz' })).code, 404);
  assert.equal((await ac({ accion: 'pregunta', q: 'Hola?', r: 'x' }, C)).code, 403);
  for (const z of r.preguntas) await ac({ accion: 'pregunta-quitar', id: z.id }); x = await ve(); assert.equal(n(x), 0); assert.ok(!x.includes('id="preguntas"'));
});

test('mensajes: Juan los agrega, cambia, quita y marca enviados; salen a quien toca; Carlos no los ve', async () => {
  const { destinos, toca, MENSAJES } = await import('../netlify/lib/offsite_mensajes.mjs');
  const hoy = new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 10), av = () => call('/admin/avisos', { headers: J });
  let r = await call('/admin/todo', { headers: J }); assert.equal(r.mensajes.length, MENSAJES.length);
  const c = await call('/admin/todo', { headers: C }); assert.equal(c.mensajes, undefined); assert.equal((await call('/admin/avisos', { headers: C })).code, 403); assert.equal((await call('/admin/avisos')).code, 401);
  assert.equal((await ac({ accion: 'mensaje', fecha: hoy, titulo: 'x', texto: 'x', para: 'confirmado' }, C)).code, 403);
  const van = r.invitados.filter((i) => i.estado === 'confirmado');
  r = await ac({ accion: 'mensaje', fecha: hoy, titulo: 'Prueba', texto: 'Hola <b>a</b>', para: 'confirmado', link: true });
  let m = r.mensajes.find((x) => x.titulo === 'Prueba'); assert.equal(m.toca, true); assert.equal(m.destinos.length, van.length); assert.ok(!m.texto.includes('<'));
  assert.equal((await av()).mensajes.find((x) => x.id === m.id).faltan, van.length);
  for (const i of van) r = await ac({ accion: 'mensaje-enviado', id: m.id, inv: i.id });
  m = r.mensajes.find((x) => x.id === m.id); assert.ok(m.destinos.every((d) => d.at) && !m.toca); assert.ok(!(await av()).mensajes.some((x) => x.id === m.id));
  r = await ac({ accion: 'mensaje', id: m.id, fecha: '2027-05-01', titulo: 'Otro', texto: 'Y', para: 'invitado' }); m = r.mensajes.find((x) => x.id === m.id); assert.deepEqual([m.titulo, m.fecha, m.link, m.toca], ['Otro', '2027-05-01', false, false]);
  for (const [k, v] of [['fecha', '2027-13-45'], ['titulo', ''], ['texto', ' '], ['para', 'todos']]) assert.equal((await ac({ accion: 'mensaje', fecha: hoy, titulo: 'a', texto: 'b', para: 'invitado', [k]: v })).code, 400);
  r = await ac({ accion: 'mensaje-quitar', id: m.id }); assert.equal(r.mensajes.length, MENSAJES.length); assert.equal((await ac({ accion: 'mensaje-quitar', id: m.id })).code, 404);
  // cuota: solo a quien le falta algo de lo que vence pronto
  const cu = { f: [['2027-01-15', 0], ['2027-02-15', 40000], ['2027-03-15', 70000]], z: [['2027-01-15', 0], ['2027-02-15', 0], ['2027-03-15', 70000]] };
  const g = [{ id: 'f', estado: 'confirmado' }, { id: 'z', estado: 'confirmado' }, { id: 'n', estado: 'invitado' }];
  assert.deepEqual(destinos({ para: 'cuota', fecha: '2027-02-12' }, g, (i) => ({ cuotas: cu[i.id].map(([fecha, falta]) => ({ fecha, falta })) })), [{ id: 'f', at: '', valor: 40000, vence: '2027-02-15' }]);
  assert.deepEqual(['2027-02-11', '2027-02-12', '2027-02-18', '2027-02-19'].map((h2) => toca({ fecha: '2027-02-12' }, h2)), [false, true, true, false]);
});
