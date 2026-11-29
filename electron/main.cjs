/**
 * Sentinel HQ — proceso principal Electron
 * Sirve el build de Vite, proxea APIs y expone widget flotante anclado.
 */
const { app, BrowserWindow, shell, ipcMain, screen, dialog } = require("electron");
const path = require("path");
const http = require("http");
const https = require("https");
const fs = require("fs");
const os = require("os");
const { URL } = require("url");

if (process.platform === "linux") {
  app.commandLine.appendSwitch("no-sandbox");
  app.commandLine.appendSwitch("disable-setuid-sandbox");
  app.commandLine.appendSwitch("disable-gpu-sandbox");
  app.commandLine.appendSwitch("disable-dev-shm-usage");
  app.disableHardwareAcceleration();
}

const CRASH_LOG = path.join(os.homedir(), "sentinel-hq-crash.log");
const SUPABASE_ENV = path.join(os.homedir(), ".config", "sentinel-hq", "supabase.env");

function logCrash(label, err) {
  try {
    const detail = err && err.stack ? err.stack : String(err);
    fs.appendFileSync(CRASH_LOG, `[${new Date().toISOString()}] ${label}\n${detail}\n\n`);
  } catch {
    /* ignore */
  }
}

process.on("uncaughtException", (err) => logCrash("uncaughtException", err));
process.on("unhandledRejection", (err) => logCrash("unhandledRejection", err));

function parseEnvText(text) {
  const out = {};
  for (const line of String(text).split(/\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq <= 0) continue;
    let key = t.slice(0, eq).trim();
    if (key.startsWith("export ")) key = key.slice(7).trim();
    let value = t.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

function loadSupabaseConfig() {
  let url = (process.env.VITE_SUPABASE_URL || "").trim();
  let anon = (process.env.VITE_SUPABASE_ANON_KEY || "").trim();
  try {
    if (fs.existsSync(SUPABASE_ENV)) {
      const parsed = parseEnvText(fs.readFileSync(SUPABASE_ENV, "utf8"));
      if (parsed.VITE_SUPABASE_URL) url = parsed.VITE_SUPABASE_URL.trim();
      if (parsed.VITE_SUPABASE_ANON_KEY) anon = parsed.VITE_SUPABASE_ANON_KEY.trim();
    }
  } catch (err) {
    logCrash("supabase.env", err);
  }
  return { url, anon };
}

function injectSupabase(html) {
  const cfg = loadSupabaseConfig();
  const tag = `<script>window.__SENTINEL_SUPABASE__=${JSON.stringify({
    url: cfg.url,
    anon: cfg.anon,
  })};</script>`;
  if (html.includes("</head>")) return html.replace("</head>", `${tag}</head>`);
  return tag + html;
}

function sendHtml(res, buf) {
  const html = injectSupabase(Buffer.isBuffer(buf) ? buf.toString("utf8") : String(buf));
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(html);
}

const isDev = !app.isPackaged;
const DIST = path.join(__dirname, "..", "dist");
const PRELOAD = path.join(__dirname, "preload.cjs");
const HOST = "127.0.0.1";
let PORT = 17473;
let mainWindow = null;
let widgetWindow = null;
let server = null;

const PROXIES = {
  "/api/yt": "https://www.googleapis.com",
  "/api/mp": "https://api.mercadopago.com",
  "/api/gh": "https://api.github.com",
  "/api/ig": "https://graph.instagram.com",
  "/api/x": "https://api.x.com",
  "/api/li": "https://api.linkedin.com",
};

function contentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
  };
  return map[ext] || "application/octet-stream";
}

function proxyRequest(req, res, targetBase, stripPrefix) {
  const u = new URL(req.url, `http://${HOST}`);
  const destPath = u.pathname.replace(stripPrefix, "") + u.search;
  const target = new URL(destPath, targetBase);

  const headers = { ...req.headers, host: target.host };
  delete headers["origin"];
  delete headers["referer"];

  const lib = target.protocol === "https:" ? https : http;
  const upstream = lib.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (target.protocol === "https:" ? 443 : 80),
      path: target.pathname + target.search,
      method: req.method,
      headers,
    },
    (upRes) => {
      res.writeHead(upRes.statusCode || 502, upRes.headers);
      upRes.pipe(res);
    },
  );
  upstream.on("error", (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "text/plain" });
    }
    res.end("Proxy error: " + err.message);
  });
  req.pipe(upstream);
}

function serveStatic(req, res) {
  let urlPath = decodeURIComponent(new URL(req.url, `http://${HOST}`).pathname);
  if (urlPath === "/") urlPath = "/index.html";

  const filePath = path.normalize(path.join(DIST, urlPath));
  if (!filePath.startsWith(DIST)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (!err) {
      if (path.extname(filePath).toLowerCase() === ".html") {
        sendHtml(res, data);
        return;
      }
      res.writeHead(200, { "Content-Type": contentType(filePath) });
      res.end(data);
      return;
    }
    const index = path.join(DIST, "index.html");
    fs.readFile(index, (err2, html) => {
      if (err2) {
        res.writeHead(404);
        res.end("Not found. ¿Corriste vite build?");
        return;
      }
      sendHtml(res, html);
    });
  });
}

