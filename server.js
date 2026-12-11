#!/usr/bin/env node
'use strict';
/*
 * Nazzel / نزّل  -  video & audio downloader
 * Zero-dependency Node HTTP server. Engine: yt-dlp + ffmpeg.
 */
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const dns = require('dns').promises;
const crypto = require('crypto');
const net = require('net');
const { spawn, execFileSync } = require('child_process');
const { Readable } = require('stream');

const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const JOBS_DIR = process.env.JOBS_DIR || path.join(ROOT, 'jobs');
const PORT = parseInt(process.env.PORT || '8080', 10);
const HOST = process.env.HOST || '127.0.0.1';
const YTDLP = process.env.YTDLP_BIN || 'yt-dlp';
const MAX_CONCURRENT = parseInt(process.env.MAX_CONCURRENT || '2', 10);
const JOB_TTL_MS = parseInt(process.env.JOB_TTL_MIN || '20', 10) * 60 * 1000;
const MAX_FILE_MB = parseInt(process.env.MAX_FILE_MB || '800', 10);
const VERSION = '1.0.0';

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(JOBS_DIR, { recursive: true });

/* ------------------------------------------------------------------ */
/* settings + stats persistence                                        */
/* ------------------------------------------------------------------ */
const DEFAULT_SETTINGS = {
  siteName: 'Nazzel',
  siteNameAr: 'نزّل',
  tagline: 'Download any video. Original quality.',
  taglineAr: 'نزّل أي فيديو بجودته الأصلية.',
  platforms: {},            // id -> false disables
  maxHeight: 0,             // 0 = no cap
  cookiesFile: '',          // optional path, disabled by default
};

function loadJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
let settings = Object.assign({}, DEFAULT_SETTINGS, loadJson(path.join(DATA_DIR, 'settings.json'), {}));

const emptyStats = () => ({
  visits: 0, analyzes: 0, downloads: 0, success: 0, failed: 0, canceled: 0,
  bytes: 0, byPlatform: {}, byQuality: {}, errors: [], startedAt: new Date().toISOString(),
});
let stats = Object.assign(emptyStats(), loadJson(path.join(DATA_DIR, 'stats.json'), {}));
stats.byPlatform = stats.byPlatform || {}; stats.byQuality = stats.byQuality || {}; stats.errors = stats.errors || [];

let saveTimer = null;
function persist() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try { fs.writeFileSync(path.join(DATA_DIR, 'stats.json'), JSON.stringify(stats)); } catch {}
  }, 1500);
}
function saveSettings() {
  try { fs.writeFileSync(path.join(DATA_DIR, 'settings.json'), JSON.stringify(settings, null, 2)); } catch {}
}

