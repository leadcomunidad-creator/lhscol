// Pruebas del panel de VISIÓN (16-12-2026): quitar a una persona de un grupo,
// inscribir sin cobro (cortesía) y registrar abonos de quien queda debiendo.
// Usa datos de prueba y un almacenamiento simulado, igual que vision.test.mjs.
// No depende de la fecha de cierre: todo entra por el panel o con el cierre movido a 2099.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const data = new Map();
const etagOf = (v) => '"' + createHash('sha1').update(typeof v === 'string' ? v : Buffer.from(v)).digest('hex') + '"';
const mkStore = (ns) => ({
  async getWithMetadata(key, { type } = {}) {
    const v = data.get(ns + key); if (v === undefined) return null;
    return { data: type === 'arrayBuffer' ? v.buf : JSON.parse(v.s), etag: etagOf(v.s ?? v.buf), metadata: v.meta || {} };
  },
  async setJSON(key, value, opts = {}) {
    const cur = data.get(ns + key);
    if (opts.onlyIfNew && cur !== undefined) return { modified: false };
    if (opts.onlyIfMatch && (cur === undefined || etagOf(cur.s) !== opts.onlyIfMatch)) return { modified: false };
    const s = JSON.stringify(value); data.set(ns + key, { s }); return { modified: true, etag: etagOf(s) };
  },
  async set(key, buf, { metadata } = {}) { data.set(ns + key, { buf, meta: metadata }); return { modified: true }; },
});
globalThis.__visionTestStore = mkStore('v:');
globalThis.__mesaTestStore = mkStore('m:');
process.env.VISION_ADMIN_KEY = 'clave-de-prueba';
const { default: handler } = await import('../netlify/functions/vision.mjs');
const K = { 'x-admin-key': 'clave-de-prueba' };
async function call(path, { method = 'GET', body, raw, headers = {} } = {}) {
  const init = { method, headers: { 'content-type': raw ? 'application/octet-stream' : 'application/json', ...headers } };
  if (raw) init.body = raw; else if (body) init.body = JSON.stringify(body);
  const res = await handler(new Request('http://x/api/vision' + path, init), { ip: '1.2.3.4' });
  return { code: res.status, ...(await res.json()) };
}
const act = (groupId, action, extra = {}) => call('/admin/group', { method: 'POST', headers: K, body: { groupId, action, by: 'Prueba', ...extra } });
const overview = async () => (await call('/admin/overview', { headers: K })).edition;
const counts = async () => (await overview()).counts;
const add = (body) => call('/admin/add', { method: 'POST', headers: K, body: { phone: '3001234567', by: 'Prueba', ...body } });

test('preparación: inscripciones abiertas hasta 2099 y aforo de prueba', async () => {
  await call('/event');
  const r = await call('/admin/edition', { method: 'POST', headers: K, body: { date: '2026-12-19', time: '18:00', endTime: '21:00', venue: 'Auditorio de prueba', priceAdult: 75000, priceChild: 40000, closeAt: '2099-12-31T23:59', capacity: 60 } });
  assert.equal(r.ok, true, r.message);
  assert.equal((await call('/event')).state, 'open');
});

