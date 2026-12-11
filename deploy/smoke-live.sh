#!/usr/bin/env bash
# Live smoke test for the deployed site: proves each of the seven platforms produces a
# real downloadable file with the right name, and that a direct CDN link is readable by
# a browser (CORS present), not merely reachable.
#   smoke-live.sh https://your-site.example.com
set -uo pipefail
BASE="${1:-http://127.0.0.1:8090}"
BASE="${BASE%/}"
fails=0

TIKTOK="https://www.tiktok.com/@addisonre/video/7488393120497863979"
FACEBOOK="https://www.facebook.com/100033620354545/videos/106560053808006/"
INSTAGRAM="https://instagram.com/p/-Cmh1cukG2/"
X="https://twitter.com/CTVJLaidlaw/status/1600649710662213632"
PINTEREST="https://www.pinterest.com/pin/count-me-in-music-video-by-cross-atlantic--517069600983703609/"
SNAPCHAT="https://www.snapchat.com/@stangry5.0/spotlight/W7_EDlXWTBiXAEEniNoMPwAAYcnVtYWt2a3RsAaFK9qnXAaFKwkdrAAAAAQ"
SOUNDCLOUD="https://soundcloud.com/skrillex/skrillex-bangarang-feat-sirah"

one() {
  local name="$1" url="$2" mode="$3"
  local body resp kind payload
  body=$(printf '{"url":"%s","mode":"%s"%s}' "$url" "$mode" "$([ "$mode" = audio ] && echo ',"audioFormat":"mp3"')")
  resp=$(curl -fsS -m 120 -X POST "$BASE/api/resolve" -H 'Content-Type: application/json' -d "$body" 2>/dev/null) || { printf '%-11s FAIL  resolver unreachable\n' "$name"; fails=$((fails+1)); return; }
  kind=$(printf '%s' "$resp" | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d.get("mode") if d.get("ok") else "ERR:"+str(d.get("code")))' 2>/dev/null)
  case "$kind" in
    direct)
      local u fn hdrs status ctype acao
      u=$(printf '%s' "$resp" | python3 -c 'import json,sys;print(json.load(sys.stdin)["url"])')
      fn=$(printf '%s' "$resp" | python3 -c 'import json,sys;print(json.load(sys.stdin)["filename"])')
      hdrs=$(curl -sS -m 60 -o /dev/null -D - -r 0-1023 "$u" 2>/dev/null)
      status=$(printf '%s' "$hdrs" | head -1 | tr -d '\r')
      ctype=$(printf '%s' "$hdrs" | grep -i '^content-type:' | tr -d '\r' | cut -d' ' -f2-)
      acao=$(printf '%s' "$hdrs" | grep -i '^access-control-allow-origin:' | tr -d '\r' | cut -d' ' -f2-)
      if printf '%s' "$status" | grep -qE ' (200|206)' && [ -n "$acao" ]; then
        printf '%-11s ok    direct, CORS %s, %s, saves as "%s"\n' "$name" "$acao" "$ctype" "${fn:0:40}"
      else
        printf '%-11s FAIL  direct but no CORS or bad status: %s acao=%s\n' "$name" "$status" "${acao:-none}"; fails=$((fails+1))
      fi ;;
    job)
      local jid st n fhdr
      jid=$(printf '%s' "$resp" | python3 -c 'import json,sys;print(json.load(sys.stdin)["jobId"])')
      for _ in $(seq 1 45); do
        sleep 2
        st=$(curl -fsS -m 20 "$BASE/api/jobs/$jid" | python3 -c 'import json,sys;print(json.load(sys.stdin)["job"]["state"])' 2>/dev/null)
        [ "$st" = done ] && break
        [ "$st" = error ] && break
      done
      if [ "$st" != done ]; then printf '%-11s FAIL  job ended %s\n' "$name" "${st:-timeout}"; fails=$((fails+1)); return; fi
      fhdr=$(curl -sS -m 120 -o /dev/null -D - "$BASE/api/jobs/$jid/file" 2>/dev/null)
      n=$(printf '%s' "$fhdr" | grep -i '^content-length:' | tr -d '\r' | cut -d' ' -f2-)
      if printf '%s' "$fhdr" | grep -qi 'content-disposition: attachment' && [ "${n:-0}" -gt 1000 ]; then
        printf '%-11s ok    server, attachment, %s bytes\n' "$name" "$n"
      else
        printf '%-11s FAIL  no attachment header or empty file\n' "$name"; fails=$((fails+1))
      fi ;;
    *) printf '%-11s FAIL  resolver said %s\n' "$name" "$kind"; fails=$((fails+1)) ;;
  esac
}

echo "live smoke against $BASE"
one tiktok     "$TIKTOK"     video
one facebook   "$FACEBOOK"   video
one instagram  "$INSTAGRAM"  video
one x          "$X"          video
one pinterest  "$PINTEREST"  video
one snapchat   "$SNAPCHAT"   video
one soundcloud "$SOUNDCLOUD" audio

if [ "$fails" -gt 0 ]; then echo "LIVE SMOKE FAILED: $fails platform(s)" >&2; exit 1; fi
echo "LIVE SMOKE OK"
