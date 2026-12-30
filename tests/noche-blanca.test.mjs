// Páginas públicas del mensaje de Noche Blanca 2026 (/noche-blanca): sin cosas internas ni el nombre de la temporada que viene.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const pages = ['noche-blanca/index.html', ...readdirSync('noche-blanca', { recursive: true }).filter((f) => f.endsWith('.html') && f !== 'index.html').map((f) => 'noche-blanca/' + f.replace(/\\/g, '/'))];
const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

test('las cuatro páginas existen', () => {
  for (const p of ['index.html', 'blog/index.html', 'infografia/index.html', 'mesa/index.html']) assert.ok(existsSync('noche-blanca/' + p), p);
});

test('el nombre de la temporada que viene no aparece', () => {
  const secret = Buffer.from('YSB0b2RvIGNvbG9y', 'base64').toString(); // se guarda codificado para no escribirlo
  for (const f of [...pages, 'assets/noche-blanca/nb.css']) assert.ok(!plain(readFileSync(f, 'utf8')).includes(secret), f);
});

test('sin cosas de la noche del evento ni de uso interno', () => {
  for (const f of pages) {
    const s = plain(readFileSync(f, 'utf8'));
    for (const w of ['pray', 'piso de arriba', 'uno puede pasar', 'mrv', 'bosquejo', 'manuscrito', '/admin', 'noindex']) assert.ok(!s.includes(w), f + ': ' + w);
  }
});

test('cada página tiene su tarjeta para WhatsApp y la imagen existe', () => {
  for (const f of pages) {
    const s = readFileSync(f, 'utf8');
    const m = s.match(/property="og:image" content="https:\/\/lhscolweb\.netlify\.app(\/assets\/noche-blanca\/og-[a-z-]+\.jpg)"/);
    assert.ok(m, f);
    assert.ok(existsSync(m[1].slice(1)), m[1]);
    for (const r of s.matchAll(/(?:href|src)="(\/assets\/[^"]+)"|url\((\/assets\/[^)]+)\)/g)) assert.ok(existsSync((r[1] || r[2]).slice(1)), f + ' → ' + (r[1] || r[2]));
  }
});