test('quitar a una persona de un grupo de tres pagado: recalcula valor, cupos, comida y anula su boleta', async () => {
  const before = await counts();
  const r = await add({ payMethod: 'transferencia', adults: [{ firstName: 'Ana', lastName: 'Prueba' }, { firstName: 'Beto', lastName: 'Prueba' }, { firstName: 'Caro', lastName: 'Prueba' }] });
  assert.equal(r.ok, true, r.message);
  const g = r.group;
  assert.equal(g.expected, 225000);
  const [ana, beto, caro] = g.attendees;
  const mid = await counts();
  assert.equal(mid.confirmados - before.confirmados, 3);
  assert.equal(mid.ocupados - before.ocupados, 3);

  const q = await act(g.id, 'removePerson', { attendeeId: beto.id, reason: 'No puede ir' });
  assert.equal(q.ok, true, q.message);
  assert.deepEqual(q.group.attendees.map((a) => a.firstName), ['Ana', 'Caro']);
  assert.equal(q.group.expected, 150000, 'el valor baja al de dos adultos');
  assert.equal(q.group.approvedAmount, 225000, 'lo recibido no cambia');
  assert.equal(q.group.removedPeople[0].firstName, 'Beto', 'la persona quitada queda archivada, no se destruye');
  // Los otros dos conservan sus boletas.
  assert.equal(q.group.attendees[0].ticket.token, ana.ticket.token);
  assert.equal(q.group.attendees[1].ticket.token, caro.ticket.token);
  assert.equal((await call('/t/' + caro.ticket.token)).valid, true);
  // La boleta de Beto ya no sirve ni en la puerta.
  assert.equal((await call('/t/' + beto.ticket.token)).code, 404);
  assert.equal((await call('/admin/checkin', { method: 'POST', headers: K, body: { code: beto.ticket.code } })).code, 404);

  const after = await counts();
  assert.equal(after.confirmados - before.confirmados, 2, 'cupos e inventario de comida: dos personas');
  assert.equal(after.ocupados - before.ocupados, 2);
  assert.equal(after.adultos - before.adultos, 2);
  assert.equal(after.saldo - before.saldo, 0, 'pagó de más: no queda debiendo');
  assert.equal(after.recaudo - before.recaudo, 225000);
});

test('quitar persona: reglas de seguridad', async () => {
  const r = await add({ payMethod: 'transferencia', adults: [{ firstName: 'Dora', lastName: 'Regla' }, { firstName: 'Elsa', lastName: 'Regla' }], children: [{ firstName: 'Fito', lastName: 'Regla', age: 7 }] });
  const [dora, elsa, fito] = r.group.attendees;
  // Quien ya entró o recibió comida no se quita.
  await call('/admin/checkin', { method: 'POST', headers: K, body: { code: dora.ticket.code } });
  assert.equal((await act(r.group.id, 'removePerson', { attendeeId: dora.id })).error, 'served');
  // Quitar a Elsa deja a Dora (adulta) con el niño: el valor baja a 75.000 + 40.000.
  const q = await act(r.group.id, 'removePerson', { attendeeId: elsa.id });
  assert.equal(q.group.expected, 115000);
  // No se puede dejar al niño solo, ni quitar a la única persona.
  const solo = await add({ adults: [{ firstName: 'Gabo', lastName: 'Solo' }], children: [{ firstName: 'Hugo', lastName: 'Solo', age: 5 }] });
  assert.equal((await act(solo.group.id, 'removePerson', { attendeeId: solo.group.attendees[0].id })).error, 'adult');
  const uno = await add({ adults: [{ firstName: 'Iván', lastName: 'Uno' }] });
  assert.equal((await act(uno.group.id, 'removePerson', { attendeeId: uno.group.attendees[0].id })).error, 'last');
  assert.equal((await act(r.group.id, 'removePerson', { attendeeId: 'nadie' })).code, 404);
  assert.ok(fito);
});

test('quitar persona de una inscripción del formulario sin pagar: baja lo que debe pagar y libera el cupo', async () => {
  const reg = await call('/register', { method: 'POST', body: { phone: '3007654321', mesa: 'Aún no asiste a una Mesa', consent: true, guardian: true, startedAt: Date.now() - 5000,
    adults: [{ firstName: 'Juana', lastName: 'Forma' }, { firstName: 'Karl', lastName: 'Forma' }], children: [{ firstName: 'Lu', lastName: 'Forma', age: 9 }] } });
  assert.equal(reg.ok, true, reg.message);
  assert.equal(reg.expected, 190000);
  const g = (await overview()).groups.find((x) => x.token === reg.token);
  const o1 = (await counts()).ocupados;
  const q = await act(g.id, 'removePerson', { attendeeId: g.attendees[2].id });
  assert.equal(q.group.expected, 150000);
  assert.equal(q.group.status, 'reservado');
  assert.equal((await counts()).ocupados, o1 - 1);
  // La persona ve el nuevo valor en su enlace.
  const v = await call('/g/' + reg.token);
  assert.equal(v.expected, 150000);
  assert.equal(v.attendees.length, 2);
});