/* admin token */
let ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
if (!ADMIN_TOKEN) {
  const tf = path.join(DATA_DIR, 'admin_token.txt');
  try { ADMIN_TOKEN = fs.readFileSync(tf, 'utf8').trim(); } catch {}
  if (!ADMIN_TOKEN) {
    ADMIN_TOKEN = crypto.randomBytes(24).toString('base64url');
    fs.writeFileSync(tf, ADMIN_TOKEN, { mode: 0o600 });
  }
}
function tokenOk(supplied) {
  if (!supplied || !ADMIN_TOKEN) return false;
  const a = Buffer.from(String(supplied));
  const b = Buffer.from(ADMIN_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ------------------------------------------------------------------ */
/* platform registry                                                   */
/* ------------------------------------------------------------------ */
/* Per-platform format preference, only where the default pick is not playable on iPhone. */
const PLATFORM_FORMAT_PREF = { facebook: 'hd' };

/* The seven platforms this site supports. Nothing else is accepted. */
const PLATFORMS = [
  { id: 'tiktok',     name: 'TikTok',       icon: 'tiktok',     hosts: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'] },
  { id: 'facebook',   name: 'Facebook',     icon: 'facebook',   hosts: ['facebook.com', 'fb.watch', 'fb.com', 'm.facebook.com'] },
  { id: 'instagram',  name: 'Instagram',    icon: 'instagram',  hosts: ['instagram.com', 'instagr.am'] },
  { id: 'x',          name: 'X (Twitter)',  icon: 'x',          hosts: ['x.com', 'twitter.com', 't.co'] },
  { id: 'pinterest',  name: 'Pinterest',    icon: 'pinterest',  hosts: ['pinterest.com', 'pin.it', 'pinterest.co.uk', 'pinterest.de', 'pinterest.fr'] },
  { id: 'snapchat',   name: 'Snapchat',     icon: 'snapchat',   hosts: ['snapchat.com'] },
  { id: 'soundcloud', name: 'SoundCloud',   icon: 'soundcloud', hosts: ['soundcloud.com', 'snd.sc', 'on.soundcloud.com'] },
  { id: 'direct',     name: 'Direct link',  icon: 'generic',    hosts: [] },
];
const DIRECT_EXT = /\.(mp4|m4v|mov|webm|mkv|m3u8|mp3|m4a|aac|flac|wav|ogg|opus)(\?|#|$)/i;

function platformFor(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^www\./, '');
  for (const p of PLATFORMS) {
    if (!p.hosts.length) continue;
    for (const ph of p.hosts) {
      if (h === ph || h.endsWith('.' + ph)) return p;
    }
  }
  return null;
}
function platformEnabled(id) { return settings.platforms?.[id] !== false; }

/* ------------------------------------------------------------------ */
/* URL safety: scheme, host allowlist, SSRF guard                      */
/* ------------------------------------------------------------------ */
const PRIVATE_V4 = [
  [/^10\./, '10/8'], [/^127\./, 'loopback'], [/^169\.254\./, 'link-local'],
  [/^172\.(1[6-9]|2\d|3[01])\./, '172.16/12'], [/^192\.168\./, '192.168/16'],
  [/^0\./, '0/8'], [/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, 'cgnat'],
  [/^192\.0\.0\./, 'reserved'], [/^198\.1[89]\./, 'benchmark'],
  [/^22[4-9]\./, 'multicast'], [/^2[3-5]\d\./, 'multicast'],
];
function isPrivateIp(ip) {
  const v = net.isIP(ip);
  if (v === 4) return PRIVATE_V4.some(([re]) => re.test(ip));
  if (v === 6) {
    const l = ip.toLowerCase();
    return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') ||
           l.startsWith('fe80') || l.startsWith('::ffff:127.') || l.startsWith('::ffff:10.');
  }
  return true;
}

async function validateUrl(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { return { ok: false, code: 'bad_url' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, code: 'bad_scheme' };
  if (u.username || u.password) return { ok: false, code: 'bad_url' };
  if (u.href.length > 2048) return { ok: false, code: 'bad_url' };
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return { ok: false, code: 'blocked_host' };
  // literal IP -> must be public
  if (net.isIP(host)) {
    if (isPrivateIp(host)) return { ok: false, code: 'blocked_host' };
  } else {
    let addrs = [];
    try { addrs = await dns.lookup(host, { all: true, verbatim: true }); }
    catch { return { ok: false, code: 'dns_fail' }; }
    if (!addrs.length) return { ok: false, code: 'dns_fail' };
    for (const a of addrs) if (isPrivateIp(a.address)) return { ok: false, code: 'blocked_host' };
  }
  const p = platformFor(host);
  if (p) {
    if (!platformEnabled(p.id)) return { ok: false, code: 'platform_disabled', platform: p.id };
    return { ok: true, platform: p.id, url: u.href };
  }
  // unknown host: allow only if it looks like a direct media file
  if (DIRECT_EXT.test(u.pathname + u.search)) return { ok: true, platform: 'direct', url: u.href };
  return { ok: false, code: 'unsupported' };
}

/* ------------------------------------------------------------------ */
/* rate limiting                                                       */
/* ------------------------------------------------------------------ */
const buckets = new Map();
function rateLimit(ip, bucket, max, windowMs) {
  const key = bucket + ':' + ip;
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset < now) { b = { n: 0, reset: now + windowMs }; buckets.set(key, b); }
  b.n++;
  return b.n <= max;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
}, 60000).unref();

/* ------------------------------------------------------------------ */
/* yt-dlp helpers                                                      */
/* ------------------------------------------------------------------ */
function pickImpersonate() {
  const want = (process.env.IMPERSONATE || 'chrome').trim();
  if (want === 'off') return 'off';
  try {
    const out = execFileSync(YTDLP, ['--list-impersonate-targets'], { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'] });
    const row = out.split('\n').map((l) => l.trim()).find((l) => l.toLowerCase().startsWith(want.toLowerCase()));
    if (row && !/\(unavailable\)/i.test(row)) return want;
  } catch { /* fall through */ }
  console.warn('[nazzel] impersonate target "' + want + '" is unavailable - running without --impersonate');
  return 'off';
}
const IMPERSONATE = pickImpersonate();
function baseArgs() {
  const a = ['--no-playlist', '--no-warnings', '--no-progress', '--socket-timeout', '20', '--retries', '2',
             '--extractor-retries', '1', '--no-check-certificates', '--geo-bypass'];
  if (IMPERSONATE !== 'off') a.push('--impersonate', IMPERSONATE);
  if (settings.cookiesFile && fs.existsSync(settings.cookiesFile)) a.push('--cookies', settings.cookiesFile);
  return a;
}

const ERRORS = {
  bot:        { ar: 'المنصة رفضت الطلب من سيرفر الموقع. جرّب تاني بعد شوية.', en: 'The platform refused this server. Try again in a moment.' },
  login:      { ar: 'المحتوى ده محتاج تسجيل دخول على المنصة، والموقع مش بيطلب بيانات حسابك.', en: 'This content requires a login on the platform; the site never asks for your credentials.' },
  private:    { ar: 'الفيديو خاص أو محذوف أو مش متاح للعامة.', en: 'The video is private, removed or not publicly available.' },
  geo:        { ar: 'المحتوى محجوب جغرافيًا عن سيرفر الموقع.', en: 'The content is geo-blocked for the server location.' },
  live:       { ar: 'البث المباشر مش مدعوم.', en: 'Live streams are not supported.' },
  notfound:   { ar: 'الرابط مش معروف أو الصفحة مش موجودة.', en: 'Unsupported link or page not found.' },
  ratelimit:  { ar: 'المنصة بتحظر الطلبات الكتير من نفس السيرفر. استنى شوية وجرب تاني.', en: 'The platform is rate-limiting this server. Wait and retry.' },
  timeout:    { ar: 'المنصة أخدت وقت طويل في الرد. جرب تاني.', en: 'The platform timed out. Try again.' },
  unsupported:{ ar: 'الرابط ده مش مدعوم.', en: 'This link is not supported.' },
  unknown:    { ar: 'حصل خطأ أثناء المعالجة.', en: 'Something went wrong while processing.' },
};
function classifyError(text) {
  const t = String(text || '').toLowerCase();
  if (t.includes('impersonate') || t.includes('curl_cffi')) return 'unknown';
  if (t.includes('sign in to confirm') || t.includes('not a bot') || t.includes('captcha')) return 'bot';
  if (t.includes('login') || t.includes('log in') || t.includes('logged-in') || t.includes('cookies')) return 'login';
  if (t.includes('private') || t.includes('unavailable') || t.includes('removed') || t.includes('not available')) return 'private';
  if (t.includes('geo') || t.includes('country')) return 'geo';
  if (t.includes('live event') || t.includes('is live')) return 'live';
  if (t.includes('not found') || t.includes('404') || t.includes('unsupported url')) return 'notfound';
  if (t.includes('429') || t.includes('rate') || t.includes('too many')) return 'ratelimit';
  if (t.includes('timed out') || t.includes('timeout')) return 'timeout';
  return 'unknown';
}

function lastError(text) {
  const lines = String(text || '').split('\n').filter(l => l.includes('ERROR:'));
  const line = lines.length ? lines[lines.length - 1] : '';
  return line.replace(/^.*?ERROR:\s*/, '').replace(/; please report this issue.*$/, '').slice(0, 200);
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd: opts.cwd || JOBS_DIR, env: process.env });
    let out = '', err = '';
    const timer = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, opts.timeout || 90000);
    p.stdout.on('data', d => { out += d.toString(); if (out.length > 24 * 1024 * 1024) out = out.slice(-8 * 1024 * 1024); });
    p.stderr.on('data', d => { err += d.toString(); if (err.length > 200000) err = err.slice(-100000); });
    p.on('error', e => { clearTimeout(timer); resolve({ code: -1, out, err: err + '\n' + e.message }); });
    p.on('close', code => { clearTimeout(timer); resolve({ code, out, err }); });
  });
}

