#!/usr/bin/env node
/* Nazzel (Workers) smoke test.
 *   node test/smoke.mjs http://127.0.0.1:8787
 * Runs a real analyze + resolve + download for every platform and checks the bytes
 * that come back. Exits non-zero if any platform fails.
 */
import { writeFileSync, mkdirSync, statSync } from 'node:fs';

const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const OUT = process.env.SMOKE_OUT || '/tmp/nazzel-dl';
mkdirSync(OUT, { recursive: true });

const CASES = [
  ['tiktok', 'https://www.tiktok.com/@addisonre/video/7488393120497863979'],
  ['facebook', 'https://www.facebook.com/100033620354545/videos/106560053808006/'],
  ['instagram', 'https://instagram.com/p/-Cmh1cukG2/'],
  ['x', 'https://twitter.com/CTVJLaidlaw/status/1600649710662213632'],
  ['snapchat', 'https://www.snapchat.com/@stangry5.0/spotlight/W7_EDlXWTBiXAEEniNoMPwAAYcnVtYWt2a3RsAaFK9qnXAaFKwkdrAAAAAQ'],
  ['pinterest', 'https://www.pinterest.com/pin/count-me-in-music-video-by-cross-atlantic--517069600983703609/'],
];

const post = async (path, body) => {
  const r = await fetch(BASE + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return r.json();
};

const rows = [];
let fails = 0;
for (const [name, url] of CASES) {
  const t0 = Date.now();
  const row = { platform: name, ok: false, note: '' };
  try {
    const a = await post('/api/analyze', { url });
    if (!a.ok) { row.note = 'analyze: ' + a.code; throw new Error(row.note); }
    row.title = a.data.title;
    row.best = a.data.bestHeight ? a.data.bestHeight + 'p' : '';

    const r = await post('/api/resolve', { url, mode: 'video' });
    if (!r.ok) { row.note = 'resolve: ' + r.code; throw new Error(row.note); }
    row.mode = r.mode;
    row.file = r.filename;

    const target = r.url.startsWith('http') ? r.url : BASE + r.url;
    const resp = await fetch(target);
    if (!resp.ok) { row.note = 'download http ' + resp.status; throw new Error(row.note); }
    const buf = new Uint8Array(await resp.arrayBuffer());
    const path = OUT + '/' + r.filename.replace(/[\/\\]/g, '_');
    writeFileSync(path, buf);
    row.bytes = buf.length;
    row.type = resp.headers.get('content-type') || '';
    row.ok = buf.length > 50_000;
    if (!row.ok) row.note = 'too small';
  } catch (e) {
    row.note = row.note || String(e.message || e);
    fails++;
  }
  row.ms = Date.now() - t0;
  rows.push(row);
}

const pad = (s, n) => String(s).padEnd(n).slice(0, n);
console.log('\n' + pad('platform', 11) + pad('ok', 5) + pad('mode', 8) + pad('bytes', 11) + pad('type', 12) + pad('ms', 7) + 'file');
for (const r of rows) {
  console.log(pad(r.platform, 11) + pad(r.ok ? 'YES' : 'NO', 5) + pad(r.mode || '-', 8) +
    pad(r.bytes || 0, 11) + pad(r.type || '-', 12) + pad(r.ms, 7) + (r.file || '') + (r.note ? '  <- ' + r.note : ''));
}
console.log('\n' + (rows.filter((r) => r.ok).length) + '/' + rows.length + ' platforms downloaded a real file');
process.exit(fails || rows.some((r) => !r.ok) ? 1 : 0);