test('sin cobro (personal técnico): cuenta en cupos y comida, tiene boleta y no debe nada', async () => {
  const before = await counts();
  const r = await add({ courtesy: true, courtesyWhy: 'Personal técnico', adults: [{ firstName: 'Mario', lastName: 'Sonido' }, { firstName: 'Nora', lastName: 'Luces' }] });
  assert.equal(r.ok, true, r.message);
  const g = r.group;
  assert.equal(g.status, 'aprobado');
  assert.equal(g.courtesy, true);
  assert.equal(g.courtesyWhy, 'Personal técnico');
  assert.equal(g.expected, 0);
  assert.equal(g.approvedAmount, 0);
  assert.ok(g.attendees.every((a) => /^VIS27-/.test(a.ticket.code) && a.ticket.color), 'cada uno tiene boleta y color');
  assert.ok(g.attendees.every((a) => !a.attended), 'inscribir a mano no marca la llegada');
  const t = await call('/t/' + g.attendees[0].ticket.token);
  assert.equal(t.valid, true);
  const c = await counts();
  assert.equal(c.confirmados - before.confirmados, 2, 'entra al inventario de comida');
  assert.equal(c.ocupados - before.ocupados, 2, 'ocupa cupo');
  assert.equal(c.cortesias - before.cortesias, 2);
  assert.equal(c.recaudo - before.recaudo, 0, 'no suma dinero');
  assert.equal(c.saldo - before.saldo, 0, 'no queda debiendo');
  // No acepta abonos.
  assert.equal((await act(g.id, 'payment', { amount: 10000 })).error, 'courtesy');
  // Quitar a uno de los técnicos no le pone valor.
  const q = await act(g.id, 'removePerson', { attendeeId: g.attendees[1].id });
  assert.equal(q.group.expected, 0);
  // En la puerta, "Cortesía" también queda sin cobro (antes contaba el precio completo como recaudo).
  const door = await add({ atDoor: true, payMethod: 'cortesia', adults: [{ firstName: 'Olga', lastName: 'Invitada' }] });
  assert.equal(door.group.courtesy, true);
  assert.equal(door.group.approvedAmount, 0);
  assert.equal(door.group.attendees[0].attended, true);
});

test('queda debiendo: abono parcial, saldo visible y abonos hasta quedar a paz y salvo', async () => {
  const before = await counts();
  // Se inscribe a mano con un abono de 50.000 sobre 150.000.
  const r = await add({ payMethod: 'efectivo', amount: 50000, adults: [{ firstName: 'Pía', lastName: 'Debe' }, { firstName: 'Quique', lastName: 'Debe' }] });
  assert.equal(r.ok, true, r.message);
  const g = r.group;
  assert.equal(g.status, 'aprobado');
  assert.equal(g.expected, 150000);
  assert.equal(g.approvedAmount, 50000);
  assert.ok(g.attendees.every((a) => a.ticket), 'tiene boletas');
  let c = await counts();
  assert.equal(c.saldo - before.saldo, 100000);
  assert.equal(c.gruposConSaldo - before.gruposConSaldo, 1);
  assert.equal(c.recaudo - before.recaudo, 50000);

  // Validaciones del abono.
  assert.equal((await act(g.id, 'payment', { amount: 0 })).error, 'amount');
  assert.equal((await act(g.id, 'payment', { amount: '' })).error, 'amount');
  assert.equal((await call('/admin/group', { method: 'POST', body: { groupId: g.id, action: 'payment', amount: 1000 } })).code, 401);

  // Primer abono por transferencia.
  const p1 = await act(g.id, 'payment', { amount: 60000, method: 'transferencia' });
  assert.equal(p1.ok, true, p1.message);
  assert.equal(p1.group.approvedAmount, 110000);
  assert.deepEqual(p1.group.payments.map((p) => [p.amount, p.method]), [[60000, 'transferencia']]);
  c = await counts();
  assert.equal(c.saldo - before.saldo, 40000);

  // En la puerta avisa que el grupo debe.
  const ci = await call('/admin/checkin', { method: 'POST', headers: K, body: { code: g.attendees[0].ticket.code } });
  assert.equal(ci.group.balance, 40000);

  // Último abono: queda a paz y salvo y sale de la lista de saldos.
  const p2 = await act(g.id, 'payment', { amount: 40000, method: 'efectivo' });
  assert.equal(p2.group.approvedAmount, 150000);
  c = await counts();
  assert.equal(c.saldo - before.saldo, 0);
  assert.equal(c.gruposConSaldo - before.gruposConSaldo, 0);
  assert.equal(c.recaudo - before.recaudo, 150000);
  assert.ok(p2.group.log.some((l) => l.action === 'payment' && l.amount === 40000), 'queda en el historial');
});