/* ------------------------------------------------------------------ */
/* analyze                                                             */
/* ------------------------------------------------------------------ */
function humanSize(n) {
  if (!n || !isFinite(n)) return '';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0, v = Number(n);
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return v.toFixed(v >= 100 ? 0 : 1) + ' ' + u[i];
}

const AUDIO_EXT = new Set(['mp3','m4a','aac','opus','ogg','oga','wav','flac','weba','mka']);
const VIDEO_EXT = new Set(['mp4','m4v','webm','mkv','mov','flv','3gp','ts','avi','wmv']);

function buildFormats(info) {
  const fmts = Array.isArray(info.formats) ? info.formats : [];
  const cap = settings.maxHeight > 0 ? settings.maxHeight : Infinity;
  const videos = [];
  const audios = [];
  const seen = new Set();
  const seenA = new Set();
  for (const f of fmts) {
    const ext = String(f.ext || '').toLowerCase();
    const vc = f.vcodec || 'unknown';
    const ac = f.acodec || 'unknown';
    const muxed = ac !== 'none';
    let fh = f.height || 0;
    if (!fh && typeof f.resolution === 'string') {
      const m = f.resolution.match(/(\d+)\s*[x\u00d7]\s*(\d+)/);
      if (m) fh = Math.min(parseInt(m[1], 10), parseInt(m[2], 10)) || 0;
    }
    const isAudioOnly = (vc === 'none' && ac !== 'none') || (!fh && !f.width && AUDIO_EXT.has(ext));
    if (isAudioOnly) {
      const key = [ext, f.abr ? Math.round(f.abr) : 0].join('|');
      if (seenA.has(key)) continue;
      seenA.add(key);
      const size = f.filesize || f.filesize_approx || 0;
      audios.push({ id: String(f.format_id), ext, abr: f.abr ? Math.round(f.abr) : 0, asr: f.asr || 0, size,
                    sizeLabel: size ? humanSize(size) : '', note: f.format_note || '' });
      continue;
    }
    // Some platforms (Snapchat) expose a single stream with no codec or size metadata.
    // Treat an unknown/unknown stream as a playable muxed video instead of dropping it.
    const isVideo = (vc !== 'none' && vc !== 'unknown') || VIDEO_EXT.has(ext) || fh > 0
      || (vc === 'unknown' && ac === 'unknown');
    if (!isVideo) continue;
    if (fh && fh > cap) continue;
    const key = [fh, f.fps || 0, ext, vc, f.dynamic_range || 'SDR', muxed, fh === 0 ? String(f.format_id) : ''].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    const size = f.filesize || f.filesize_approx || 0;
    const note = f.format_note || (f.format_id && /^(hd|sd|fullhd|uhd)$/i.test(String(f.format_id)) ? String(f.format_id).toUpperCase() : '');
    videos.push({
      id: String(f.format_id), muxed, height: fh, width: f.width || 0, fps: f.fps || 0,
      ext, vcodec: vc === 'unknown' ? '' : String(vc).split('.')[0],
      hdr: f.dynamic_range && f.dynamic_range !== 'SDR' ? f.dynamic_range : '',
      tbr: f.tbr ? Math.round(f.tbr) : 0, size, sizeLabel: size ? humanSize(size) : '', note,
    });
  }
  const rank = v => /hd|1080|720|uhd|4k/i.test(v.note || '') ? 2 : (/sd|360|480/i.test(v.note || '') ? 0 : 1);
  videos.sort((a, b) => (b.height - a.height) || (rank(b) - rank(a)) || (b.fps - a.fps) || (b.tbr - a.tbr));
  audios.sort((a, b) => b.abr - a.abr);
  const bestHeight = videos.reduce((m, v) => Math.max(m, v.height || 0), 0);
  return { videos, audios, bestHeight };
}

