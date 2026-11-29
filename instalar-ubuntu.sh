#!/usr/bin/env bash
# Construye el .deb e instala Sentinel HQ en Ubuntu / Debian.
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
echo "Listo. Sentinel HQ quedo instalado."
echo "Abrilo desde el menu de aplicaciones o con: sentinel-hq"
