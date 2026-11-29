#!/usr/bin/env bash
# Construye el .deb e instala Sentinel HQ en Ubuntu / Debian.
# Vite en producción NO lee .env.development (eso solo lo usa npm run dev).
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Falta Node/npm. Instala Node 20+ y volve a correr este script."
  exit 1
fi

MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$MAJOR" -lt 20 ]; then
  echo "Node $(node -v) es muy viejo. Hace falta Node 20 o superior."
  exit 1
fi

set -a
for f in .env .env.local .env.development .env.development.local .env.production .env.production.local; do
  if [ -f "$f" ]; then
    # shellcheck disable=SC1090
    . "./$f"
    echo "==> cargado $f"
  fi
done
set +a

if [ -z "${VITE_SUPABASE_URL:-}" ] || [ -z "${VITE_SUPABASE_ANON_KEY:-}" ]; then
  echo ""
  echo "Faltan VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY."
  echo "Creá ~/app-empresarial/.env con estas dos líneas y volvé a correr:"
  echo ""
  echo "  VITE_SUPABASE_URL=https://TU-PROYECTO.supabase.co"
  echo "  VITE_SUPABASE_ANON_KEY=tu-anon-key"
  echo ""
  exit 1
fi

mkdir -p "$HOME/.config/sentinel-hq"
umask 077
printf 'VITE_SUPABASE_URL=%s\nVITE_SUPABASE_ANON_KEY=%s\n' "$VITE_SUPABASE_URL" "$VITE_SUPABASE_ANON_KEY" > "$HOME/.config/sentinel-hq/supabase.env"
chmod 600 "$HOME/.config/sentinel-hq/supabase.env"
echo "==> Supabase guardado para la app instalada"

echo "==> npm install"
npm install

echo "==> armando .deb"
npm run dist:linux

DEB="$(ls -1t release/*.deb | head -n 1)"
if [ -z "$DEB" ]; then
  echo "No se genero ningun .deb en release/"
  exit 1
fi

echo "==> instalando $DEB"
sudo dpkg -i "$DEB" || sudo apt-get install -f -y

echo ""
echo "Listo. Sentinel HQ quedo instalado con Supabase."
echo "Abrilo desde el menu de aplicaciones o con: sentinel-hq"
