#!/usr/bin/env bash
# تشغيل نزّل محليًا. الاستخدام: ./run.sh
set -euo pipefail
cd "$(dirname "$0")"
export HOST="${HOST:-127.0.0.1}"
export PORT="${PORT:-8080}"
echo "Nazzel  -> http://${HOST}:${PORT}"
echo "Admin   -> http://${HOST}:${PORT}/admin"
exec node server.js