async function analyze(rawUrl) {
  const v = await validateUrl(rawUrl);
  if (!v.ok) return { ok: false, code: v.code };
  const args = ['-J'].concat(baseArgs(), ['--no-cache-dir', v.url]);
  const r = await run(YTDLP, args, { timeout: 90000 });
  if (r.code !== 0) {
    const code = classifyError(r.err);
    return { ok: false, code, detail: lastError(r.err) };
  }
  let info;
  try { info = JSON.parse(r.out); } catch { return { ok: false, code: 'unknown' }; }
  if (info._type === 'playlist' && Array.isArray(info.entries) && info.entries.length) info = info.entries[0];
  const { videos, audios, bestHeight } = buildFormats(info);
  if (!videos.length && !audios.length) return { ok: false, code: 'unsupported' };
  const plat = platformFor(new URL(v.url).hostname);
  return {
    ok: true,
    data: {
      url: v.url,
      platform: plat ? plat.id : 'direct',
      platformName: plat ? plat.name : 'Direct link',
      id: info.id || '',
      title: info.title || info.fulltitle || 'video',
      uploader: info.uploader || info.channel || info.uploader_id || '',
      duration: info.duration || 0,
      thumbnail: info.thumbnail || '',
      extractor: info.extractor_key || info.extractor || '',
      isLive: !!info.is_live,
      videos, audios, bestHeight,
    },
  };
}

/* ------------------------------------------------------------------ */
/* jobs                                                                */
/* ------------------------------------------------------------------ */
const jobs = new Map();
const queue = [];
let running = 0;

const PROGRESS_TPL = 'download:%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s';

/* Platforms whose CDN sends CORS headers, so the browser can fetch the file itself
 * and save it with a real filename. Verified in a real browser: these three return
 * 206 video/mp4 to a cross-origin fetch. Everyone else gets a short-lived ticket and
 * the server streams the bytes with Content-Disposition so the button still saves a file. */
const CORS_DIRECT = new Set(['facebook', 'instagram', 'snapchat']);

/* One ticket per click. A media URL is never handed out at page load, only at the
 * moment of the click, and it dies after ten minutes. */
const tickets = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of tickets) if (v.exp < now) tickets.delete(k);
}, 60000).unref();