test('aprobar en Pagos con menos plata deja el saldo pendiente; un grupo sin aprobar no recibe abonos', async () => {
  const reg = await call('/register', { method: 'POST', body: { phone: '3009998877', mesa: 'Aún no asiste a una Mesa', consent: true, startedAt: Date.now() - 5000, adults: [{ firstName: 'Rosa', lastName: 'Parcial' }, { firstName: 'Saúl', lastName: 'Parcial' }] } });
  assert.equal(reg.ok, true, reg.message);
  await call('/g/' + reg.token + '/proof', { method: 'POST', raw: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]) });
  const g = (await overview()).groups.find((x) => x.token === reg.token);
  assert.equal((await act(g.id, 'payment', { amount: 10000 })).error, 'state');
  const before = await counts();
  const sinPermiso = await act(g.id, 'approve', { amount: 75000 });
  assert.equal(sinPermiso.error, 'amount');
  assert.match(sinPermiso.message, /quedará debiendo 75\.000/);
  const ok = await act(g.id, 'approve', { amount: 75000, allowLess: true });
  assert.equal(ok.ok, true, ok.message);
  const c = await counts();
  assert.equal(c.saldo - before.saldo, 75000);
  assert.equal(c.confirmados - before.confirmados, 2);
  // Si se quita a una de las dos personas, el valor baja a 75.000 y ya no debe nada.
  const q = await act(g.id, 'removePerson', { attendeeId: g.attendees[1].id });
  assert.equal(q.group.expected, 75000);
  assert.equal((await counts()).saldo - before.saldo, 0);
});