function createLocalServer() {
  return new Promise((resolve, reject) => {
    server = http.createServer((req, res) => {
      const url = req.url || "/";
      if (url.startsWith("/api/supabase")) {
        const cfg = loadSupabaseConfig();
        if (!cfg.url) {
          res.writeHead(500, { "Content-Type": "text/plain" });
          res.end("Supabase no configurado");
          return;
        }
        proxyRequest(req, res, cfg.url, "/api/supabase");
        return;
      }
      for (const [prefix, target] of Object.entries(PROXIES)) {
        if (url.startsWith(prefix)) {
          proxyRequest(req, res, target, prefix);
          return;
        }
      }
      if (isDev) {
        res.writeHead(404);
        res.end("dev mode");
        return;
      }
      serveStatic(req, res);
    });

    const tryListen = (port) => {
      server.once("error", (err) => {
        if (err.code === "EADDRINUSE") tryListen(port + 1);
        else reject(err);
      });
      server.listen(port, HOST, () => {
        PORT = port;
        resolve(port);
      });
    };
    tryListen(PORT);
  });
}

function appBaseUrl() {
  if (isDev) return "http://localhost:8080";
  return `http://${HOST}:${PORT}`;
}

function broadcastWidgetState() {
  const open = !!(widgetWindow && !widgetWindow.isDestroyed());
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send("widget:state", open);
  }
}

function attachCrashGuards(win, label) {
  win.webContents.on("render-process-gone", (_e, details) => {
    logCrash(`${label} render-process-gone`, details);
    if (!win.isDestroyed()) {
      win.loadURL(label === "widget" ? `${appBaseUrl()}/widget` : appBaseUrl()).catch((err) => {
        logCrash(`${label} reload`, err);
      });
    }
  });
  win.webContents.on("did-fail-load", (_e, code, desc, url) => {
    logCrash(`${label} did-fail-load ${code} ${url}`, desc);
  });
}

function createWidgetWindow() {
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    widgetWindow.show();
    widgetWindow.focus();
    broadcastWidgetState();
    return widgetWindow;
  }

  const display = screen.getPrimaryDisplay();
  const { width: sw } = display.workAreaSize;
  const ww = 320;
  const wh = 360;
  const x = Math.max(0, sw - ww - 24);
  const y = 24;

  widgetWindow = new BrowserWindow({
    width: ww,
    height: wh,
    x,
    y,
    minWidth: 280,
    minHeight: 280,
    maxWidth: 420,
    maxHeight: 520,
    frame: false,
    transparent: false,
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: true,
    backgroundColor: "#040b08",
    title: "Sentinel Widget",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      preload: PRELOAD,
    },
  });

  widgetWindow.setAlwaysOnTop(true, "floating");
  try {
    widgetWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch (err) {
    logCrash("widget workspaces", err);
  }

  widgetWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  attachCrashGuards(widgetWindow, "widget");
  widgetWindow.loadURL(`${appBaseUrl()}/widget`);

  widgetWindow.on("closed", () => {
    widgetWindow = null;
    broadcastWidgetState();
  });

  broadcastWidgetState();
  return widgetWindow;
}

function closeWidgetWindow() {
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    widgetWindow.close();
  }
  widgetWindow = null;
  broadcastWidgetState();
}

function toggleWidgetWindow() {
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    closeWidgetWindow();
    return false;
  }
  createWidgetWindow();
  return true;
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 900,
    minHeight: 600,
    title: "Sentinel HQ",
    backgroundColor: "#040b08",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      preload: PRELOAD,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  attachCrashGuards(mainWindow, "main");

  if (isDev) {
    await mainWindow.loadURL("http://localhost:8080");
    mainWindow.webContents.openDevTools({ mode: "detach" });
  } else {
    await createLocalServer();
    await mainWindow.loadURL(`http://${HOST}:${PORT}`);
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

ipcMain.handle("widget:toggle", () => toggleWidgetWindow());
ipcMain.handle("widget:open", () => {
  createWidgetWindow();
  return true;
});
ipcMain.handle("widget:close", () => {
  closeWidgetWindow();
  return false;
});
ipcMain.handle("widget:is-open", () => !!(widgetWindow && !widgetWindow.isDestroyed()));

app.whenReady().then(() => createWindow()).catch((err) => {
  logCrash("createWindow", err);
  dialog.showErrorBox(
    "Sentinel HQ no pudo abrir",
    `${err && err.message ? err.message : err}\n\nDetalle en ${CRASH_LOG}`,
  );
});

app.on("window-all-closed", () => {
  if (server) server.close();
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow().catch((err) => logCrash("activate", err));
  }
});
