/* Nazzel on Cloudflare Workers — per-platform extractors.
 *
 * Every extractor is plain JavaScript: fetch + regex/JSON. No binaries, no browser,
 * no cookies belonging to anyone's account. Only public pages and public endpoints.
 *
 * Each returns:
 *   { platform, platformName, title, thumbnail, duration, uploader,
 *     candidates: [{ url, height, width, bitrate, ext, mime, label }],
 *     audio: { kind: 'hls'|'progressive', ... } | null,
 *     headers: { cookie?, referer?, ua? }   // needed when the Worker proxies the bytes
 *   }
 */

const UA_DESK = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const PLATFORM_NAMES = {
  tiktok: 'TikTok', facebook: 'Facebook', instagram: 'Instagram',
  x: 'X (Twitter)', snapchat: 'Snapchat', pinterest: 'Pinterest',
};

const HOSTS = {
  tiktok: ['tiktok.com', 'www.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com', 'm.tiktok.com'],
  facebook: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'fb.watch', 'mbasic.facebook.com'],
  instagram: ['instagram.com', 'www.instagram.com', 'instagr.am'],
  x: ['twitter.com', 'www.twitter.com', 'x.com', 'www.x.com', 'mobile.twitter.com'],
  snapchat: ['snapchat.com', 'www.snapchat.com', 'story.snapchat.com'],
  pinterest: ['pinterest.com', 'www.pinterest.com', 'pin.it', 'ru.pinterest.com'],
};

export const PLATFORMS = Object.keys(PLATFORM_NAMES).map((id) => ({ id, name: PLATFORM_NAMES[id] }));

export function detectPlatform(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase();
  for (const [id, hosts] of Object.entries(HOSTS)) {
    for (const h of hosts) {
      if (host === h || host.endsWith('.' + h)) return { platform: id, url: u.toString() };
    }
  }
  return null;
}

function unescapeUrl(s) {
  return String(s)
    .replace(/\\u([0-9a-fA-F]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&');
}

function decodeEntities(s) {
  return String(s)
    .replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x([0-9a-fA-F]+);/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
}

function cleanTitle(s, fallback) {
  const t = decodeEntities(String(s || '')).replace(/\\u[0-9a-fA-F]{4}/g, ' ')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (t || fallback || 'video').slice(0, 90);
}

async function fetchText(url, headers = {}) {
  const res = await fetch(url, {
    headers: {
      'user-agent': headers.ua || UA_DESK,
      'accept': headers.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'accept-language': 'en-US,en;q=0.9,ar;q=0.8',
      ...headers.extra,
    },
    redirect: 'follow',
  });
  const text = await res.text();
  return { res, text, status: res.status, finalUrl: res.url };
}

function cookieHeader(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  return raw.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
}

function meta(html, prop) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i');
  const m = html.match(re) || html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i'));
  return m ? m[1] : '';
}

/* ------------------------------------------------------------------ TikTok */
/* The page carries the rendition ladder in a JSON blob that is itself escaped inside a
   script string, so we scan to the matching bracket and decode that slice. Renditions
   are then checked for H.264 (avc1) before use, because TikTok's 1080p tier is often
   HEVC and an iPhone will not play it. */
function sliceJsonArray(text, key) {
  const at = text.indexOf('\\"' + key + '\\":[');
  if (at < 0) return null;
  let i = text.indexOf('[', at);
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (c === '[') depth++;
    else if (c === ']') { depth--; if (depth === 0) return text.slice(i, j + 1); }
  }
  return null;
}