test('caso 1 de Juan: la persona sola anula y el de la familia quita a un hijo; los 115.000 pasan a quien quedó debiendo', async () => {
  const before = await counts();
  const sola = await add({ payMethod: 'transferencia', adults: [{ firstName: 'Teo', lastName: 'Sola' }] });
  const familia = await add({ payMethod: 'transferencia', adults: [{ firstName: 'Uriel', lastName: 'Fam' }, { firstName: 'Vera', lastName: 'Fam' }], children: [{ firstName: 'Wil', lastName: 'Fam', age: 6 }, { firstName: 'Xime', lastName: 'Fam', age: 9 }] });
  // Quien pidió pagar después: adulto con su hijo, sin abono (paga después).
  const nuevo = await add({ payMethod: 'efectivo', amount: 0, adults: [{ firstName: 'Yago', lastName: 'Nuevo' }], children: [{ firstName: 'Zoe', lastName: 'Nuevo', age: 7 }] });
  assert.equal(nuevo.group.expected, 115000);
  assert.equal(nuevo.group.approvedAmount, 0);
  let c = await counts();
  assert.equal(c.recaudo - before.recaudo, 75000 + 230000);
  assert.equal(c.saldo - before.saldo, 115000);

  // 1. La persona sola no va: se anula su inscripción y sus 75.000 quedan a favor (siguen en la cuenta).
  await act(sola.group.id, 'cancel', { reason: 'Cede su cupo' });
  // 2. Se quita al hijo que no va: 40.000 a favor.
  const q = await act(familia.group.id, 'removePerson', { attendeeId: familia.group.attendees[3].id });
  assert.equal(q.group.expected, 190000);
  c = await counts();
  assert.equal(c.aFavor - before.aFavor, 115000);
  assert.equal(c.recaudo - before.recaudo, 305000, 'anular no hace desaparecer la plata que sigue en la cuenta');
  assert.equal(c.confirmados - before.confirmados, 3 + 2, 'cupos y comida: familia de 3 + el nuevo con su hijo');

  // Validaciones del traslado.
  assert.equal((await act(sola.group.id, 'transfer', { toGroupId: nuevo.group.id, amount: 80000 })).error, 'amount');
  assert.equal((await act(sola.group.id, 'transfer', { toGroupId: 'nadie', amount: 1000 })).error, 'to');
  assert.equal((await act(sola.group.id, 'transfer', { toGroupId: sola.group.id, amount: 1000 })).error, 'to');
  assert.equal((await act(nuevo.group.id, 'transfer', { toGroupId: sola.group.id, amount: 1000 })).error, 'to', 'no se traslada a una anulada');

  // 3. Traslados: 75.000 + 40.000 al nuevo, que queda a paz y salvo.
  const t1 = await act(sola.group.id, 'transfer', { toGroupId: nuevo.group.id, amount: 75000 });
  assert.equal(t1.ok, true, t1.message);
  const t2 = await act(familia.group.id, 'transfer', { toGroupId: nuevo.group.id, amount: 40000 });
  assert.equal(t2.ok, true, t2.message);
  const g = (await overview()).groups.find((x) => x.id === nuevo.group.id);
  assert.equal(g.approvedAmount, 115000);
  assert.deepEqual(g.payments.map((p) => [p.method, p.amount, p.fromName]), [['traslado', 75000, 'Teo Sola'], ['traslado', 40000, 'Uriel Fam']]);
  c = await counts();
  assert.equal(c.saldo - before.saldo, 0, 'ya nadie debe');
  assert.equal(c.aFavor - before.aFavor, 0, 'no queda nada a favor');
  assert.equal(c.recaudo - before.recaudo, 305000, 'el traslado no es dinero nuevo: no se cuenta dos veces');
  assert.equal((await act(sola.group.id, 'transfer', { toGroupId: nuevo.group.id, amount: 1 })).error, 'amount', 'no se traslada dos veces');
});

test('devoluciones: sacan el dinero del conteo, piden motivo y no pasan de lo que hay a favor', async () => {
  const before = await counts();
  const r = await add({ payMethod: 'transferencia', adults: [{ firstName: 'Ada', lastName: 'Calamidad' }, { firstName: 'Bea', lastName: 'Calamidad' }] });
  // Con todo el valor cubriendo cupos no hay nada para devolver.
  assert.equal((await act(r.group.id, 'refund', { amount: 1000, reason: 'x' })).error, 'amount');
  await act(r.group.id, 'cancel', { reason: 'Calamidad doméstica' });
  assert.equal((await act(r.group.id, 'refund', { amount: 150000 })).error, 'reason');
  assert.equal((await act(r.group.id, 'refund', { amount: 150001, reason: 'Calamidad' })).error, 'amount');
  const d = await act(r.group.id, 'refund', { amount: 150000, method: 'transferencia', reason: 'Calamidad doméstica' });
  assert.equal(d.ok, true, d.message);
  assert.equal(d.group.approvedAmount, 0);
  assert.equal(d.group.refunds[0].reason, 'Calamidad doméstica');
  const c = await counts();
  assert.equal(c.recaudo - before.recaudo, 0, 'sale del conteo');
  assert.equal(c.devuelto - before.devuelto, 150000);
  assert.equal(c.aFavor - before.aFavor, 0);
  assert.equal(c.confirmados - before.confirmados, 0, 'libera cupos y comida');
  // Devolución parcial por decisión del equipo, después de quitar a una persona.
  const p = await add({ payMethod: 'efectivo', adults: [{ firstName: 'Ciro', lastName: 'Parte' }, { firstName: 'Dani', lastName: 'Parte' }] });
  await act(p.group.id, 'removePerson', { attendeeId: p.group.attendees[1].id });
  const d2 = await act(p.group.id, 'refund', { amount: 75000, method: 'efectivo', reason: 'Decisión del equipo' });
  assert.equal(d2.group.approvedAmount, 75000);
  assert.equal(d2.group.status, 'aprobado');
});

