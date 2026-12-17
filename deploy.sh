#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

generate_hex() {
  local bytes="$1"
  if command -v python3 >/dev/null 2>&1; then
    python3 -c "import secrets; print(secrets.token_hex($bytes))"
  else
    openssl rand -hex "$bytes"
  fi
}

generate_fernet_key() {
  if command -v python3 >/dev/null 2>&1; then
    python3 -c "import base64, os; print(base64.urlsafe_b64encode(os.urandom(32)).decode())"
  else
    openssl rand -base64 32 | tr '+/' '-_'
  fi
}

if [ ! -f ".env" ]; then
  echo "Creating .env from .env.example with freshly generated secrets..."
  cp .env.example .env

  PG_PASS="$(generate_hex 16)"
  JWT_KEY="$(generate_hex 32)"
  FERNET_KEY="$(generate_fernet_key)"
  IP_SALT="$(generate_hex 16)"

  if command -v python3 >/dev/null 2>&1; then
    python3 - "$PG_PASS" "$JWT_KEY" "$FERNET_KEY" "$IP_SALT" <<'PY'
import sys
from pathlib import Path

pg_pass, jwt_key, fernet_key, ip_salt = sys.argv[1:5]
env_path = Path(".env")
text = env_path.read_text(encoding="utf-8")
text = text.replace("POSTGRES_PASSWORD=", f"POSTGRES_PASSWORD={pg_pass}", 1)
text = text.replace("JWT_SECRET_KEY=", f"JWT_SECRET_KEY={jwt_key}", 1)
text = text.replace("FERNET_ENCRYPTION_KEY=", f"FERNET_ENCRYPTION_KEY={fernet_key}", 1)
text = text.replace("LOG_IP_SALT=", f"LOG_IP_SALT={ip_salt}", 1)
env_path.write_text(text, encoding="utf-8")
PY
  else
    sed -i.bak \
      -e "s|^POSTGRES_PASSWORD=$|POSTGRES_PASSWORD=${PG_PASS}|" \
      -e "s|^JWT_SECRET_KEY=$|JWT_SECRET_KEY=${JWT_KEY}|" \
      -e "s|^FERNET_ENCRYPTION_KEY=$|FERNET_ENCRYPTION_KEY=${FERNET_KEY}|" \
      -e "s|^LOG_IP_SALT=$|LOG_IP_SALT=${IP_SALT}|" \
      .env
    rm -f .env.bak
  fi
fi

if ! grep -q '^LOG_IP_SALT=' .env; then
  echo "LOG_IP_SALT=$(generate_hex 16)" >> .env
fi

# Read APP_PORT from .env (default 80)
APP_PORT="$(grep -E '^APP_PORT=' .env | tail -n1 | cut -d'=' -f2- | tr -d '\r' || true)"
APP_PORT="${APP_PORT:-80}"

echo "Building and starting Chatbot Builder Studio..."
docker compose up -d --build

SERVER_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || echo '')"
echo ""
echo "=========================================================="
echo " Chatbot Builder Studio is running!"
if [ "$APP_PORT" = "80" ]; then
  echo "  Local URL:  http://localhost"
  [ -n "$SERVER_IP" ] && echo "  Server URL: http://${SERVER_IP}"
else
  echo "  Local URL:  http://localhost:${APP_PORT}"
  [ -n "$SERVER_IP" ] && echo "  Server URL: http://${SERVER_IP}:${APP_PORT}"
fi
echo "=========================================================="

