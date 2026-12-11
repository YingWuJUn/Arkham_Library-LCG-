// Arkham Library desktop shell (Windows / macOS / Linux).
//
// Starts the same Express server as `npm run dev` on a private localhost port and shows
// it in a window, so the desktop app has the full "server mode": decks are saved to a
// file and, when a game client is configured, validated by the client's own deck engine.
"use strict";

const { app, BrowserWindow, Menu, dialog, shell } = require("electron");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const APP_ROOT = path.resolve(__dirname, "..");
const SMOKE_TEST = process.env.ARKHAM_SMOKE_TEST === "1";
const READY_MARKER = "[ArkhamLibrary] ready";
// The page keeps its settings in localStorage, which the browser engine files under the
// page's address including the port. So the port has to be the same on every start;
// a random one would silently reset those settings each time.
const PREFERRED_PORT = Number(process.env.ARKHAM_DESKTOP_PORT) || 38917;

let mainWindow = null;
let serverOrigin = "";
let serverModule = null;

// ----------------------------------------------------------------------------- settings

function settingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function readSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsPath(), "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeSettings(next) {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(next, null, 2) + "\n", "utf8");
}

// The deck engine lives in <client>/game/assets; accept either that folder or the client root.
function resolveClientAssets(dir) {
  if (!dir) return "";
  const candidates = [dir, path.join(dir, "game", "assets"), path.join(dir, "assets")];
  for (const cand of candidates) {
    if (fs.existsSync(path.join(cand, "build-engine", "engine.js"))) return cand;
  }
  return "";
}

function applyClientAssets(dir) {
  if (dir) {
    process.env.ARKHAM_CLIENT_ASSETS = dir;
  } else {
    delete process.env.ARKHAM_CLIENT_ASSETS;
  }
  if (serverModule && typeof serverModule.checkEngineAvailable === "function") {
    serverModule.checkEngineAvailable(true);
  }
}

// The art pack is an unzipped folder with cards/, portraits/ and portraits-wide/ in it;
// accept that folder or the one above it (the zip unpacks to assets/...).
function resolveArtDir(dir) {
  if (!dir) return "";
  for (const cand of [dir, path.join(dir, "assets")]) {
    if (fs.existsSync(path.join(cand, "cards"))) return cand;
  }
  return "";
}

function applyArtDir(dir) {
  if (dir) {
    process.env.ARKHAM_ART_DIR = dir;
  } else {
    delete process.env.ARKHAM_ART_DIR;
  }
}

// ------------------------------------------------------------------------------- server

