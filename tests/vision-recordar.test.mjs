// Pruebas del mensaje «Recordar» del panel de VISIÓN (16-12-2026).
// Saca las funciones del mensaje de vision/admin/index.html y las corre con un evento y un grupo de prueba.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../vision/admin/index.html', import.meta.url), 'utf8');
function fn(name) {
  const start = html.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'falta la función ' + name);
  let i = html.indexOf('{', start), depth = 0;
  for (; i < html.length; i++) {
    if (html[i] === '{') depth++;
    else if (html[i] === '}' && --depth === 0) break;
  }
  return html.slice(start, i + 1);
}
const NAMES = ['money', 'cap', 'first', 'fDate', 'fTime', 'fTimePlus', 'people', 'bal', 'gLink', 'msgRemind'];
const ctx = vm.createContext({
  SITE: 'https://lhscolweb.netlify.app',
  E: { startsAt: '2026-12-19T23:00:00.000Z', venue: 'Auditorio Fundación Batuta', city: 'Manizales', includes: 'Incluye comida tipo bowl, bebida y granizado.' },
});
vm.runInContext(NAMES.map(fn).join('\n'), ctx);
const remind = (g) => ctx.msgRemind({ responsible: 'Ana Prueba', token: 'tok123', eff: 'aprobado', approvedAmount: 115000, expected: 115000,
  attendees: [{ type: 'adult' }, { type: 'child' }], ...g });

test('Recordar: lo urgente primero (fecha, llegada a las 6:00 y sentados a las 6:30)', () => {
  const m = remind();
  assert.match(m, /^Hola Ana, ¡ya casi! Te esperamos en \*Visión 2027\* el sábado 19 de diciembre en Auditorio Fundación Batuta, Manizales\./);
  assert.match(m, /puertas abren a las 6:00\sp\.\sm\./);
  assert.match(m, /a las 6:30\sp\.\sm\. empezamos, todos sentados/);
  assert.ok(m.indexOf('Llegada') < m.indexOf('boleta') && m.indexOf('boleta') < m.indexOf('Qué incluye'));
});

test('Recordar: boleta con el enlace del grupo, qué incluye y peticiones 2027', () => {
  const m = remind();
  assert.match(m, /\*Trae tu boleta:\*/);
  assert.ok(m.includes('(1 adulto y 1 niño):\nhttps://lhscolweb.netlify.app/vision/?g=tok123'));
  assert.ok(m.includes('Incluye comida tipo bowl, bebida y granizado.'), 'lo que incluye se dice igual que en todas partes');
  assert.match(m, /\*Trae tus peticiones para 2027:\*/);
  assert.match(m, /te las llevas de vuelta a casa/);
  assert.match(m, /¡Te esperamos!$/);
});

test('Recordar: sin emojis ni cifras privadas; el saldo solo sale si el grupo debe', () => {
  const m = remind();
  assert.ok(!/\p{Extended_Pictographic}/u.test(m), 'WhatsApp para Windows daña los emojis');
  assert.ok(!m.includes('$'), 'sin precios si no debe nada');
  const debe = remind({ approvedAmount: 75000 });
  assert.ok(debe.includes('Queda un saldo pendiente de $40.000.'));
});
