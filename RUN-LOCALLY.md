# تشغيل نزّل على جهازك

الموقع بيشتغل بأمر واحد. مفيش `npm install` ومفيش أي مكتبات — السيرفر مكتوب بـ Node القياسي بس.

## 1) المتطلبات (تثبيت مرة واحدة)

محتاج تلات حاجات: Node، و yt-dlp، و ffmpeg.

**ويندوز** (افتح PowerShell واكتب التلات أوامر دول):

```powershell
winget install OpenJS.NodeJS.LTS
winget install yt-dlp.yt-dlp
winget install Gyan.FFmpeg
```

بعد التثبيت اقفل النافذة وافتحها من جديد، عشان الأوامر تتعرف.

**ماك**:

```bash
brew install node yt-dlp ffmpeg
```

**لينكس (أوبونتو / دبيان)**:

```bash
sudo apt update && sudo apt install -y nodejs ffmpeg curl
sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux -o /usr/local/bin/yt-dlp
sudo chmod +x /usr/local/bin/yt-dlp
```

## 2) التشغيل

افتح الطرفية (Terminal) في مجلد المشروع واكتب:

```bash
node server.js
```

هتلاقي رسالة زي دي:

```
Nazzel 1.0.0 listening on http://127.0.0.1:8080  (admin token in .../data/admin_token.txt)
```

## 3) العناوين

- الموقع: <http://127.0.0.1:8080>
- لوحة التحكم: <http://127.0.0.1:8080/admin> — الرمز مكتوب في الملف `data/admin_token.txt`

## 4) من الموبايل على نفس الواي فاي

شغّل السيرفر وهو سامع على الشبكة:

```bash
HOST=0.0.0.0 node server.js
```

(على ويندوز: `set HOST=0.0.0.0` ثم `node server.js`)

وبعدين افتح من الموبايل: `http://IP-الكمبيوتر:8080`
هتلاقي الـ IP من أمر `ipconfig` على ويندوز أو `ifconfig` على ماك ولينكس.

## 5) من أي مكان في العالم — Tailscale Funnel

لو عايز لينك عام يفتح من أي موبايل، من غير كارت بنكي ولا اشتراك:

1. نزّل Tailscale من <https://tailscale.com/download> وسطّبه على الكمبيوتر.
2. سجّل دخول بحسابك (تقدر تدخل بحساب GitHub بضغطة).
3. شغّل الموقع بـ `HOST=127.0.0.1 PORT=443 node server.js` — أو سيب المنفذ 8080 واستخدم الأمر اللي تحت.
4. في نافذة تانية اكتب:

```bash
tailscale funnel 8080
```

هيديك لينك دايم زي `https://اسم-جهازك.اسم-شبكتك.ts.net` بيفتح من أي مكان في العالم.

**اللي لازم تعرفه قبل ما تعتمد عليه:**

- اللينك ثابت وما بيتغيرش، لكن الموقع شغال بس طول ما الكمبيوتر شغال ومتصل بالنت. لو الكمبيوتر نام أو اتقفل، الموقع بيقف لحد ما يرجع.
- Tailscale بيحط حد أقصى للسرعة على Funnel ومش بيعلن الرقم. التحميل من تيك توك وPinterest وX وSoundCloud بيعدي من السيرفر، فسرعته هتتأثر بالحد ده. فيسبوك وInstagram وSnapchat التحميل فيهم بيحصل من المتصفح مباشرة من سيرفرات المنصة، فمش متأثر.
- Funnel لسه beta عند Tailscale، ومتاح على الخطة المجانية.

## 6) لو yt-dlp وقف عن الشغل بعد فترة

المنصات بتغيّر مواقعها باستمرار، وyt-dlp بيتحدّث باستمرار معاها. حدّثه بأمر واحد:

```bash
yt-dlp -U
```

ولو التحديث مش راضي (لأنك مثبتّه من winget أو brew)، حدّثه من مدير الحزم:

```powershell
winget upgrade yt-dlp.yt-dlp
```

```bash
brew upgrade yt-dlp
```

## 7) التأكد إن كل المنصات شغالة

في مجلد المشروع:

```bash
bash deploy/smoke.sh
```

بيجرب المنصات السبعة ويقولك كل واحدة شغالة ولا لأ، من غير ما ينزّل أي ملف.
