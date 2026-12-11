/* Nazzel on Cloudflare Workers.
 *
 * One Worker serves the static frontend (Workers static assets) and the API, so the
 * page and the API share an origin: no CORS, one permanent https://<name>.<sub>.workers.dev URL.
 *
 * Routes
 *   GET  /healthz
 *   GET  /api/config
 *   POST /api/analyze          {url}
 *   POST /api/resolve          {url, mode, height}
 *   GET  /api/file?p=&s=       signed proxy stream (video/audio that needs our headers)
 *   POST /api/admin/login      {token}
 *   GET  /api/admin/stats      x-admin-token
 *   POST /api/admin/settings   x-admin-token
 */

import { extract, detectPlatform, PLATFORMS } from './extract.js';

const VERSION = '2.0.0-cf';
const MAX_FILE_MB = 800;

/* --------------------------------------------------------------- utilities */
const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });

function b64url(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(str) {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(out);
}

let fallbackSecret = null;
async function hmacKey(env) {
  const secret = env.SIGN_SECRET || (fallbackSecret ||= crypto.randomUUID() + crypto.randomUUID());
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function sign(env, payload) {
  const body = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await hmacKey(env);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return { p: body, s: b64url(sig) };
}
async function verify(env, p, s) {
  try {
    const key = await hmacKey(env);
    const ok = await crypto.subtle.verify('HMAC', key, Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)), new TextEncoder().encode(p));
    if (!ok) return null;
    const payload = JSON.parse(b64urlDecode(p));
    if (!payload.t || payload.t < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function safeName(title, ext) {
  const base = String(title || 'file').replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'file';
  return `${base}.${ext}`;
}

const stats = { visits: 0, analyzes: 0, resolves: 0, downloads: 0, success: 0, failed: 0, canceled: 0,
                errors: 0, bytes: 0, byPlatform: {}, byQuality: {}, startedAt: Date.now() };
const settings = {
  maxHeight: 0, siteName: 'Nazzel', siteNameAr: 'نزّل',
  platforms: { tiktok: true, facebook: true, instagram: true, x: true, snapchat: true, pinterest: true },
};
async function loadSettings(env) {
  if (!env || !env.NAZZEL_KV) return settings;
  try {
    const raw = await env.NAZZEL_KV.get('settings');
    if (raw) Object.assign(settings, JSON.parse(raw));
  } catch {}
  return settings;
}
async function saveSettings(env) {
  if (!env || !env.NAZZEL_KV) return;
  try { await env.NAZZEL_KV.put('settings', JSON.stringify(settings)); } catch {}
}
const hits = new Map();
function rateLimit(ip, bucket, limit, windowMs) {
  const key = `${ip}|${bucket}`;
  const now = Date.now();
  const rec = hits.get(key);
  if (!rec || now - rec.start > windowMs) { hits.set(key, { start: now, n: 1 }); return true; }
  rec.n++;
  return rec.n <= limit;
}

/* ------------------------------------------------------------- media proxy */
function streamFrom(upstream, name, mime) {
  const headers = new Headers({
    'content-type': mime || upstream.headers.get('content-type') || 'application/octet-stream',
    'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
    'cache-control': 'no-store',
    'accept-ranges': 'none',
  });
  const len = upstream.headers.get('content-length');
  if (len) headers.set('content-length', len);
  return new Response(upstream.body, { status: 200, headers });
}

async function handleFile(url, env) {
  const payload = await verify(env, url.searchParams.get('p'), url.searchParams.get('s'));
  if (!payload) return json({ ok: false, code: 'bad_signature' }, 403);
  const h = payload.h || {};
  const upstream = await fetch(payload.u, {
    headers: {
      'user-agent': h.ua || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'referer': h.referer || '',
      'accept': '*/*',
      ...(h.cookie ? { 'cookie': h.cookie } : {}),
    },
    redirect: 'follow',
  });
  if (!upstream.ok) return json({ ok: false, code: 'upstream', status: upstream.status }, 502);
  return streamFrom(upstream, payload.n, payload.m);
}

/* ------------------------------------------------------------------ HLS join */
/* Used only when a platform hands out a segmented stream and nothing progressive.
   The Worker pulls the init segment and the media segments in order and streams them
   back as one MP4, so the browser still receives a single savable file. */
function parsePlaylist(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const variants = [];
  let init = null;
  const segs = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const inf = line.match(/#EXT-X-STREAM-INF:[^\n]*BANDWIDTH=(\d+)/);
    if (inf) {
      const next = lines[i + 1];
      if (next && !next.startsWith('#')) variants.push({ bw: Number(inf[1]), uri: next });
      continue;
    }
    const map = line.match(/#EXT-X-MAP:URI="([^"]+)"/);
    if (map) { init = map[1]; continue; }
    if (line.startsWith('#')) continue;
    segs.push(line);
  }
  return { variants, init, segs };
}

async function handleHls(url, env) {
  const payload = await verify(env, url.searchParams.get('p'), url.searchParams.get('s'));
  if (!payload) return json({ ok: false, code: 'bad_signature' }, 403);
  const ua = (payload.h && payload.h.ua) || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const referer = (payload.h && payload.h.referer) || '';
  const grab = (u) => fetch(u, { headers: { 'user-agent': ua, 'accept': '*/*', ...(referer ? { referer } : {}) } });

  let playlistUrl = payload.u;
  let res = await grab(playlistUrl);
  if (!res.ok) return json({ ok: false, code: 'upstream', status: res.status }, 502);
  let parsed = parsePlaylist(await res.text());

  if (parsed.variants.length) {
    parsed.variants.sort((a, b) => b.bw - a.bw);
    const best = parsed.variants[0].uri;
    playlistUrl = best.startsWith('http') ? best : new URL(best, playlistUrl).toString();
    res = await grab(playlistUrl);
    if (!res.ok) return json({ ok: false, code: 'upstream', status: res.status }, 502);
    parsed = parsePlaylist(await res.text());
  }
  const { init, segs } = parsed;
  if (!segs.length) return json({ ok: false, code: 'empty_playlist' }, 502);
  const base = playlistUrl.slice(0, playlistUrl.lastIndexOf('/') + 1);
  const abs = (u) => (u.startsWith('http') ? u : base + u);

  let i = 0;
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        if (i === 0 && init) {
          const r = await grab(abs(init));
          if (r.ok) controller.enqueue(new Uint8Array(await r.arrayBuffer()));
        }
        if (i >= segs.length) { controller.close(); return; }
        const r = await grab(abs(segs[i++]));
        if (!r.ok) { controller.error(new Error('segment ' + r.status)); return; }
        controller.enqueue(new Uint8Array(await r.arrayBuffer()));
      } catch (e) {
        controller.error(e);
      }
    },
  });
  return new Response(stream, {
    headers: {
      'content-type': payload.m || 'video/mp4',
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(payload.n)}`,
      'cache-control': 'no-store',
    },
  });
}

/* -------------------------------------------------------------------- admin */
function tokenOk(supplied, env) {
  const expected = env.ADMIN_TOKEN || '';
  if (!expected || !supplied) return false;
  if (supplied.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= supplied.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/* ------------------------------------------------------------------- routes */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;
    const ip = request.headers.get('cf-connecting-ip') || 'local';

    if (p === '/healthz') return json({ ok: true, uptime: Math.round((Date.now() - stats.startedAt) / 1000), version: VERSION });

    if (request.method === 'GET' && !p.startsWith('/api/')) stats.visits++;

    if (p === '/api/config' && request.method === 'GET') {
      return json({
        ok: true,
        platforms: PLATFORMS.map((x) => ({ id: x.id, name: x.name, enabled: true })),
        maxFileMb: MAX_FILE_MB, version: VERSION,
      });
    }

    if (p === '/api/analyze' && request.method === 'POST') {
      if (!rateLimit(ip, 'analyze', 60, 3600_000)) return json({ ok: false, code: 'ratelimit' }, 429);
      let body;
      try { body = await request.json(); } catch { return json({ ok: false, code: 'bad_request' }, 400); }
      if (!body || typeof body.url !== 'string') return json({ ok: false, code: 'bad_url' }, 400);
      await loadSettings(env);
      const out = await extract(body.url);
      if (!out.ok) return json(out, 200);
      const d = out.data;
      if (settings.platforms && settings.platforms[d.platform] === false) return json({ ok: false, code: 'disabled' }, 200);
      stats.analyzes++;
      stats.byPlatform[d.platform] = (stats.byPlatform[d.platform] || 0) + 1;
      const videos = (d.candidates || []).map((c, idx) => ({
        id: String(idx), height: c.height || 0, width: c.width || 0, fps: 0,
        ext: c.ext || 'mp4', vcodec: 'H.264', muxed: true, hdr: '',
        sizeLabel: '', note: c.bitrate ? Math.round(c.bitrate / 1000) + ' kbps' : '',
      }));
      const audios = [];
      return json({
        ok: true,
        data: {
          platform: d.platform, platformName: d.platformName, title: d.title,
          thumbnail: d.thumbnail, duration: d.duration, uploader: d.uploader,
          bestHeight: videos.reduce((m, v) => Math.max(m, v.height || 0), 0),
          videos, audios,
        },
      });
    }

    if (p === '/api/resolve' && request.method === 'POST') {
      if (!rateLimit(ip, 'resolve', 60, 3600_000)) return json({ ok: false, code: 'ratelimit' }, 429);
      let body;
      try { body = await request.json(); } catch { return json({ ok: false, code: 'bad_request' }, 400); }
      if (!body || typeof body.url !== 'string') return json({ ok: false, code: 'bad_url' }, 400);
      if (!detectPlatform(body.url)) return json({ ok: false, code: 'bad_url' }, 400);
      await loadSettings(env);
      const out = await extract(body.url);
      if (!out.ok) { stats.errors++; stats.failed++; return json(out, 200); }
      const d = out.data;
      if (settings.platforms && settings.platforms[d.platform] === false) return json({ ok: false, code: 'disabled' }, 200);
      stats.resolves++;
      stats.byPlatform[d.platform] = (stats.byPlatform[d.platform] || 0) + 1;
      const exp = Date.now() + 10 * 60 * 1000;

      const cands = (d.candidates || []).slice().sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
      if (!cands.length) return json({ ok: false, code: 'no_formats' }, 200);
      const want = Number(body.height || 0);
      const pick = want ? (cands.find((c) => c.height && c.height <= want) || cands[cands.length - 1]) : cands[0];
      const name = safeName(d.title, pick.ext || 'mp4');
      stats.success++;
      if (!d.proxy) {
        // The platform CDN sends CORS headers: the browser downloads it directly, so no
        // video ever passes through Cloudflare.
        return json({ ok: true, mode: 'direct', url: pick.url, filename: name, title: d.title, platform: d.platform, height: pick.height || 0 });
      }
      const signed = await sign(env, { u: pick.url, n: name, m: pick.mime || 'video/mp4', h: d.headers, t: exp });
      const route = pick.hls ? '/api/hls' : '/api/file';
      return json({ ok: true, mode: 'proxy', url: `${route}?p=${signed.p}&s=${signed.s}`, filename: name, title: d.title, platform: d.platform, height: pick.height || 0 });
    }

    if (p === '/api/hls' && request.method === 'GET') {
      try {
        return await handleHls(url, env);
      } catch (e) {
        return json({ ok: false, code: 'hls_error', detail: String((e && e.message) || e) }, 502);
      }
    }

    if (p === '/api/file' && request.method === 'GET') {
      try {
        return await handleFile(url, env);
      } catch (e) {
        return json({ ok: false, code: 'proxy_error', detail: String((e && e.message) || e) }, 502);
      }
    }

    if (p === '/api/admin/login' && request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ ok: false }, 400); }
      if (!env.ADMIN_TOKEN) return json({ ok: false, code: 'no_token' }, 200);
      return json({ ok: tokenOk(String((body && body.token) || ''), env) });
    }
    if (p.startsWith('/api/admin/')) {
      const tok = request.headers.get('x-admin-token') || '';
      if (!tokenOk(tok, env)) return json({ ok: false }, 401);
      if (p === '/api/admin/stats') {
        await loadSettings(env);
        const uptimeSec = Math.round((Date.now() - stats.startedAt) / 1000);
        return json({
          ok: true,
          stats: {
            visits: stats.visits, analyzes: stats.analyzes, downloads: stats.resolves,
            success: stats.success, failed: stats.failed, canceled: stats.canceled,
            errors: stats.errors, bytes: stats.bytes,
            byPlatform: stats.byPlatform, byQuality: stats.byQuality,
          },
          server: {
            version: VERSION, node: 'Workers', platform: 'Cloudflare', uptimeSec,
            memUsedMb: 0, memTotalMb: 128, jobsActive: 0, jobsQueued: 0, jobsKept: 0,
          },
          settings,
        });
      }
      if (p === '/api/admin/settings' && request.method === 'POST') {
        let body;
        try { body = await request.json(); } catch { return json({ ok: false }, 400); }
        await loadSettings(env);
        if (body && typeof body.maxHeight === 'number') settings.maxHeight = Math.max(0, Math.min(4320, body.maxHeight));
        if (body && body.platforms && typeof body.platforms === 'object') {
          for (const k of Object.keys(settings.platforms)) {
            if (typeof body.platforms[k] === 'boolean') settings.platforms[k] = body.platforms[k];
          }
        }
        if (body && typeof body.siteName === 'string') settings.siteName = body.siteName.slice(0, 40);
        if (body && typeof body.siteNameAr === 'string') settings.siteNameAr = body.siteNameAr.slice(0, 40);
        await saveSettings(env);
        return json({ ok: true, settings });
      }
      if (p === '/api/admin/clear-errors' && request.method === 'POST') {
        stats.errors = 0; stats.failed = 0;
        return json({ ok: true });
      }
      return json({ ok: false, code: 'not_found' }, 404);
    }

    if (p.startsWith('/api/')) return json({ ok: false, code: 'not_found' }, 404);

    // static assets
    return env.ASSETS.fetch(request);
  },
};
