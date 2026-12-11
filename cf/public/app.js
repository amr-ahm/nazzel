/* Nazzel front-end */
(function () {
  'use strict';

  var I18N = {
    ar: {
      brand: 'نزّل', brandSub: 'تنزيل بجودة أصلية',
      h1: 'نزّل أي فيديو. بجودته الأصلية.',
      sub: 'الصق الرابط، اختار الجودة، والملف ينزل على جهازك. بدون إعلانات، بدون تسجيل، وبدون تحويلك لموقع تاني.',
      analyze: 'تحليل', analyzing: 'بيحلل…', paste: 'لصق', clear: 'مسح',
      tabVideo: 'فيديو', tabAudio: 'صوت فقط',
      qualityHint: 'كل الجودات الموجودة في المصدر، من غير رفع أو ضغط.',
      audioHint: 'الصيغة الأصلية بتنزل زي ما هي. التحويل بيغيّر الصيغة بس، ومش بيرفع الجودة.',
      s1: 'انسخ رابط الفيديو', s2: 'الصقه واضغط تحليل', s3: 'اختار الجودة ونزّل',
      privacy: 'سياسة الخصوصية', terms: 'شروط الاستخدام', share: 'شارك الموقع',
      preparing: 'جاري التجهيز…', downloading: 'بينزل…', processing: 'بيركّب الملف…',
      waking: 'بصحّي السيرفر… (أول طلب بعد فترة سكون بياخد دقيقة)',
      directNote: 'بينزل مباشرة من سيرفر المنصة — مش بيعدي على سيرفر الموقع.',
      directFail: 'المنصة رفضت التنزيل المباشر، بننزّل عن طريق السيرفر…',
      saved: 'الملف اتنزّل',
      done: 'الملف جاهز', canceled: 'اتلغى', failed: 'فشل',
      cancel: 'إلغاء', retry: 'إعادة المحاولة', saveFile: 'حفظ الملف',
      queue: 'في الانتظار — رقم {n}', best: 'الأفضل', hdr: 'HDR', fps: 'فريم',
      video: 'فيديو', audio: 'صوت', original: 'الصيغة الأصلية', convertNote: 'تحويل',
      unsupported: 'الرابط ده مش مدعوم. جرّب رابط فيديو من المنصات الموجودة فوق.',
      bad_url: 'الرابط مش صالح.', bad_scheme: 'الروابط المسموحة http و https بس.',
      blocked_host: 'الرابط ده بيشاور على عنوان داخلي، ومش مسموح.',
      dns_fail: 'مش قادر أوصل للسيرفر بتاع الرابط.',
      platform_disabled: 'المنصة دي متعطلة مؤقتًا في الموقع.',
      bot: 'المنصة رفضت الطلب من سيرفر الموقع. جرّب تاني بعد شوية.',
      login: 'المحتوى ده محتاج تسجيل دخول على المنصة، والموقع مش بيطلب بيانات حسابك.',
      private: 'الفيديو خاص أو محذوف أو مش متاح للعامة.',
      geo: 'المحتوى محجوب جغرافيًا عن سيرفر الموقع.',
      live: 'البث المباشر مش مدعوم.',
      notfound: 'الرابط مش معروف أو الصفحة مش موجودة.',
      ratelimit: 'المنصة بتحظر الطلبات الكتير من نفس السيرفر. استنى شوية وجرب تاني.',
      timeout: 'المنصة أخدت وقت طويل في الرد. جرب تاني.',
      unknown: 'حصل خطأ أثناء المعالجة. جرب رابط تاني.',
      busy: 'السيرفر مشغول دلوقتي. جرب بعد شوية.',
      notSupportedTitle: 'الرابط ده مش مدعوم',
      copyLink: 'الموقع',
      noFormats: 'مفيش صيغ متاحة للرابط ده.',
      shareText: 'موقع نزّل — تحميل فيديو وصوت بجودة أصلية',
      sizeUnknown: 'الحجم مش معروف',
      sec: 'ث',
      platNote: 'المنصات السبعة كلها متجرّبة وبتنزّل ملفات حقيقية بأعلى جودة أصلية متاحة.',
    },
    en: {
      brand: 'Nazzel', brandSub: 'original-quality downloads',
      h1: 'Download any video. At its original quality.',
      sub: 'Paste the link, pick a quality, get the file. No ads, no sign-up, no redirects to other download sites.',
      analyze: 'Analyze', analyzing: 'Analyzing…', paste: 'Paste', clear: 'Clear',
      tabVideo: 'Video', tabAudio: 'Audio only',
      qualityHint: 'Every quality the source actually has. Nothing upscaled, nothing re-compressed.',
      audioHint: 'The original audio format downloads as-is. Converting changes the container, not the quality.',
      s1: 'Copy the video link', s2: 'Paste it and hit Analyze', s3: 'Pick a quality and download',
      privacy: 'Privacy', terms: 'Terms', share: 'Share this site',
      preparing: 'Preparing…', downloading: 'Downloading…', processing: 'Merging…',
      waking: 'Waking the server… (the first request after idle takes about a minute)',
      directNote: 'Downloading straight from the platform CDN, not through this server.',
      directFail: 'The platform refused a direct download, fetching it through the server…',
      saved: 'File saved',
      done: 'File ready', canceled: 'Canceled', failed: 'Failed',
      cancel: 'Cancel', retry: 'Retry', saveFile: 'Save file',
      queue: 'Queued — position {n}', best: 'Best', hdr: 'HDR', fps: 'fps',
      video: 'Video', audio: 'Audio', original: 'Original format', convertNote: 'convert',
      unsupported: 'This link is not supported. Try a video link from one of the platforms above.',
      bad_url: 'Invalid link.', bad_scheme: 'Only http and https links are allowed.',
      blocked_host: 'That link points to an internal address and is not allowed.',
      dns_fail: 'Could not reach that host.',
      platform_disabled: 'That platform is temporarily disabled on this site.',
      bot: 'The platform refused this server. Try again in a moment.',
      login: 'This content requires a platform login; the site never asks for your credentials.',
      private: 'This video is private, removed, or not public.',
      geo: 'The content is geo-blocked for the server.',
      live: 'Live streams are not supported.',
      notfound: 'Unknown link or page not found.',
      ratelimit: 'The platform is rate-limiting this server. Wait a moment and retry.',
      timeout: 'The platform timed out. Try again.',
      unknown: 'Something went wrong. Try another link.',
      busy: 'The server is busy. Try again shortly.',
      notSupportedTitle: 'Link not supported',
      copyLink: 'site',
      noFormats: 'No downloadable formats for this link.',
      shareText: 'Nazzel — video and audio downloads at original quality',
      sizeUnknown: 'size unknown',
      sec: 's',
      platNote: 'All seven platforms are tested and download real files at the highest original quality available.',
    }
  };

  var state = {
    lang: localStorage.getItem('nz_lang') || 'ar',
    theme: localStorage.getItem('nz_theme') || 'dark',
    config: null, info: null, jobId: null, es: null, current: null,
  };
  var $ = function (id) { return document.getElementById(id); };
  function t(k) { return (I18N[state.lang] && I18N[state.lang][k]) || I18N.ar[k] || k; }

  /* ---------- theme + lang ---------- */
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    document.querySelector('meta[name=theme-color]').setAttribute('content', state.theme === 'dark' ? '#080b16' : '#f6f7fc');
  }
  function applyLang() {
    var ar = state.lang === 'ar';
    document.documentElement.lang = ar ? 'ar' : 'en';
    document.documentElement.dir = ar ? 'rtl' : 'ltr';
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var k = el.getAttribute('data-i18n');
      if (I18N[state.lang][k]) el.textContent = I18N[state.lang][k];
    });
    document.querySelectorAll('[data-i18n-title]').forEach(function (el) {
      var k = el.getAttribute('data-i18n-title');
      if (I18N[state.lang][k]) el.title = I18N[state.lang][k];
    });
    $('langBtn').textContent = ar ? 'EN' : 'ع';
    if (state.info) renderInfo();
    if (state.config) renderPlatforms();
  }
  $('themeBtn').onclick = function () {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('nz_theme', state.theme); applyTheme();
  };
  $('langBtn').onclick = function () {
    state.lang = state.lang === 'ar' ? 'en' : 'ar';
    localStorage.setItem('nz_lang', state.lang); applyLang();
  };

  /* ---------- helpers ---------- */
  function alertMsg(key, isErr) {
    var a = $('alert');
    if (!key) { a.hidden = true; return; }
    a.textContent = t(key);
    a.hidden = false;
    a.className = 'alert' + (isErr ? ' err' : '');
  }
  function fmtDur(s) {
    if (!s || !isFinite(s)) return '';
    s = Math.round(s);
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
    return (h ? h + ':' + pad(m) : m + ':') + ':' + pad(sec);
  }
  function fmtSize(n) {
    if (!n) return '';
    var u = ['B', 'KB', 'MB', 'GB'], i = 0, v = n;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return v.toFixed(v >= 100 ? 0 : 1) + ' ' + u[i];
  }
  function api(path, body) {
    return fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (r) { return r.json(); });
  }

  /* ---------- config + platforms ---------- */
  fetch('/api/config').then(function (r) { return r.json(); }).then(function (c) {
    state.config = c;
    if (c.siteNameAr && state.lang === 'ar') document.title = c.siteNameAr + ' — تحميل فيديو وصوت';
    renderPlatforms();
  }).catch(function () {});

  function renderPlatforms() {
    var strip = $('platformStrip');
    strip.innerHTML = '';
    (state.config ? state.config.platforms : []).forEach(function (p) {
      var s = document.createElement('span');
      s.textContent = p.name;
      if (!p.enabled) s.className = 'off';
      strip.appendChild(s);
    });
  }

  /* ---------- analyze ---------- */
  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    var url = $('urlInput').value.trim();
    if (!url) return;
    alertMsg(null);
    $('result').hidden = true;
    $('analyzeBtn').disabled = true;
    $('analyzeBtn').querySelector('span').textContent = t('analyzing');
    api('/api/analyze', { url: url }).then(function (res) {
      $('analyzeBtn').disabled = false;
      $('analyzeBtn').querySelector('span').textContent = t('analyze');
      if (!res.ok) { alertMsg(res.code || 'unknown', true); return; }
      state.info = res.data;
      renderInfo();
    }).catch(function () {
      $('analyzeBtn').disabled = false;
      $('analyzeBtn').querySelector('span').textContent = t('analyze');
      alertMsg('unknown', true);
    });
  });

  $('pasteBtn').onclick = function () {
    if (navigator.clipboard && navigator.clipboard.readText) {
      navigator.clipboard.readText().then(function (txt) {
        if (txt) { $('urlInput').value = txt.trim(); }
      }).catch(function () { $('urlInput').focus(); });
    } else { $('urlInput').focus(); }
  };
  $('clearBtn').onclick = function () {
    $('urlInput').value = ''; $('result').hidden = true; state.info = null; alertMsg(null); $('urlInput').focus();
  };

  function renderInfo() {
    var d = state.info;
    if (!d) return;
    $('result').hidden = false;
    var img = $('thumb');
    if (d.thumbnail) { img.src = d.thumbnail; img.style.display = ''; } else { img.removeAttribute('src'); img.style.display = 'none'; }
    $('title').textContent = d.title;
    $('durationBadge').textContent = fmtDur(d.duration);
    $('platformChip').textContent = d.platformName;
    $('uploaderChip').textContent = d.uploader || '';
    $('bestChip').textContent = d.bestHeight ? (d.bestHeight + 'p' + (state.lang === 'ar' ? ' متاح' : ' available')) : '';
    renderVideo(d.videos || []);

  }

  function tagEl(text, cls) {
    var s = document.createElement('span');
    s.className = 'tag' + (cls ? ' ' + cls : '');
    s.textContent = text;
    return s;
  }

  function renderVideo(list) {
    var ul = $('videoList');
    ul.innerHTML = '';
    if (!list.length) {
      var li0 = document.createElement('li');
      li0.textContent = t('noFormats'); ul.appendChild(li0); return;
    }
    var seen = {};
    list.forEach(function (v, idx) {
      var k = (v.width || 0) + 'x' + v.height + '|' + v.fps + '|' + v.ext;
      if (seen[k]) return; seen[k] = 1;
      var li = document.createElement('li');
      var lbl = document.createElement('div');
      lbl.className = 'q-label';
      lbl.textContent = v.height ? ((v.width && v.width < v.height) ? (v.width + '×' + v.height) : (v.height + 'p')) : (v.note || v.ext.toUpperCase());
      var tags = document.createElement('div');
      tags.className = 'q-tags';
      if (v.fps) tags.appendChild(tagEl(v.fps + ' ' + t('fps')));
      tags.appendChild(tagEl(v.ext.toUpperCase()));
      if (v.vcodec) tags.appendChild(tagEl(v.vcodec));
      if (v.hdr) tags.appendChild(tagEl(v.hdr, 'hdr'));
      if (idx === 0) tags.appendChild(tagEl(t('best'), 'best'));
      var size = document.createElement('div');
      size.className = 'q-size';
      size.textContent = v.sizeLabel || '';
      var btn = document.createElement('button');
      btn.className = 'dl-btn'; btn.textContent = t('video');
      btn.onclick = function () {
        startDownload({ mode: 'video', height: v.height, formatId: v.id, muxed: !!v.muxed, label: (v.height || '') + 'p' + (v.fps ? v.fps : '') });
      };
      li.appendChild(lbl); li.appendChild(tags); li.appendChild(size); li.appendChild(btn);
      ul.appendChild(li);
    });
  }

  /* ---------- download flow ---------- */
  function startDownload(params) {
    if (!state.info) return;
    var body = { url: state.info.url, mode: params.mode || 'video', height: params.height || 0 };
    state.current = body;
    $('modal').hidden = false;
    $('modalTitle').textContent = t('preparing');
    $('barFill').style.width = '0%';
    $('pct').textContent = '0%';
    $('speed').textContent = '';
    $('eta').textContent = '';
    $('modalNote').textContent = '';
    $('saveLink').hidden = true;
    $('retryBtn').hidden = true;
    $('cancelBtn').hidden = false;
    var wakeTimer = setTimeout(function () { $('modalTitle').textContent = t('waking'); }, 3500);
    api('/api/resolve', body).then(function (res) {
      clearTimeout(wakeTimer);
      if (!res.ok) return failJob(res.code || 'unknown');
      return downloadTo(res.url, res.filename);
    }).catch(function () { clearTimeout(wakeTimer); failJob('unknown'); });
  }

  function failJob(code) {
    $('modalTitle').textContent = t('failed');
    $('modalNote').textContent = t(code);
    $('modalNote').className = 'note err';
    $('cancelBtn').hidden = true;
    $('retryBtn').hidden = false;
  }

  function human(n) {
    if (!n) return '0 B';
    var u = ['B', 'KB', 'MB', 'GB'], i = 0, v = n;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + ' ' + u[i];
  }

  function triggerSave(blob, filename) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
  }

  /* The link is resolved fresh on every click, then fetched and saved as a file.
     Direct mode pulls straight from the platform CDN; proxy mode goes through the
     Worker for the platforms whose CDN refuses a bare browser fetch. */
  function downloadTo(url, filename) {
    $('modalTitle').textContent = t('downloading');
    $('modalNote').textContent = t('directNote');
    $('modalNote').className = 'note';
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    state.ctrl = ctrl;
    var opts = ctrl ? { signal: ctrl.signal, credentials: 'omit' } : { credentials: 'omit' };
    var started = Date.now();
    fetch(url, opts).then(function (resp) {
      if (!resp.ok) throw new Error('http ' + resp.status);
      var total = Number(resp.headers.get('content-length') || 0);
      if (!resp.body || !resp.body.getReader) {
        return resp.blob().then(function (b) { finishDirect(b, filename); });
      }
      var reader = resp.body.getReader(), chunks = [], got = 0;
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) return finishDirect(new Blob(chunks, { type: resp.headers.get('content-type') || 'application/octet-stream' }), filename);
          chunks.push(r.value); got += r.value.length;
          var secs = Math.max(0.5, (Date.now() - started) / 1000);
          if (total) {
            var pct = Math.round(got / total * 1000) / 10;
            $('barFill').style.width = pct + '%';
            $('pct').textContent = pct + '%';
          } else {
            $('pct').textContent = human(got);
          }
          $('speed').textContent = human(got) + (total ? ' / ' + human(total) : '') + ' · ' + human(got / secs) + '/s';
          return pump();
        });
      }
      return pump();
    }).catch(function (e) {
      if (e && e.name === 'AbortError') {
        $('modalTitle').textContent = t('canceled');
        $('cancelBtn').hidden = true;
        $('retryBtn').hidden = false;
        return;
      }
      failJob('unknown');
    });
  }

  function finishDirect(blob, filename) {
    $('barFill').style.width = '100%';
    $('pct').textContent = '100%';
    $('speed').textContent = human(blob.size);
    $('modalTitle').textContent = t('saved');
    $('modalNote').textContent = filename;
    $('cancelBtn').hidden = true;
    $('retryBtn').hidden = true;
    triggerSave(blob, filename);
  }

  $('cancelBtn').onclick = function () {
    if (state.ctrl) { try { state.ctrl.abort(); } catch (e) {} state.ctrl = null; return; }
    $('modal').hidden = true;
  };
  $('retryBtn').onclick = function () {
    if (state.current) { startDownload(state.current); }
  };
  $('closeModal').onclick = function () { $('modal').hidden = true; if (state.ctrl) { try { state.ctrl.abort(); } catch (e) {} state.ctrl = null; } };

  $('shareBtn').onclick = function () {
    var data = { title: 'Nazzel', text: t('shareText'), url: location.origin };
    if (navigator.share) { navigator.share(data).catch(function () {}); }
    else if (navigator.clipboard) { navigator.clipboard.writeText(location.origin); }
  };

  /* service worker */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function () {});
    });
  }

  applyTheme(); applyLang();
})();