function newJob(params) {
  const id = crypto.randomBytes(9).toString('hex');
  const dir = path.join(JOBS_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  const job = {
    id, dir, state: 'queued', createdAt: Date.now(), startedAt: 0, finishedAt: 0,
    params, percent: 0, downloaded: 0, total: 0, speed: 0, eta: 0,
    stage: '', error: null, file: null, listeners: new Set(), proc: null,
  };
  jobs.set(id, job);
  queue.push(job);
  pump();
  return job;
}

function broadcast(job) {
  const payload = JSON.stringify(publicJob(job));
  for (const res of job.listeners) {
    try { res.write('data: ' + payload + '\n\n'); } catch {}
  }
}
function publicJob(j) {
  return {
    id: j.id, state: j.state, percent: Math.round(j.percent * 10) / 10, downloaded: j.downloaded,
    total: j.total, speed: j.speed, eta: j.eta, stage: j.stage,
    error: j.error, file: j.file ? { name: j.file.name, size: j.file.size, sizeLabel: humanSize(j.file.size) } : null,
    queuePos: j.state === 'queued' ? queue.indexOf(j) + 1 : 0,
  };
}

function videoSelector(p) {
  const id = p.formatId && /^[A-Za-z0-9_.:-]{1,64}$/.test(p.formatId) ? p.formatId : '';
  if (id) return p.muxed ? `${id}/bv*+ba/b` : `${id}+ba/${id}/bv*+ba/b`;
  // Facebook offers the same resolution as VP9 and as a progressive H.264 file.
  // VP9 inside MP4 does not play on iPhone or in the iOS photo library, so take the
  // H.264 rendition at the same size. Everything else keeps the true best format.
  const pref = PLATFORM_FORMAT_PREF[p.platform];
  if (pref && !p.height) return `${pref}/bv*+ba/b`;
  if (p.height) return `bv*[height<=${p.height}]+ba/b[height<=${p.height}]/bv*+ba/b`;
  return 'bv*+ba/b';
}

function pump() {
  while (running < MAX_CONCURRENT && queue.length) {
    const job = queue.shift();
    running++;
    runJob(job).finally(() => { running--; pump(); });
  }
}

async function runJob(job) {
  const p = job.params;
  job.state = 'running'; job.startedAt = Date.now(); job.stage = 'starting';
  broadcast(job);
  const args = ['--no-playlist', '--newline', '--no-mtime', '--socket-timeout', '20', '--retries', '2',
                '--progress-template', PROGRESS_TPL, '--no-check-certificates', '--geo-bypass'];
  if (IMPERSONATE !== 'off') args.push('--impersonate', IMPERSONATE);
  if (settings.cookiesFile && fs.existsSync(settings.cookiesFile)) args.push('--cookies', settings.cookiesFile);
  if (p.mode === 'audio') {
    // Prefer the audio that belongs to the video itself. Some platforms (TikTok) also expose a
    // separate music track as "bestaudio", which is not the sound of the clip the user picked.
    const aid = p.formatId && /^[A-Za-z0-9_.:-]{1,64}$/.test(p.formatId) ? p.formatId : 'b/bv*+ba';
    args.push('-f', aid, '-x', '--audio-format', p.audioFormat || 'mp3', '--audio-quality', '0');
    if (p.audioFormat === 'm4a') { args.push('--postprocessor-args', 'ExtractAudio:-c:a aac -b:a 192k'); }
  } else {
    args.push('-f', videoSelector(p), '--merge-output-format', p.container || 'mp4');
    // Snapchat's CDN serves a URL whose last path segment is not a real extension;
    // yt-dlp skips it as "unusual" unless we allow it, and remux gives a clean mp4.
    if (p.platform === 'snapchat') args.push('--compat-options', 'allow-unsafe-ext', '--remux-video', 'mp4');
  }
  args.push('-o', path.join(job.dir, '%(title).150B.%(ext)s'));
  if (p.maxFileMb) args.push('--max-filesize', String(p.maxFileMb) + 'M');
  args.push(p.url);

  await new Promise((resolve) => {
    const proc = spawn(YTDLP, args, { cwd: job.dir, env: process.env });
    job.proc = proc;
    let errBuf = '';
    const killTimer = setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} }, 20 * 60 * 1000);
    proc.stdout.on('data', (chunk) => {
      for (const line of chunk.toString().split('\n')) {
        if (line.startsWith('download:')) {
          const [d, t, te, sp, eta] = line.slice(9).split('|');
          const dl = parseFloat(d) || 0;
          const tot = parseFloat(t) || parseFloat(te) || 0;
          job.downloaded = dl; job.total = tot;
          job.speed = parseFloat(sp) || 0; job.eta = parseFloat(eta) || 0;
          job.percent = tot > 0 ? Math.min(99.5, (dl / tot) * 100) : Math.min(99, job.percent + 0.5);
          job.stage = 'downloading';
          broadcast(job);
        } else if (/^\[(Merger|ExtractAudio|VideoConvertor|Fixup)/.test(line)) {
          job.stage = 'processing'; job.percent = 99.6; broadcast(job);
        }
      }
    });
    proc.stderr.on('data', (chunk) => { errBuf += chunk.toString(); if (errBuf.length > 100000) errBuf = errBuf.slice(-50000); });
    proc.on('error', (e) => { errBuf += e.message; });
    proc.on('close', async (code) => {
      clearTimeout(killTimer);
      job.proc = null;
      if (job.state === 'canceled') { resolve(); return; }
      if (code === 0) {
        const files = (await fsp.readdir(job.dir)).filter(f => !f.endsWith('.part') && !f.endsWith('.ytdl') && f !== 'meta.json');
        let best = null, bestSize = -1;
        for (const f of files) {
          const st = await fsp.stat(path.join(job.dir, f)).catch(() => null);
          if (st && st.isFile() && st.size > bestSize) { best = f; bestSize = st.size; }
        }
        if (!best) {
          job.state = 'error'; job.error = 'unknown'; job.finishedAt = Date.now();
          stats.failed++; persist(); broadcast(job); resolve(); return;
        }
        job.file = { name: best, size: bestSize, path: path.join(job.dir, best) };
        job.state = 'done'; job.percent = 100; job.finishedAt = Date.now();
        stats.success++; stats.bytes += bestSize;
        const qk = p.mode === 'audio' ? ('audio:' + (p.audioFormat || 'mp3')) : ('video:' + (p.height || 'best'));
        stats.byQuality[qk] = (stats.byQuality[qk] || 0) + 1;
        persist(); broadcast(job); resolve(); return;
      }
      const code2 = classifyError(errBuf);
      job.state = 'error'; job.error = code2; job.finishedAt = Date.now();
      job.detail = lastError(errBuf);
      stats.failed++;
      stats.errors.unshift({ at: new Date().toISOString(), platform: p.platform || '', code: code2, detail: job.detail });
      stats.errors = stats.errors.slice(0, 50);
      persist(); broadcast(job); resolve();
    });
  });
}

