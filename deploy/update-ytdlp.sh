#!/usr/bin/env bash
# Update yt-dlp to the latest stable release, keeping the previous binary so a bad
# release is one command away from being undone.
#   1. back up the working binary   -> /usr/local/bin/yt-dlp.prev
#   2. download the latest stable   -> /usr/local/bin/yt-dlp.new
#   3. install it and run the eight-platform smoke test
#   4. if any platform regressed, restore the backup automatically and say so
set -euo pipefail
BIN=/usr/local/bin/yt-dlp
PREV=/usr/local/bin/yt-dlp.prev
LOG=/var/log/nazzel
mkdir -p "$LOG"
STAMP="$(date +%Y%m%d-%H%M%S)"

case "$(uname -m)" in
  aarch64|arm64) ASSET=yt-dlp_linux_aarch64 ;;
  x86_64|amd64)  ASSET=yt-dlp_linux ;;
  *) echo "unsupported arch $(uname -m)" >&2; exit 1 ;;
esac

OLD_VER="$($BIN --version 2>/dev/null || echo none)"
echo "current: $OLD_VER"

curl -fsSL -o "$BIN.new" "https://github.com/yt-dlp/yt-dlp/releases/latest/download/$ASSET"
chmod +x "$BIN.new"
NEW_VER="$("$BIN.new" --version)"
echo "new:     $NEW_VER"

if [ "$OLD_VER" = "$NEW_VER" ]; then
  rm -f "$BIN.new"
  echo "already current, nothing to do"
  exit 0
fi

cp -a "$BIN" "$PREV"                       # backup BEFORE the switch
mv "$BIN.new" "$BIN"

if ! /opt/nazzel/deploy/smoke.sh > "$LOG/smoke-$STAMP.log" 2>&1; then
  echo "smoke test failed on $NEW_VER - rolling back to $OLD_VER" >&2
  cp -a "$PREV" "$BIN"
  systemctl restart nazzel || true
  echo "$STAMP rollback $NEW_VER -> $OLD_VER" >> "$LOG/updates.log"
  cat "$LOG/smoke-$STAMP.log" >&2
  exit 1
fi

systemctl restart nazzel || true
echo "$STAMP ok $OLD_VER -> $NEW_VER" >> "$LOG/updates.log"
echo "updated and smoke-tested: $NEW_VER"
