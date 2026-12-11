# نزّل / Nazzel

موقع تحميل فيديو وصوت من منصات متعددة، بجودة المصدر الأصلية.

> فيه نسختين في المستودع:
> - **جذر المشروع** — Node + yt-dlp + FFmpeg (النسخة الكاملة، فيها تحويل الصوت).
> - **`cf/`** — نسخة Cloudflare Workers بـ JavaScript خالص، ست منصات، من غير أي سيرفر. دليلها في [`cf/README-DEPLOY.md`](cf/README-DEPLOY.md).
Zero-dependency Node server + yt-dlp + FFmpeg. واجهة عربية/إنجليزية، RTL/LTR، وضع ليلي/نهاري، PWA.

---

## 1) الملفات

```
server.js              السيرفر (Node stdlib فقط، بدون أي npm install)
public/index.html      الواجهة
public/app.js          منطق الواجهة (تحليل، اختيار جودة، تقدم، إلغاء، إعادة)
public/styles.css      التصميم (متغيرات CSS، RTL، وضعين)
public/admin.html      لوحة التحكم (محمية برمز)
public/manifest.webmanifest, sw.js, icon.svg   PWA
Dockerfile             نشر على أي منصة تدعم Docker
data/                  إعدادات + إحصاءات + رمز الإدارة (تُنشأ تلقائيًا)
jobs/                  ملفات مؤقتة لكل عملية تحميل (تُحذف تلقائيًا)
```

## 2) التشغيل محليًا

المتطلبات: Node 20 أو أحدث، و yt-dlp، و ffmpeg. التفاصيل الكاملة لكل نظام في **[RUN-LOCALLY.md](RUN-LOCALLY.md)**.

```bash
# ويندوز (PowerShell)
winget install OpenJS.NodeJS.LTS ; winget install yt-dlp.yt-dlp ; winget install Gyan.FFmpeg
# ماك
brew install node yt-dlp ffmpeg
```

بعد التثبيت، من مجلد المشروع:

```bash
node server.js
# الموقع:  http://127.0.0.1:8080
# الإدارة: http://127.0.0.1:8080/admin   (الرمز في data/admin_token.txt)
```

أو بضغطة واحدة: `run.bat` على ويندوز، و`./run.sh` على ماك ولينكس.

> مهم: استخدم yt-dlp الأصلي (binary) مش نسخة pip. نسخة pip بتقف عند إصدار قديم على Python 3.10 وبعدها Instagram وX وSnapchat بيبطلوا يشتغلوا. حدّثه بأمر `yt-dlp -U`.

لو عايز لينك عام يفتح من أي موبايل مجانًا وبدون كارت، فيه قسم كامل في RUN-LOCALLY.md عن Tailscale Funnel.

## 3) متغيرات البيئة

| المتغير | الافتراضي | الوظيفة |
|---|---|---|
| `PORT` | 8080 | منفذ الاستماع |
| `HOST` | 127.0.0.1 | 0.0.0.0 على الاستضافة |
| `ADMIN_TOKEN` | يُولَّد تلقائيًا | رمز لوحة التحكم |
| `MAX_CONCURRENT` | 2 | أقصى عمليات تحميل متزامنة |
| `JOB_TTL_MIN` | 20 | دقائق قبل حذف الملف المؤقت |
| `MAX_FILE_MB` | 800 | أقصى حجم ملف |
| `IMPERSONATE` | chrome | بصمة المتصفح لـ yt-dlp (off لتعطيلها) |
| `YTDLP_BIN` | yt-dlp | مسار yt-dlp |
| `DATA_DIR` / `JOBS_DIR` | ./data / ./jobs | مجلدات البيانات والملفات |

## 4) النشر — استضافة مجانية دائمة

الأولوية: سيرفر حقيقي شغال 24/7، مش نفق ولا جلسة.

- **Oracle Cloud Always Free (المُوصى به)**: سيرفر دائم مجاني للأبد.
  2 OCPU + 12 GB رام، 200 GB تخزين، **10 TB خروج بيانات شهريًا**، بدون نوم.
  يحتاج كارت بنك للتحقق فقط (مفيش خصم). شغّل `deploy/bootstrap.sh` وهو بيظبط كل حاجة:
  node + ffmpeg + yt-dlp + خدمة systemd + Caddy بـ HTTPS تلقائي.
- **Render Free**: بدون كارت، لكن 512 MB رام، **5 GB باندويث شهريًا بس**،
  وبيقف بعد 15 دقيقة خمول (يرجع لوحده في دقيقة). مش مناسب لموقع تحميل فيديو.
- **Hugging Face Spaces**: الـ Docker Spaces بقت تحتاج خطة PRO مدفوعة ($9/شهر)،
  فمش خيار مجاني خلاص.

مهم: `curl_cffi` لازم يكون `<0.14`. النسخة 0.17 مش متوافقة مع yt-dlp وبتعطّل
`--impersonate` (ودي بتكسر Dailymotion). الملفات هنا مثبّتة على `>=0.11,<0.14`.

## 5) واجهة API

| الطريقة | المسار | الوظيفة |
|---|---|---|
| GET | `/api/config` | اسم الموقع، المنصات، الحالة |
| POST | `/api/analyze` | `{url}` → بيانات الفيديو + كل الجودات |
| POST | `/api/jobs` | `{url, mode:'video'|'audio', height, formatId, muxed, audioFormat}` |
| GET | `/api/jobs/:id` | حالة العملية |
| GET | `/api/jobs/:id/events` | تقدم لحظي (SSE) |
| POST | `/api/jobs/:id/cancel` | إلغاء |
| GET | `/api/jobs/:id/file` | تنزيل الملف |
| GET/POST | `/api/admin/*` | إحصاءات وإعدادات (header: `x-admin-token`) |

## 6) الأمان المطبَّق

- HTTPS عبر منصة الاستضافة أو نفق TLS.
- تحقق من الروابط: http/https فقط، منع عناوين IP الداخلية (SSRF)، فحص DNS لكل اسم مضيف،
  قائمة منصات مسموحة + روابط وسائط مباشرة فقط.
- تنفيذ yt-dlp/ffmpeg عبر `spawn` بمصفوفة وسائط (بدون shell) → لا حقن أوامر.
- تحديد معدل الطلبات: 30 تحليل/ساعة و25 تحميل/ساعة لكل IP، وحد أقصى للطلبات المتزامنة.
- حد لحجم الطلب (16 KB)، ترويسات أمان (nosniff, no-referrer, SAMEORIGIN).
- الملفات المؤقتة تُحذف تلقائيًا بعد 20 دقيقة، ولا يُخزَّن أي فيديو بشكل دائم.
- لوحة التحكم خلف رمز، ومقارنة بزمن ثابت، وتحديد محاولات دخول.
- لا كوكيز تتبع، لا إعلانات، لا تسجيل دخول للزائر.

## 7) الصيانة

- تحديث المحرك: `pip install -U yt-dlp` ثم إعادة تشغيل الخدمة (أو إعادة بناء الحاوية).
  المنصات تغيّر واجهاتها باستمرار؛ yt-dlp هو ما يواكبها.
- إن ظهر خطأ "Sign in to confirm you're not a bot" مع يوتيوب: هذا حجب من يوتيوب لسيرفرات
  الاستضافة وليس عيبًا في الكود.
- الإحصاءات في `data/stats.json`، الإعدادات في `data/settings.json`.
