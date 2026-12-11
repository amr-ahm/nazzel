#!/usr/bin/env bash
# One command back to the previous yt-dlp binary.
set -euo pipefail
[ -x /usr/local/bin/yt-dlp.prev ] || { echo "no previous binary saved" >&2; exit 1; }
cp -a /usr/local/bin/yt-dlp.prev /usr/local/bin/yt-dlp
systemctl restart nazzel || true
echo "rolled back to $(/usr/local/bin/yt-dlp --version)"