/* cleanup */
setInterval(async () => {
  const now = Date.now();
  for (const [id, job] of jobs) {
    const age = now - (job.finishedAt || job.createdAt);
    if (age > JOB_TTL_MS && job.state !== 'running' && job.state !== 'queued') {
      jobs.delete(id);
      fsp.rm(job.dir, { recursive: true, force: true }).catch(() => {});
    }
  }
}, 60000).unref();

/* ------------------------------------------------------------------ */
/* http helpers                                                        */
/* ------------------------------------------------------------------ */
function send(res, code, body, headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  res.writeHead(code, Object.assign({
    'Content-Length': buf.length, 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'SAMEORIGIN',
  }, headers));
  res.end(buf);
}
function json(res, code, obj) {
  send(res, code, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
}
async function readBody(req, limit = 16384) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('too_large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
function clientIp(req) {
  const f = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'];
  if (f) return String(f).split(',')[0].trim();
  return req.socket.remoteAddress || '0.0.0.0';
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2',
};
async function serveStatic(res, rel, cache = 'public, max-age=3600') {
  const file = path.join(ROOT, 'public', rel);
  if (!file.startsWith(path.join(ROOT, 'public'))) return send(res, 403, 'forbidden');
  try {
    const data = await fsp.readFile(file);
    send(res, 200, data, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache });
  } catch { send(res, 404, 'not found', { 'Content-Type': 'text/plain' }); }
}

/* ------------------------------------------------------------------ */
/* routes                                                              */
/* ------------------------------------------------------------------ */
const server = http.createServer(async (req, res) => {
  const ip = clientIp(req);
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { return send(res, 400, 'bad request'); }
  const p = url.pathname;

  try {
    /* ---------- static ---------- */
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      stats.visits++; persist();
      return serveStatic(res, 'index.html', 'no-cache');
    }
    if (req.method === 'GET' && p === '/admin') return serveStatic(res, 'admin.html', 'no-cache');
    if (req.method === 'GET' && /^\/(app\.js|styles\.css|manifest\.webmanifest|sw\.js|icon\.svg|favicon\.ico|robots\.txt)$/.test(p)) {
      return serveStatic(res, p.slice(1), p === '/sw.js' ? 'no-cache' : 'public, max-age=86400');
    }
    if (req.method === 'GET' && p === '/privacy') return serveStatic(res, 'privacy.html');
    if (req.method === 'GET' && p === '/terms') return serveStatic(res, 'terms.html');
    if (req.method === 'GET' && p === '/healthz') {
      return json(res, 200, { ok: true, uptime: Math.round(process.uptime()), version: VERSION });
    }
    if (req.method === 'GET' && (p === '/nazzel-src.zip' || p === '/source.zip')) {
      const zp = path.join(ROOT, 'nazzel-src.zip');
      try {
        const st = await fsp.stat(zp);
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Length': st.size,
          'Content-Disposition': 'attachment; filename="nazzel-src.zip"',
          'Cache-Control': 'no-cache',
        });
        return fs.createReadStream(zp).pipe(res);
      } catch { return send(res, 404, 'not found', { 'Content-Type': 'text/plain' }); }
    }

    /* ---------- api ---------- */
    if (req.method === 'GET' && p === '/api/config') {
      return json(res, 200, {
        siteName: settings.siteName, siteNameAr: settings.siteNameAr,
        tagline: settings.tagline, taglineAr: settings.taglineAr,
        platforms: PLATFORMS.filter(x => x.id !== 'direct').map(x => ({ id: x.id, name: x.name, icon: x.icon, enabled: platformEnabled(x.id) })),
        maxFileMb: MAX_FILE_MB, version: VERSION,
      });
    }

    if (req.method === 'POST' && p === '/api/analyze') {
      if (!rateLimit(ip, 'analyze', 30, 60 * 60 * 1000)) return json(res, 429, { ok: false, code: 'ratelimit' });
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { ok: false, code: 'bad_request' }); }
      if (!body || typeof body.url !== 'string') return json(res, 400, { ok: false, code: 'bad_url' });
      const out = await analyze(body.url);
      if (out.ok) {
        stats.analyzes++;
        stats.byPlatform[out.data.platform] = (stats.byPlatform[out.data.platform] || 0) + 1;
        persist();
        return json(res, 200, out);
      }
      return json(res, 200, out);
    }

    if (req.method === 'POST' && p === '/api/jobs') {
      if (!rateLimit(ip, 'jobs', 25, 60 * 60 * 1000)) return json(res, 429, { ok: false, code: 'ratelimit' });
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { ok: false, code: 'bad_request' }); }
      if (!body || typeof body.url !== 'string') return json(res, 400, { ok: false, code: 'bad_url' });
      const v = await validateUrl(body.url);
      if (!v.ok) return json(res, 400, { ok: false, code: v.code });
      const mode = body.mode === 'audio' ? 'audio' : 'video';
      const params = {
        url: v.url, platform: v.platform, mode,
        height: mode === 'video' ? Math.min(parseInt(body.height || '0', 10) || 0, settings.maxHeight > 0 ? settings.maxHeight : 4320) : 0,
        formatId: typeof body.formatId === 'string' ? body.formatId.slice(0, 64) : '',
        muxed: !!body.muxed,
        audioFormat: mode === 'audio' ? String(body.audioFormat || 'mp3').toLowerCase() : '',
        container: 'mp4', maxFileMb: MAX_FILE_MB,
      };
      if (mode === 'audio' && !['mp3', 'm4a', 'wav', 'aac', 'flac', 'opus'].includes(params.audioFormat)) {
        return json(res, 400, { ok: false, code: 'bad_request' });
      }
      if (jobs.size > 60) return json(res, 503, { ok: false, code: 'busy' });
      stats.downloads++; persist();
      const job = newJob(params);
      return json(res, 200, { ok: true, job: publicJob(job) });
    }

    const mJob = p.match(/^\/api\/jobs\/([a-f0-9]{18})(\/[a-z]+)?$/);
    if (mJob) {
      const job = jobs.get(mJob[1]);
      if (!job) return json(res, 404, { ok: false, code: 'notfound' });
      const sub = mJob[2] || '';
      if (req.method === 'GET' && sub === '') return json(res, 200, { ok: true, job: publicJob(job) });
      if (req.method === 'GET' && sub === '/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write('retry: 2000\n\n');
        res.write('data: ' + JSON.stringify(publicJob(job)) + '\n\n');
        job.listeners.add(res);
        const terminal = () => ['done', 'error', 'canceled'].includes(job.state);
        if (terminal()) { try { res.end(); } catch {} return; }
        const tick = setInterval(() => {
          try {
            res.write('data: ' + JSON.stringify(publicJob(job)) + '\n\n');
            if (terminal()) { clearInterval(tick); job.listeners.delete(res); res.end(); }
          } catch { clearInterval(tick); job.listeners.delete(res); }
        }, 2000);
        req.on('close', () => { clearInterval(tick); job.listeners.delete(res); });
        return;
      }
      if (req.method === 'POST' && sub === '/cancel') {
        if (job.proc) { try { job.proc.kill('SIGKILL'); } catch {} }
        if (job.state === 'queued') { const i = queue.indexOf(job); if (i >= 0) queue.splice(i, 1); }
        job.state = 'canceled'; job.finishedAt = Date.now(); stats.canceled++; persist();
        broadcast(job);
        fsp.rm(job.dir, { recursive: true, force: true }).catch(() => {});
        return json(res, 200, { ok: true });
      }
      if (req.method === 'GET' && sub === '/file') {
        if (job.state !== 'done' || !job.file) return send(res, 409, 'not ready', { 'Content-Type': 'text/plain' });
        let st;
        try { st = await fsp.stat(job.file.path); } catch { return send(res, 410, 'expired', { 'Content-Type': 'text/plain' }); }
        const safeName = job.file.name.replace(/[\r\n"]/g, '_').replace(/\.(irzxsoy|unknown)\./i, '.');
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': st.size,
          'Content-Disposition': `attachment; filename="${safeName.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
          'Cache-Control': 'no-store',
        });
        fs.createReadStream(job.file.path).pipe(res);
        return;
      }
      return json(res, 404, { ok: false, code: 'notfound' });
    }

    /* ---------- resolve: mint a fresh media URL at click time ---------- */
    if (req.method === 'POST' && p === '/api/resolve') {
      if (!rateLimit(ip, 'resolve', 60, 60 * 60 * 1000)) return json(res, 429, { ok: false, code: 'ratelimit' });
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { ok: false, code: 'bad_request' }); }
      if (!body || typeof body.url !== 'string') return json(res, 400, { ok: false, code: 'bad_url' });
      const v = await validateUrl(body.url);
      if (!v.ok) return json(res, 400, { ok: false, code: v.code });
      const mode = body.mode === 'audio' ? 'audio' : 'video';
      const args = ['-J'].concat(baseArgs(), ['--no-cache-dir', v.url]);
      if (v.platform === 'snapchat') args.push('--compat-options', 'allow-unsafe-ext');
      const r = await run(YTDLP, args, { timeout: 90000 });
      if (r.code !== 0) return json(res, 200, { ok: false, code: classifyError(r.err) });
      let info;
      try { info = JSON.parse(r.out); } catch { return json(res, 200, { ok: false, code: 'unknown' }); }
      if (info._type === 'playlist' && Array.isArray(info.entries) && info.entries.length) info = info.entries[0];
      const title = String(info.title || info.fulltitle || 'video')
        .replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'video';

      // Audio conversion and HLS sources must be produced server-side; they cannot be a link.
      if (mode === 'audio' || v.platform === 'soundcloud') {
        const job = newJob({ url: v.url, platform: v.platform, mode, height: 0, formatId: '', muxed: false,
                             audioFormat: mode === 'audio' ? String(body.audioFormat || 'mp3').toLowerCase() : '',
                             container: 'mp4', maxFileMb: MAX_FILE_MB });
        return json(res, 200, { ok: true, mode: 'job', jobId: job.id, title });
      }

      const { videos } = buildFormats(info);
      const want = Math.min(parseInt(body.height || '0', 10) || 0, settings.maxHeight > 0 ? settings.maxHeight : 4320);
      let pick = videos.find((x) => !want || x.height <= want) || videos[0];
      if (v.platform === 'facebook') {
        const hd = (info.formats || []).find((f) => String(f.format_id) === 'hd');
        if (hd) pick = { id: 'hd', ext: 'mp4' };
      }
      if (!pick) return json(res, 200, { ok: false, code: 'unsupported' });
      const fmt = (info.formats || []).find((f) => String(f.format_id) === String(pick.id));
      if (!fmt || !fmt.url) return json(res, 200, { ok: false, code: 'unsupported' });
      const filename = title + '.' + (mode === 'audio' ? String(body.audioFormat || 'mp3') : 'mp4');

      if (CORS_DIRECT.has(v.platform) && body.force !== 'server') {
        return json(res, 200, { ok: true, mode: 'direct', url: fmt.url, filename });
      }
      // TikTok and X sign their CDN to a browser TLS fingerprint, so a plain fetch from
      // here is refused. Their bytes have to come through yt-dlp, which impersonates it.
      const job = newJob({ url: v.url, platform: v.platform, mode: 'video', height: want, formatId: '',
                           muxed: !!pick.muxed, audioFormat: '', container: 'mp4', maxFileMb: MAX_FILE_MB });
      return json(res, 200, { ok: true, mode: 'job', jobId: job.id, title });
    }

    const mDirect = p.match(/^\/api\/direct\/([a-f0-9]{32})$/);
    if (req.method === 'GET' && mDirect) {
      const t = tickets.get(mDirect[1]);
      if (!t || t.exp < Date.now()) return send(res, 410, 'expired', { 'Content-Type': 'text/plain' });
      try {
        const up = await fetch(t.url, { headers: t.headers, redirect: 'follow' });
        if (!up.ok || !up.body) return send(res, 502, 'upstream ' + up.status, { 'Content-Type': 'text/plain' });
        const safe = t.filename.replace(/[^\x20-\x7e]/g, '_');
        const h = {
          'Content-Type': up.headers.get('content-type') || 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(t.filename)}`,
          'Cache-Control': 'no-store',
        };
        const cl = up.headers.get('content-length');
        if (cl) h['Content-Length'] = cl;
        res.writeHead(200, h);
        Readable.fromWeb(up.body).pipe(res);
        return;
      } catch { return send(res, 502, 'fetch failed', { 'Content-Type': 'text/plain' }); }
    }

    /* ---------- admin ---------- */
    if (req.method === 'POST' && p === '/api/admin/login') {
      if (!rateLimit(ip, 'admin', 10, 15 * 60 * 1000)) return json(res, 429, { ok: false, code: 'ratelimit' });
      let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { ok: false }); }
      if (tokenOk(body?.token)) return json(res, 200, { ok: true });
      return json(res, 401, { ok: false });
    }
    if (p.startsWith('/api/admin/')) {
      const tok = req.headers['x-admin-token'] || url.searchParams.get('token');
      if (!tokenOk(tok)) return json(res, 401, { ok: false });
      if (req.method === 'GET' && p === '/api/admin/stats') {
        const mem = process.memoryUsage();
        const load = os.loadavg();
        return json(res, 200, {
          ok: true,
          stats: Object.assign({}, stats, { errors: stats.errors.slice(0, 20) }),
          server: {
            uptimeSec: Math.round(process.uptime()), version: VERSION, node: process.version,
            load1: Math.round(load[0] * 100) / 100, cpus: os.cpus().length,
            memUsedMb: Math.round(mem.rss / 1048576), memTotalMb: Math.round(os.totalmem() / 1048576),
            freeDiskGb: null, jobsActive: running, jobsQueued: queue.length, jobsKept: jobs.size,
            ytdlp: YTDLP, platform: os.platform() + ' ' + os.arch(),
          },
          settings,
        });
      }
      if (req.method === 'POST' && p === '/api/admin/settings') {
        let body; try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { ok: false }); }
        for (const k of ['siteName', 'siteNameAr', 'tagline', 'taglineAr', 'cookiesFile']) {
          if (typeof body[k] === 'string') settings[k] = body[k].slice(0, 200);
        }
        if (typeof body.maxHeight === 'number') settings.maxHeight = Math.max(0, Math.min(4320, Math.floor(body.maxHeight)));
        if (body.platforms && typeof body.platforms === 'object') {
          for (const [k, val] of Object.entries(body.platforms)) {
            if (PLATFORMS.some(x => x.id === k)) settings.platforms[k] = !!val;
          }
        }
        saveSettings();
        return json(res, 200, { ok: true, settings });
      }
      if (req.method === 'POST' && p === '/api/admin/clear-errors') {
        stats.errors = []; persist(); return json(res, 200, { ok: true });
      }
      return json(res, 404, { ok: false });
    }

    send(res, 404, 'not found', { 'Content-Type': 'text/plain' });
  } catch (e) {
    console.error('[err]', e.message);
    try { json(res, 500, { ok: false, code: 'unknown' }); } catch {}
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Nazzel ${VERSION} listening on http://${HOST}:${PORT}  (admin token in ${path.join(DATA_DIR, 'admin_token.txt')})`);
});
process.on('uncaughtException', e => console.error('[uncaught]', e.message));
process.on('unhandledRejection', e => console.error('[unhandled]', e && e.message));
