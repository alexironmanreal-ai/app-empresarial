#!/usr/bin/env bash
# Arma solo el .deb e instala Sentinel HQ. No depende de AppImage.
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Falta Node/npm. Instala Node 20+ y volve a correr este script."
  exit 1
fi

MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if [ "$MAJOR" -lt 20 ]; then
  echo "Node $(node -v) es muy viejo. Hace falta Node 20 o superior."
  exit 1
fi

read_key() {
  key="$1"
  val=""
  for file in .env .env.local .env.development .env.development.local .env.production; do
    [ -f "$file" ] || continue
    line=$(grep -E "^[[:space:]]*(export[[:space:]]+)?${key}=" "$file" | tail -n 1 || true)
    [ -n "$line" ] || continue
    val="${line#*=}"
    val="$(printf '%s' "$val" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")"
    [ -n "$val" ] && break
  done
  printf '%s' "$val"
}

export VITE_SUPABASE_URL="$(read_key VITE_SUPABASE_URL)"
export VITE_SUPABASE_ANON_KEY="$(read_key VITE_SUPABASE_ANON_KEY)"

if [ -z "$VITE_SUPABASE_URL" ] || [ -z "$VITE_SUPABASE_ANON_KEY" ]; then
  echo "Faltan las claves en ~/app-empresarial/.env"
  echo "VITE_SUPABASE_URL=https://TU-PROYECTO.supabase.co"
  echo "VITE_SUPABASE_ANON_KEY=tu-anon-key"
  exit 1
fi

mkdir -p "$HOME/.config/sentinel-hq"
printf 'VITE_SUPABASE_URL=%s\nVITE_SUPABASE_ANON_KEY=%s\n' "$VITE_SUPABASE_URL" "$VITE_SUPABASE_ANON_KEY" > "$HOME/.config/sentinel-hq/supabase.env"
chmod 600 "$HOME/.config/sentinel-hq/supabase.env"
echo "==> Supabase listo"

echo "==> npm install"
npm install || { echo "Fallo npm install"; exit 1; }

echo "==> compilando"
npx vite build || { echo "Fallo la compilacion"; exit 1; }

echo "==> armando el .deb (puede tardar varios minutos)"
npx electron-builder --linux deb || { echo "Fallo electron-builder"; exit 1; }

DEB=$(ls -1t release/*.deb 2>/dev/null | head -n 1 || true)
if [ -z "$DEB" ]; then
  echo "No aparecio el .deb en release/"
  exit 1
fi

echo "==> instalando $DEB"
sudo dpkg -i "$DEB" || sudo apt-get install -f -y

echo ""
echo "Instalado. Abrilo con:"
echo "  sentinel-hq --no-sandbox --disable-gpu"