function decodeEscapedJson(raw) {
  return JSON.parse(
    raw.replace(/\\"/g, '"').replace(/\\\\/g, '\\').replace(/\\u002F/g, '/').replace(/\\u0026/g, '&')
  );
}

async function codecOf(url, headers) {
  try {
    const r = await fetch(url, {
      headers: { ...headers, range: 'bytes=0-200000' },
    });
    const buf = new Uint8Array(await r.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]);
    if (s.includes('hvc1') || s.includes('hev1')) return 'hevc';
    if (s.includes('avc1')) return 'h264';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

async function tiktok(url) {
  // TikTok serves several page variants; only some carry the rendition ladder, so ask
  // twice before settling for the single muxed stream the page always exposes.
  let text = '', cookie = '', ladder = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const page = await fetchText(url, { accept: 'text/html', extra: { 'accept-language': attempt ? 'ar' : 'en-US,en;q=0.9' } });
    text = page.text;
    cookie = cookieHeader(page.res);
    const raw = sliceJsonArray(text, 'bitrateInfo');
    if (raw) {
      try {
        const arr = decodeEscapedJson(raw);
        ladder = arr.map((e) => {
          const pa = e.PlayAddr || {};
          const u = (pa.UrlList && pa.UrlList[0]) || '';
          return { url: unescapeUrl(u), width: pa.Width || 0, height: pa.Height || 0, size: Number(pa.DataSize || 0) };
        }).filter((x) => x.url);
      } catch { ladder = []; }
      if (ladder.length) break;
    }
  }
  const headers = { cookie, referer: 'https://www.tiktok.com/', ua: UA_DESK };
  const play = text.match(/\\?"playAddr\\?":\\?"(https:[^"]+?)\\?"/);
  const download = text.match(/\\?"downloadAddr\\?":\\?"(https:[^"]+?)\\?"/);
  const cover = text.match(/\\?"originCover\\?":\\?"(https:[^"]+?)\\?"/) || text.match(/\\?"cover\\?":\\?"(https:[^"]+?)\\?"/);
  const desc = text.match(/\\?"desc\\?":\\?"((?:[^"\\]|\\.)*)\\?"/);
  const dur = text.match(/\\?"duration\\?":(\d+)/);
  const fallback = unescapeUrl((download && download[1]) || (play && play[1]) || '');
  if (!fallback && !ladder.length) return null;

  ladder.sort((a, b) => b.height - a.height);
  const candidates = [];
  for (const r of ladder.slice(0, 3)) {
    const codec = await codecOf(r.url, headers);
    if (codec === 'h264') candidates.push({ url: r.url, height: r.height, width: r.width, bitrate: r.size, ext: 'mp4', mime: 'video/mp4' });
  }
  if (!candidates.length && fallback) {
    candidates.push({ url: fallback, height: 0, width: 0, bitrate: 0, ext: 'mp4', mime: 'video/mp4' });
  }
  if (!candidates.length) return null;

  return {
    platform: 'tiktok', platformName: PLATFORM_NAMES.tiktok,
    title: cleanTitle(desc && desc[1].replace(/\\"/g, '"'), 'TikTok video'),
    thumbnail: cover ? unescapeUrl(cover[1]) : '',
    duration: dur ? Number(dur[1]) : 0,
    uploader: (text.match(/\\?"uniqueId\\?":\\?"([^"]+)"/) || [])[1] || '',
    candidates,
    headers,
    proxy: true,
  };
}

/* ---------------------------------------------------------------- Facebook */
async function facebook(url) {
  const { text } = await fetchText(url, { accept: 'text/html' });
  const hd = text.match(/"browser_native_hd_url":"([^"]+)"/);
  const sd = text.match(/"browser_native_sd_url":"([^"]+)"/);
  const urlOut = unescapeUrl((hd && hd[1]) || (sd && sd[1]) || '');
  if (!urlOut) return null;
  return {
    platform: 'facebook', platformName: PLATFORM_NAMES.facebook,
    title: cleanTitle(meta(text, 'og:title'), 'Facebook video'),
    thumbnail: meta(text, 'og:image'),
    duration: 0,
    uploader: (text.match(/"ownerName":"([^"]+)"/) || [])[1] || '',
    candidates: [{ url: urlOut, height: hd ? 720 : 480, width: 1280, bitrate: 0, ext: 'mp4', mime: 'video/mp4' }],
    headers: { referer: 'https://www.facebook.com/' },
    proxy: false, // fbcdn sends Access-Control-Allow-Origin: * — the browser downloads it directly
  };
}