test('pasar a sin cobro una inscripción que ya existe (por ejemplo, la familia de Juan inscrita por el formulario)', async () => {
  const reg = await call('/register', { method: 'POST', body: { phone: '3005550000', mesa: 'Aún no asiste a una Mesa', consent: true, guardian: true, startedAt: Date.now() - 5000,
    adults: [{ firstName: 'Ema', lastName: 'Casa' }, { firstName: 'Fer', lastName: 'Casa' }], children: [{ firstName: 'Gala', lastName: 'Casa', age: 10 }] } });
  assert.equal(reg.ok, true, reg.message);
  const g = (await overview()).groups.find((x) => x.token === reg.token);
  const before = await counts();
  const r = await act(g.id, 'courtesy', { courtesyWhy: 'Familia de Juan' });
  assert.equal(r.ok, true, r.message);
  assert.equal(r.group.status, 'aprobado');
  assert.equal(r.group.courtesy, true);
  assert.equal(r.group.expected, 0);
  assert.ok(r.group.attendees.every((a) => a.ticket && a.ticket.code), 'quedan con boletas');
  assert.equal((await call('/t/' + r.group.attendees[2].ticket.token)).valid, true);
  const c = await counts();
  assert.equal(c.confirmados - before.confirmados, 3, 'entran a la comida');
  assert.equal(c.cortesias - before.cortesias, 3);
  assert.equal(c.recaudo - before.recaudo, 0);
  // Si alguien ya había pagado y pasa a sin cobro, lo pagado queda a favor para devolver o trasladar.
  const paid = await add({ payMethod: 'transferencia', adults: [{ firstName: 'Hilda', lastName: 'Invitada' }] });
  const r2 = await act(paid.group.id, 'courtesy', { courtesyWhy: 'Invitados de Juan' });
  assert.equal(r2.group.approvedAmount, 75000);
  assert.equal((await counts()).aFavor - c.aFavor, 75000);
  // Una anulada no se pasa a sin cobro sin reabrirla.
  await act(paid.group.id, 'cancel');
  assert.equal((await act(paid.group.id, 'courtesy')).error, 'cancelled');
});

test('la cortesía vieja de la puerta (guardaba el precio completo) se corrige sola', async () => {
  const key = 'v:edition/2027';
  const raw = JSON.parse(data.get(key).s);
  raw.rev = 6;
  raw.groups.push({ id: 'viejo1', token: 'tokviejo', responsible: 'Puerta Vieja', phone: '573001112233', mesa: '', attendees: [{ id: 'pv1', type: 'adult', firstName: 'Puerta', lastName: 'Vieja', attended: true }],
    expected: 75000, status: 'aprobado', approvedAmount: 75000, payMethod: 'cortesia', holdUntil: null, proofs: [], createdAt: new Date().toISOString(), source: 'puerta' });
  data.set(key, { s: JSON.stringify(raw) });
  const g = (await overview()).groups.find((x) => x.id === 'viejo1');
  assert.equal(g.courtesy, true);
  assert.equal(g.approvedAmount, 0);
  assert.equal(g.expected, 0);
});

test('los saldos y cortesías no salen en las páginas públicas', async () => {
  const pub = JSON.stringify(await call('/event')) + JSON.stringify(await call('/equipo'));
  assert.ok(!/saldo|courtesy|cortesias|payments|removedPeople|refunds|transfers|aFavor/.test(pub));
});
