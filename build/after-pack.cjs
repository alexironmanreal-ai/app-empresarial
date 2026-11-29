/**
 * El .deb de Ubuntu arranca el binario sin flags.
 * El sandbox y Wayland matan Electron antes de que corra main.cjs.
 * Este hook deja un launcher delante del binario real.
 */
const fs = require("fs");
const path = require("path");

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== "linux") return;

  const exeName = context.packager.executableName || "sentinel-hq";
  const exe = path.join(context.appOutDir, exeName);
  const real = path.join(context.appOutDir, `${exeName}.bin`);
  if (!fs.existsSync(exe) || fs.existsSync(real)) return;

  fs.renameSync(exe, real);
  fs.writeFileSync(
    exe,
    `#!/bin/bash
DIR="$(cd "$(dirname "$0")" && pwd)"
export ELECTRON_DISABLE_SANDBOX=1
exec "$DIR/${exeName}.bin" --no-sandbox --disable-setuid-sandbox --disable-gpu --disable-dev-shm-usage --ozone-platform=x11 "$@"
`,
  );
  fs.chmodSync(exe, 0o755);
  fs.chmodSync(real, 0o755);
};
