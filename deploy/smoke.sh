#!/usr/bin/env bash
# Nazzel smoke test: proves every supported platform still resolves after a yt-dlp
# change. Exits non-zero if a platform that should work stops working.
#   smoke.sh              run all seven platforms
#   smoke.sh --json       machine-readable one line per platform
#   smoke.sh --json       machine-readable one line per platform
set -uo pipefail
YTDLP="${YTDLP_BIN:-/usr/local/bin/yt-dlp}"
JSON=0; REQ_YT=0
for a in "$@"; do
  [ "$a" = "--json" ] && JSON=1
done

TIKTOK="https://www.tiktok.com/@addisonre/video/7488393120497863979"
FACEBOOK="https://www.facebook.com/100033620354545/videos/106560053808006/"
INSTAGRAM="https://instagram.com/p/-Cmh1cukG2/"
X="https://twitter.com/CTVJLaidlaw/status/1600649710662213632"
PINTEREST="https://www.pinterest.com/pin/count-me-in-music-video-by-cross-atlantic--517069600983703609/"
SNAPCHAT="https://www.snapchat.com/@stangry5.0/spotlight/W7_EDlXWTBiXAEEniNoMPwAAYcnVtYWt2a3RsAaFK9qnXAaFKwkdrAAAAAQ"
SOUNDCLOUD="https://soundcloud.com/skrillex/skrillex-bangarang-feat-sirah"

fails=0
check() {
  local name="$1" url="$2" required="$3"; shift 3
  local out rc attempt
  for attempt in 1 2; do
    out="$("$YTDLP" -J --no-playlist --no-warnings --socket-timeout 20 --impersonate chrome "$@" "$url" 2>/dev/null)"; rc=$?
    [ $rc -eq 0 ] && [ -n "$out" ] && break
    sleep 3
  done
  if [ $rc -ne 0 ] || [ -z "$out" ]; then
    local err
    err="$("$YTDLP" -J --no-playlist --no-warnings --socket-timeout 20 --impersonate chrome "$@" "$url" 2>&1 >/dev/null | grep -m1 'ERROR' | cut -c1-120)"
    if [ "$JSON" = 1 ]; then echo "{\"platform\":\"$name\",\"ok\":false,\"detail\":\"${err//\"/}\"}";
    else printf '%-11s FAIL  %s\n' "$name" "$err"; fi
    [ "$required" = 1 ] && fails=$((fails+1))
    return
  fi
  local summary
  summary="$(printf '%s' "$out" | python3 -c '
import json,sys
d=json.load(sys.stdin)
if d.get("_type")=="playlist" and d.get("entries"):
    d=d["entries"][0] or {}
fs=d.get("formats") or []
vids=[f for f in fs if f.get("vcodec") not in ("none",)]
auds=[f for f in fs if f.get("acodec") not in ("none",) and f.get("vcodec")=="none"]
hs=[f.get("height") for f in fs if f.get("height")]
print("%d formats (%d video/%d audio), best %s" % (len(fs), len(vids), len(auds), (str(max(hs))+"p") if hs else "audio-only"))
')"
  if [ "${summary%% *}" = "0" ]; then
    if [ "$JSON" = 1 ]; then echo "{\"platform\":\"$name\",\"ok\":false,\"detail\":\"resolved but returned no formats\"}";
    else printf '%-11s FAIL  resolved but returned no formats\n' "$name"; fi
    [ "$required" = 1 ] && fails=$((fails+1))
    return
  fi
  if [ "$JSON" = 1 ]; then echo "{\"platform\":\"$name\",\"ok\":true,\"detail\":\"$summary\"}";
  else printf '%-11s ok    %s\n' "$name" "$summary"; fi
}

check tiktok     "$TIKTOK"     1
check facebook   "$FACEBOOK"   1
check instagram  "$INSTAGRAM"  1
check x          "$X"          1
check pinterest  "$PINTEREST"  1
check snapchat   "$SNAPCHAT"   1 --compat-options allow-unsafe-ext
check soundcloud "$SOUNDCLOUD" 1

if [ "$fails" -gt 0 ]; then
  echo "SMOKE FAILED: $fails platform(s) regressed" >&2
  exit 1
fi
echo "SMOKE OK"