function startServer() {
  process.env.ARKHAM_LIBRARY_ROOT = APP_ROOT;
  const settings = readSettings();
  if (!process.env.ARKHAM_CLIENT_ASSETS && settings.clientAssets) {
    const resolved = resolveClientAssets(settings.clientAssets);
    if (resolved) process.env.ARKHAM_CLIENT_ASSETS = resolved;
  }
  if (!process.env.ARKHAM_ART_DIR && settings.artDir) {
    applyArtDir(resolveArtDir(settings.artDir));
  }

  serverModule = require(path.join(__dirname, "build", "server.cjs"));
  const expressApp = serverModule.createApp({
    rootDir: APP_ROOT,
    decksFilePath: path.join(app.getPath("userData"), "user_decks.json"),
  });
  const listen = (port) =>
    new Promise((resolve, reject) => {
      const server = http.createServer(expressApp);
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`));
    });
  // Fall back to any free port if another program holds the usual one; the app still
  // works, only the page's own settings start from their defaults for that run.
  return listen(PREFERRED_PORT).catch((err) => {
    if (err && err.code === "EADDRINUSE") return listen(0);
    throw err;
  });
}

// ------------------------------------------------------------------------------- window

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 380,
    minHeight: 560,
    backgroundColor: "#0B1014",
    title: "阿卡姆图书馆 · Arkham Library",
    icon: path.join(__dirname, "icon.png"),
    autoHideMenuBar: process.platform !== "darwin",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Anything that is not the local library opens in the system browser.
  const isLocal = (url) => url.startsWith(serverOrigin + "/");
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !isLocal(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isLocal(url)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  if (SMOKE_TEST) wireSmokeTest(mainWindow);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  mainWindow.loadURL(`${serverOrigin}/web/index.html`);
}

// Launch test used by CI: exit 0 once the page reports that it rendered, 1 otherwise.
// The verdict goes to stdout and, because a Windows GUI program may have no stdout,
// also to the file named by ARKHAM_SMOKE_RESULT.
function smokeReport(line) {
  console.log(line);
  const file = process.env.ARKHAM_SMOKE_RESULT;
  if (!file) return;
  try {
    fs.appendFileSync(file, `${line}\n`);
  } catch (err) {
    console.error(`could not write ${file}: ${err.message}`);
  }
}

function wireSmokeTest(win) {
  const timer = setTimeout(() => {
    smokeReport("SMOKE_TEST_FAIL timed out waiting for the ready marker");
    app.exit(1);
  }, 90_000);
  const onConsole = (...args) => {
    // Electron passes either (event) with a message field or (event, level, message, ...).
    const message = args[0] && typeof args[0].message === "string" ? args[0].message : String(args[2] || "");
    if (!message.startsWith(READY_MARKER)) return;
    clearTimeout(timer);
    const cards = Number((message.match(/cards=(\d+)/) || [])[1] || 0);
    const tiles = Number((message.match(/tiles=(\d+)/) || [])[1] || 0);
    const ok = cards > 1000 && tiles > 0 && /\bstorage=ok\b/.test(message);
    smokeReport(`${ok ? "SMOKE_TEST_OK" : "SMOKE_TEST_FAIL"} ${message}`);
    const shot = process.env.ARKHAM_SMOKE_SCREENSHOT;
    const finish = () => {
      // app.exit() skips the normal shutdown, so write localStorage out first.
      win.webContents.session.flushStorageData();
      setTimeout(() => app.exit(ok ? 0 : 1), 500);
    };
    if (!shot) return finish();
    win.webContents
      .capturePage()
      .then((image) => fs.writeFileSync(shot, image.toPNG()))
      .catch((err) => console.error(`screenshot failed: ${err.message}`))
      .finally(finish);
  };
  win.webContents.on("console-message", onConsole);
  win.webContents.on("did-fail-load", (_e, code, desc) => {
    smokeReport(`SMOKE_TEST_FAIL page failed to load: ${code} ${desc}`);
    app.exit(1);
  });
}

// --------------------------------------------------------------------------------- menu

async function chooseClientFolder() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "选择游戏客户端目录（如 ArkhamUI-New-win64）",
    properties: ["openDirectory"],
  });
  if (result.canceled || !result.filePaths.length) return;
  const resolved = resolveClientAssets(result.filePaths[0]);
  if (!resolved) {
    dialog.showMessageBox(mainWindow, {
      type: "warning",
      message: "这个目录里没有找到牌组引擎",
      detail: "请选择游戏客户端的根目录，里面应该有 game/assets/build-engine/engine.js。",
    });
    return;
  }
  writeSettings({ ...readSettings(), clientAssets: resolved });
  applyClientAssets(resolved);
  if (mainWindow) mainWindow.reload();
}

function clearClientFolder() {
  const settings = readSettings();
  delete settings.clientAssets;
  writeSettings(settings);
  applyClientAssets("");
  if (mainWindow) mainWindow.reload();
}

async function chooseArtFolder() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "选择本地卡图包目录（解压后的 assets 文件夹）",
    properties: ["openDirectory"],
  });
  if (result.canceled || !result.filePaths.length) return;
  const resolved = resolveArtDir(result.filePaths[0]);
  if (!resolved) {
    dialog.showMessageBox(mainWindow, {
      type: "warning",
      message: "这个目录里没有找到卡图",
      detail: "请选择解压后的卡图包目录，里面应该有 cards、portraits、portraits-wide 这几个文件夹。",
    });
    return;
  }
  writeSettings({ ...readSettings(), artDir: resolved });
  applyArtDir(resolved);
  if (mainWindow) mainWindow.reload();
}

function clearArtFolder() {
  const settings = readSettings();
  delete settings.artDir;
  writeSettings(settings);
  applyArtDir("");
  if (mainWindow) mainWindow.reload();
}

function buildMenu() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac ? [{ role: "appMenu" }] : []),
    {
      label: "文件",
      submenu: [
        { label: "选择游戏客户端目录…", click: chooseClientFolder },
        { label: "不使用游戏客户端校验", click: clearClientFolder },
        { type: "separator" },
        { label: "选择本地卡图包目录…", click: chooseArtFolder },
        { label: "不使用本地卡图包（联网加载）", click: clearArtFolder },
        { type: "separator" },
        { label: "打开存档文件夹", click: () => shell.openPath(app.getPath("userData")) },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit", label: "退出" },
      ],
    },
    { role: "editMenu", label: "编辑" },
    {
      label: "视图",
      submenu: [
        { role: "reload", label: "重新加载" },
        { role: "resetZoom", label: "实际大小" },
        { role: "zoomIn", label: "放大" },
        { role: "zoomOut", label: "缩小" },
        { type: "separator" },
        { role: "togglefullscreen", label: "全屏" },
        { role: "toggleDevTools", label: "开发者工具" },
      ],
    },
    { role: "windowMenu", label: "窗口" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------------------------- app

if (!app.requestSingleInstanceLock()) {
  // Another copy is already running. A launch test must not mistake that for a pass.
  if (SMOKE_TEST) {
    smokeReport("SMOKE_TEST_FAIL another copy of the app is already running");
    app.exit(1);
  } else {
    app.quit();
  }
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    try {
      serverOrigin = await startServer();
    } catch (err) {
      smokeReport(`SMOKE_TEST_FAIL server did not start: ${err && err.message}`);
      if (!SMOKE_TEST) dialog.showErrorBox("阿卡姆图书馆无法启动", String((err && err.stack) || err));
      app.exit(1);
      return;
    }
    buildMenu();
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
