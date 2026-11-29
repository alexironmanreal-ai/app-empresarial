/**
 * El .deb deja /usr/bin/sentinel-hq como acceso directo a /opt/...
 * Si el launcher usa dirname "$0", busca el binario en /usr/bin y no abre.
 */
const fs = require("fs");
const path = require("path");

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== "linux") return;

  const exeName = context.packager.executableName || "sentinel-hq";
  const exe = path.join(context.appOutDir, exeName);
  const real = path.join(context.appOutDir, `${exeName}.bin`);
  if (!fs.existsSync(exe)) return;

  // Reinstalaciones del empaquetado local: no envolver dos veces.
  if (fs.existsSync(real)) return;

  const stat = fs.statSync(exe);
  if (stat.isFile()) {
    const head = fs.readFileSync(exe).subarray(0, 80).toString("utf8");
    if (head.startsWith("#!")) return;
  }

  fs.renameSync(exe, real);
  fs.writeFileSync(
    exe,
    `#!/bin/bash
# Resuelve el acceso directo /usr/bin/sentinel-hq -> /opt/SentinelHQ/sentinel-hq
SOURCE="$0"
while [ -L "$SOURCE" ]; do
  LINKDIR="$(cd "$(dirname "$SOURCE")" && pwd)"
  SOURCE="$(readlink "$SOURCE")"
  case "$SOURCE" in
    /*) ;;
    *) SOURCE="$LINKDIR/$SOURCE" ;;
  esac
done
DIR="$(cd "$(dirname "$SOURCE")" && pwd)"
LOG="$HOME/sentinel-hq-crash.log"
export ELECTRON_DISABLE_SANDBOX=1
if [ ! -x "$DIR/${exeName}.bin" ]; then
  echo "$(date -Is) no esta $DIR/${exeName}.bin" >> "$LOG"
  exit 1
fi
exec "$DIR/${exeName}.bin" --no-sandbox --disable-setuid-sandbox --disable-gpu --disable-dev-shm-usage "$@"
`,
  );
  fs.chmodSync(exe, 0o755);
  fs.chmodSync(real, 0o755);
};
