# نزّل على Cloudflare — دليل التشغيل

نسخة ثانية من الموقع مكتوبة بالكامل لـ Cloudflare Workers، من غير Node ولا yt-dlp ولا FFmpeg على أي سيرفر.
الاستخراج بـ JavaScript خالص: `fetch` + تحليل الصفحات والـ JSON.

النسخة القديمة (Node + yt-dlp) موجودة زي ما هي في جذر المشروع ومحتفظة بالكامل.

## إيه اللي محتاج تعمله على Cloudflare

حاجتين بس، ومن غير أي بطاقة بنكية:

1. اعمل حساب على <https://dash.cloudflare.com/sign-up> بنفس الإيميل، واضغط لينك التأكيد اللي هيجيلك.
2. اعمل API Token من <https://dash.cloudflare.com/profile/api-tokens> → **Create Token** → اختار قالب **Edit Cloudflare Workers** → **Continue** → **Create Token** → انسخ التوكن.

وبعد كده النشر بيحصل بأمر واحد من جهة الجهاز اللي فيه الكود، والموقع بيطلع على لينك ثابت زي:

```
https://nazzel.<اسم-حسابك>.workers.dev
```

## التشغيل والنشر (للمطوّر)

```bash
cd cf
npm install
npx wrangler dev            # تشغيل محلي على http://127.0.0.1:8787
npx wrangler deploy         # النشر
npx wrangler secret put ADMIN_TOKEN   # رمز لوحة التحكم (مرة واحدة)
```

للتشغيل المحلي لازم ملف `.dev.vars` فيه `ADMIN_TOKEN=...` (موجود بالفعل للاختبار، ومش بيتنشر).

## الاختبار

```bash
node test/smoke.mjs http://127.0.0.1:8787
```

بيجرب المنصات الستة كل واحدة: تحليل، استخراج لينك، تنزيل الملف فعليًا، وقياس حجمه.

## المنصات وطريقة كل واحدة

| المنصة | الطريقة | الملف |
|---|---|---|
| TikTok | JSON الصفحة `__UNIVERSAL_DATA_FOR_REHYDRATION__` + كوكي `ttwid` من نفس الطلب | نازل من عندنا (proxy) |
| Facebook | `browser_native_hd_url` في صفحة الفيديو | مباشر من CDN فيسبوك |
| Instagram | `video_url` في الصفحة بموبايل UA | مباشر من CDN |
| X | `cdn.syndication.twimg.com/tweet-result` (JSON عام) | نازل من عندنا |
| Snapchat | `contentUrl` في صفحة الـ Spotlight | مباشر من CDN |
| Pinterest | `video_url` أو ملف HLS لو الصفحة مبعتتهوش | نازل من عندنا |

## حدود الخطة المجانية والالتزام بالشروط

- **100,000 طلب في اليوم** و **10 مللي ثانية CPU لكل طلب**. الاستخراج كله تحليل نص، فبيفضل في حدود المللي ثانية.
- **50 طلب خارجي لكل طلب** — إحنا بنستخدم 2 إلى 5.
- **128 ميجا ذاكرة** لكل isolate.
- الفيديو بيتم تحويله (streaming) ومش بيتحسب عليه CPU ولا bandwidth.
- **الشروط**: كلاودفلير بتمنع استخدام شبكتهم لتوصيل فيديو على الخطة المجانية من غير خدمة Stream المدفوعة. عشان كده:
  - فيسبوك وأنستجرام وسناب شات: المتصفح بينزّل من CDN المنصة مباشرة، ومفيش أي بايت فيديو بيعدي على كلاودفلير.
  - تيك توك وX وبينترست: بيعدّوا على الـ Worker لأن CDN بتاعهم بيرفض طلب المتصفح المباشر (CORS / Referer).
  - كل الردود بـ `cache-control: no-store`، مفيش كاشينج، مفيش تنزيل متوازي، وكل رابط موقّع بـ HMAC وصالح 10 دقايق وبيتولد من طلب المستخدم نفسه بس.

## الملفات

```
cf/wrangler.toml        إعداد الـ Worker + الأصول الثابتة
cf/src/index.js         الراوتر، التوقيع، الـ proxy، لوحة التحكم
cf/src/extract.js       مستخرج لكل منصة
cf/public/              الواجهة (نفس التصميم، عربي/إنجليزي، فاتح/غامق) + لوحة التحكم
cf/test/smoke.mjs       اختبار حقيقي للمنصات الستة
```

## ملاحظة على لوحة التحكم

الإحصائيات في الذاكرة لكل isolate. لو عايزها تفضل محفوظة بعد إعادة التشغيل، اعمل KV namespace وأضف الـ binding في `wrangler.toml`:

```bash
npx wrangler kv namespace create NAZZEL_KV
```