/* --------------------------------------------------------------- Instagram */
async function instagram(url) {
  const { text } = await fetchText(url, { ua: UA_IPHONE, accept: 'text/html' });
  const v = text.match(/"video_url":"([^"]+)"/) || text.match(/property="og:video" content="([^"]+)"/);
  if (!v) return null;
  const mediaUrl = unescapeUrl(v[1]);
  return {
    platform: 'instagram', platformName: PLATFORM_NAMES.instagram,
    title: cleanTitle(meta(text, 'og:title'), 'Instagram video'),
    thumbnail: meta(text, 'og:image'),
    duration: 0,
    uploader: (text.match(/"owner":\{"username":"([^"]+)"/) || [])[1] || '',
    candidates: [{ url: mediaUrl, height: 0, width: 0, bitrate: 0, ext: 'mp4', mime: 'video/mp4' }],
    headers: { referer: 'https://www.instagram.com/' },
    proxy: false, // cdninstagram allows the browser fetch
  };
}

/* ----------------------------------------------------------------------- X */
async function x(url) {
  const id = (url.match(/status\/(\d+)/) || [])[1];
  if (!id) return null;
  const { text, status } = await fetchText(
    `https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=a`,
    { accept: 'application/json' }
  );
  if (status !== 200) return null;
  let j;
  try { j = JSON.parse(text); } catch { return null; }
  const media = (j.mediaDetails || [])[0] || {};
  const variants = (media.video_info && media.video_info.variants) || [];
  const mp4s = variants.filter((v) => v.content_type === 'video/mp4')
    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  if (!mp4s.length) return null;
  const width = media.original_info ? media.original_info.width : 0;
  const height = media.original_info ? media.original_info.height : 0;
  return {
    platform: 'x', platformName: PLATFORM_NAMES.x,
    title: cleanTitle((j.text || '').replace(/https:\/\/t\.co\/\S+/g, ''), 'X video'),
    thumbnail: media.media_url_https || '',
    duration: (media.video_info && media.video_info.duration_millis) ? Math.round(media.video_info.duration_millis / 1000) : 0,
    uploader: (j.user && j.user.screen_name) || '',
    candidates: mp4s.map((v) => ({
      url: v.url, height, width, bitrate: v.bitrate || 0, ext: 'mp4', mime: 'video/mp4',
    })),
    headers: { referer: 'https://x.com/' },
    proxy: true, // video.twimg.com answers 403 to a bare browser fetch without a Referer
  };
}

/* ----------------------------------------------------------------- Snapchat */
async function snapchat(url) {
  const { text } = await fetchText(url, { accept: 'text/html' });
  const all = [...text.matchAll(/"contentUrl":"([^"]+)"/g)].map((m) => unescapeUrl(m[1]));
  const mediaUrl = all.find((u) => !/\.(vtt|m3u8)(\?|$)/i.test(u) && !/\.vtt\?/i.test(u));
  if (!mediaUrl) return null;
  return {
    platform: 'snapchat', platformName: PLATFORM_NAMES.snapchat,
    title: cleanTitle(meta(text, 'og:title'), 'Snapchat video'),
    thumbnail: meta(text, 'og:image'),
    duration: 0,
    uploader: (url.match(/@([^/]+)/) || [])[1] || '',
    candidates: [{ url: mediaUrl, height: 0, width: 0, bitrate: 0, ext: 'mp4', mime: 'video/mp4' }],
    headers: { referer: 'https://www.snapchat.com/' },
    proxy: false, // sc-cdn allows the browser fetch
  };
}

/* ---------------------------------------------------------------- Pinterest */
/* Pinterest answers the same pin with three different page variants (sometimes with
   progressive MP4 renditions, sometimes HLS only), so try twice for an MP4 and fall
   back to the HLS playlist, which every variant carries. */
async function pinterest(url) {
  let text = '';
  let urls = [];
  for (let attempt = 0; attempt < 2 && !urls.length; attempt++) {
    const page = await fetchText(url, { accept: '*/*', extra: { 'accept-language': attempt ? 'ar' : 'en' } });
    text = page.text;
    urls = [...new Set([...text.matchAll(/https:\/\/v1\.pinimg\.com\/videos\/[^"\\\s]+?\.mp4/g)].map((m) => m[0]))];
    if (!urls.length) {
      urls = [...new Set(
        [...text.matchAll(/(https:\\\/\\\/v1\.pinimg\.com\\\/videos\\\/[^"\\\s]+?\.mp4)/g)].map((m) => unescapeUrl(m[1]))
      )];
    }
  }
  const title = cleanTitle(meta(text, 'og:title'), 'Pinterest video');
  const thumb = meta(text, 'og:image');
  const base = {
    platform: 'pinterest', platformName: PLATFORM_NAMES.pinterest,
    title, thumbnail: thumb, duration: 0, uploader: '',
    headers: { referer: 'https://www.pinterest.com/' },
    proxy: true, // pinimg does not send CORS headers
  };
  if (urls.length) {
    const probe = urls.slice(0, 5);
    const sizes = await Promise.all(probe.map(async (u) => {
      try {
        const h = await fetch(u, { method: 'HEAD', headers: { 'user-agent': UA_DESK } });
        return { u, n: Number(h.headers.get('content-length') || 0) };
      } catch {
        return { u, n: 0 };
      }
    }));
    sizes.sort((a, b) => b.n - a.n);
    return { ...base, candidates: sizes.map((x) => ({ url: x.u, height: 0, width: 0, bitrate: x.n, ext: 'mp4', mime: 'video/mp4' })) };
  }
  const hls = text.match(/https:\/\/v1\.pinimg\.com\/videos\/mc\/hls\/[^"\\\s]+?\.m3u8/)
    || text.match(/(https:\\\/\\\/v1\.pinimg\.com\\\/videos\\\/mc\\\/hls\\\/[^"\\\s]+?\.m3u8)/);
  if (!hls) return null;
  const playlist = unescapeUrl(hls[1] || hls[0]);
  return { ...base, candidates: [{ url: playlist, height: 0, width: 0, bitrate: 0, ext: 'mp4', mime: 'video/mp4', hls: true }] };
}

const EXTRACTORS = { tiktok, facebook, instagram, x, snapchat, pinterest };

export async function extract(rawUrl) {
  const det = detectPlatform(rawUrl);
  if (!det) return { ok: false, code: 'bad_url' };
  const fn = EXTRACTORS[det.platform];
  if (!fn) return { ok: false, code: 'unsupported' };
  let out = null;
  try {
    out = await fn(det.url);
  } catch (e) {
    return { ok: false, code: 'network', detail: String(e && e.message || e) };
  }
  if (!out) return { ok: false, code: 'extract_failed', platform: det.platform };
  return { ok: true, data: out };
}

export function classifyError() { return 'extract_failed'; }
