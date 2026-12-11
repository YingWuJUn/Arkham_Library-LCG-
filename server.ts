import express from "express";
import type { Request, Response, NextFunction } from "express";
import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// The desktop app bundles this file, so the library root is passed in rather than derived.
export const ROOT_DIR = process.env.ARKHAM_LIBRARY_ROOT ? path.resolve(process.env.ARKHAM_LIBRARY_ROOT) : __dirname;
const DEFAULT_USER_DECKS_PATH = path.join(ROOT_DIR, "data", "user_decks.json");
const VALIDATOR_SCRIPT = path.join(ROOT_DIR, "tools", "deck_validator.mjs");
const DEFAULT_REMOTE_ART_BASE = "https://pub-511485efd8b44d58ab9f9ba06ebfa38a.r2.dev";

export interface DeckRecord {
  id: string;
  name: string;
  investigator_code: string;
  slots: Record<string, unknown>;
  [key: string]: unknown;
}

export interface DecksFileData {
  version: number;
  updated_at: string | null;
  decks: DeckRecord[];
}

export interface EngineStatus {
  available: boolean;
  assetsDir?: string;
  missing?: string[];
  reason?: string;
}

export interface ServerOptions {
  rootDir?: string;
  decksFilePath?: string;
  remoteArtBase?: string;
  /** Folder holding an unpacked art pack (cards/, portraits/, portraits-wide/). Defaults to ARKHAM_ART_DIR. */
  artDir?: string;
}

/** The app version, read from package.json so it is written down in one place only. */
export function readAppVersion(rootDir: string = ROOT_DIR): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf-8"));
    if (pkg && typeof pkg.version === "string" && pkg.version) return pkg.version;
  } catch {
    // fall through
  }
  return "0.0.0";
}

/**
 * An art pack lives outside the app (it is several GB and not in git). Accepts the folder
 * that contains cards/ directly, or one level up (the unzipped pack's assets/ parent).
 */
export function resolveArtDir(dir: string | undefined | null): string {
  if (!dir) return "";
  for (const candidate of [dir, path.join(dir, "assets")]) {
    if (fs.existsSync(path.join(candidate, "cards"))) return path.resolve(candidate);
  }
  return "";
}

interface GzipCacheEntry {
  mtimeMs: number;
  size: number;
  etag: string;
  gzipped: Buffer;
}

// Inside Electron, process.execPath is the app binary; this makes it behave as plain Node.
function nodeChildEnv(): NodeJS.ProcessEnv {
  return process.versions.electron ? { ...process.env, ELECTRON_RUN_AS_NODE: "1" } : process.env;
}

let engineStatusCache: EngineStatus | null = null;
const staticGzipCache = new Map<string, GzipCacheEntry>();
const MAX_GZIP_CACHE_FILES = 32;

const COMPRESSIBLE_EXT_MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jsonl": "application/x-ndjson; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".svg": "image/svg+xml",
};

function utcNowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val && typeof val === "object" && !Array.isArray(val));
}

export function checkEngineAvailable(force = false): EngineStatus {
  if (engineStatusCache && !force) {
    return { ...engineStatusCache };
  }
  if (!fs.existsSync(VALIDATOR_SCRIPT)) {
    engineStatusCache = { available: false, reason: "tools/deck_validator.mjs missing" };
    return { ...engineStatusCache };
  }
  try {
    const proc = spawnSync(process.execPath, [VALIDATOR_SCRIPT, "check"], {
      cwd: ROOT_DIR,
      encoding: "utf-8",
      timeout: 10_000,
      env: nodeChildEnv(),
    });
    if (proc.status === 0 && proc.stdout && proc.stdout.trim()) {
      const lines = proc.stdout.trim().split(/\r?\n/);
      const parsed = JSON.parse(lines[lines.length - 1]) as Record<string, unknown>;
      engineStatusCache = {
        available: Boolean(parsed.available),
        assetsDir: typeof parsed.assetsDir === "string" ? parsed.assetsDir : undefined,
        missing: Array.isArray(parsed.missing) ? (parsed.missing as string[]) : [],
      };
    } else {
      engineStatusCache = {
        available: false,
        reason: (proc.stderr || "").trim() || `exit ${proc.status ?? "unknown"}`,
      };
    }
  } catch (err) {
    engineStatusCache = {
      available: false,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
  return { ...engineStatusCache };
}

function runValidator(
  cmd: "validate" | "upgrade" | "access",
  payload: Record<string, unknown>
): Promise<{ status: number; body: Record<string, unknown> }> {
  return new Promise((resolve) => {
    if (!fs.existsSync(VALIDATOR_SCRIPT)) {
      resolve({ status: 500, body: { ok: false, error: "tools/deck_validator.mjs is missing" } });
      return;
    }

    const child = spawn(process.execPath, [VALIDATOR_SCRIPT, cmd], {
      cwd: ROOT_DIR,
      stdio: ["pipe", "pipe", "pipe"],
      env: nodeChildEnv(),
    });

    let stdout = "";
    let stderr = "";
    let finished = false;

    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        child.kill("SIGKILL");
        resolve({ status: 504, body: { ok: false, error: "Deck validation engine timed out" } });
      }
    }, 20_000);

    child.stdout.setEncoding("utf-8");
    child.stderr.setEncoding("utf-8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });

    child.on("error", (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ status: 500, body: { ok: false, error: err.message } });
    });

    child.on("close", (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);

      const outText = stdout.trim();
      if (!outText) {
        resolve({
          status: 500,
          body: { ok: false, error: stderr.trim() || `Validator exited with ${code}` },
        });
        return;
      }

      try {
        const lines = outText.split(/\r?\n/);
        const parsed = JSON.parse(lines[lines.length - 1]) as Record<string, unknown>;
        resolve({
          status: parsed.ok ? 200 : 422,
          body: parsed,
        });
      } catch {
        resolve({
          status: 500,
          body: { ok: false, error: `Invalid JSON from validator: ${outText.slice(0, 200)}` },
        });
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

export function validateDecksPayload(payload: unknown): DeckRecord[] {
  if (!isPlainObject(payload)) {
    throw new Error("Request body must be a JSON object");
  }
  const decks = payload.decks;
  if (!Array.isArray(decks)) {
    throw new Error("'decks' must be an array");
  }
  for (let idx = 0; idx < decks.length; idx += 1) {
    const deck = decks[idx];
    if (!isPlainObject(deck)) {
      throw new Error(`Deck at index ${idx} must be an object`);
    }
    if (!deck.id || typeof deck.id !== "string") {
      throw new Error(`Deck at index ${idx} missing string 'id'`);
    }
    if (typeof deck.name !== "string" || !deck.name.trim()) {
      throw new Error(`Deck at index ${idx} missing 'name'`);
    }
    if (!deck.investigator_code || typeof deck.investigator_code !== "string") {
      throw new Error(`Deck at index ${idx} missing string 'investigator_code'`);
    }
    if (!isPlainObject(deck.slots)) {
      throw new Error(`Deck at index ${idx} missing object 'slots'`);
    }
  }
  return decks as DeckRecord[];
}

export function readUserDecks(decksFilePath: string): DecksFileData {
  if (!fs.existsSync(decksFilePath)) {
    return { version: 1, updated_at: null, decks: [] };
  }
  const raw = fs.readFileSync(decksFilePath, "utf-8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Failed to read user_decks.json: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!isPlainObject(parsed) || !Array.isArray(parsed.decks)) {
    return { version: 1, updated_at: null, decks: [] };
  }
  return {
    version: typeof parsed.version === "number" ? parsed.version : 1,
    updated_at: typeof parsed.updated_at === "string" ? parsed.updated_at : null,
    decks: parsed.decks as DeckRecord[],
  };
}

export function writeUserDecks(
  decksFilePath: string,
  payload: unknown
): { ok: true; count: number; saved_at: string } {
  const decks = validateDecksPayload(payload);
  const nowIso = utcNowIso();
  const record: DecksFileData = {
    version: 1,
    updated_at: nowIso,
    decks,
  };
  fs.mkdirSync(path.dirname(decksFilePath), { recursive: true });
  const tmpPath = `${decksFilePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2) + "\n", "utf-8");
  fs.renameSync(tmpPath, decksFilePath);
  return { ok: true, count: decks.length, saved_at: nowIso };
}

function createCompressedStaticMiddleware(baseDir: string) {
  const resolvedBase = path.resolve(baseDir);

  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }

    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(req.path);
    } catch {
      next();
      return;
    }

    if (!decodedPath || decodedPath.includes("\0")) {
      next();
      return;
    }

    const ext = path.extname(decodedPath).toLowerCase();
    const mime = COMPRESSIBLE_EXT_MIME[ext];
    if (!mime) {
      next();
      return;
    }

    const candidate = path.resolve(resolvedBase, "." + decodedPath);
    if (!candidate.startsWith(resolvedBase + path.sep)) {
      next();
      return;
    }

    // Ignore dotfiles
    const relSegments = path.relative(resolvedBase, candidate).split(path.sep);
    if (relSegments.some((seg) => seg.startsWith("."))) {
      next();
      return;
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(candidate);
    } catch {
      next();
      return;
    }
    if (!stat.isFile() || stat.size < 1024) {
      next();
      return;
    }

    const acceptEncoding = String(req.headers["accept-encoding"] || "");
    const supportsGzip = /\bgzip\b/i.test(acceptEncoding);
    const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;

    res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
    res.setHeader("ETag", etag);
    res.setHeader("Vary", "Accept-Encoding");

    const ifNoneMatch = req.headers["if-none-match"];
    if (ifNoneMatch && ifNoneMatch.split(",").map((s) => s.trim()).includes(etag)) {
      res.status(304).end();
      return;
    }

    if (!supportsGzip) {
      next();
      return;
    }

    let entry = staticGzipCache.get(candidate);
    if (!entry || entry.mtimeMs !== stat.mtimeMs || entry.size !== stat.size) {
      const rawBuf = fs.readFileSync(candidate);
      const gzipped = zlib.gzipSync(rawBuf, { level: zlib.constants.Z_BEST_SPEED });
      entry = { mtimeMs: stat.mtimeMs, size: stat.size, etag, gzipped };
      if (staticGzipCache.size >= MAX_GZIP_CACHE_FILES) {
        const oldestKey = staticGzipCache.keys().next().value;
        if (oldestKey) staticGzipCache.delete(oldestKey);
      }
      staticGzipCache.set(candidate, entry);
    }

    res.setHeader("Content-Type", mime);
    res.setHeader("Content-Encoding", "gzip");
    res.setHeader("Content-Length", String(entry.gzipped.length));
    if (req.method === "HEAD") {
      res.status(200).end();
      return;
    }
    res.status(200).end(entry.gzipped);
  };
}

export function createApp(options: ServerOptions = {}) {
  const rootDir = options.rootDir || ROOT_DIR;
  const decksFilePath = options.decksFilePath || DEFAULT_USER_DECKS_PATH;
  const remoteArtBase = (
    options.remoteArtBase ??
    process.env.ARKHAM_REMOTE_ART_BASE ??
    DEFAULT_REMOTE_ART_BASE
  )
    .trim()
    .replace(/\/+$/, "");

  const app = express();
  app.disable("x-powered-by");

  // API routes always bypass browser caching
  app.use("/api", (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  // Health & Deck Persistence API
  const apkFileName = `arkham-library-v${readAppVersion(rootDir)}.apk`;
  const apkFilePath = path.join(rootDir, "dist", apkFileName);

  // Read on every request: the desktop app changes ARKHAM_ART_DIR from its menu at runtime.
  let artDirInput: string | undefined;
  let artDirResolved = "";
  const currentArtDir = (): string => {
    const input = options.artDir ?? process.env.ARKHAM_ART_DIR ?? "";
    if (input !== artDirInput) {
      artDirInput = input;
      artDirResolved = resolveArtDir(input);
    }
    return artDirResolved;
  };

  app.get("/api/health", (_req: Request, res: Response) => {
    const eng = checkEngineAvailable();
    const localCardsDir = path.join(rootDir, "assets", "cards");
    const hasLocalArtPack = fs.existsSync(localCardsDir) || Boolean(currentArtDir());
    res.json({
      ok: true,
      mode: "server",
      decks_file: "data/user_decks.json",
      local_art_pack: hasLocalArtPack,
      apk_available: fs.existsSync(apkFilePath),
      engine_available: Boolean(eng.available),
      engine_info: eng,
    });
  });

  app.get("/api/apk/download", (req: Request, res: Response) => {
    if (!fs.existsSync(apkFilePath)) {
      res.status(404).json({ ok: false, error: "APK has not been built yet" });
      return;
    }
    res.setHeader("Content-Type", "application/vnd.android.package-archive");
    res.setHeader("Content-Disposition", `attachment; filename="${apkFileName}"`);
    if (req.method === "HEAD") {
      const stat = fs.statSync(apkFilePath);
      res.setHeader("Content-Length", String(stat.size));
      res.status(200).end();
      return;
    }
    res.sendFile(apkFilePath);
  });

  app.get("/api/decks", (_req: Request, res: Response) => {
    try {
      const data = readUserDecks(decksFilePath);
      res.json({ ok: true, ...data });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.put("/api/decks", express.json({ limit: "20mb" }), (req: Request, res: Response) => {
    try {
      const result = writeUserDecks(decksFilePath, req.body);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  const validatorRoutes: Record<string, "validate" | "upgrade" | "access"> = {
    "/api/decks/validate": "validate",
    "/api/decks/upgrade": "upgrade",
    "/api/decks/access": "access",
  };

  app.post(
    Object.keys(validatorRoutes),
    express.json({ limit: "5mb" }),
    async (req: Request, res: Response) => {
      const cmd = validatorRoutes[req.path];
      if (!cmd) {
        res.status(404).json({ ok: false, error: "Unknown API endpoint" });
        return;
      }
      if (!isPlainObject(req.body)) {
        res.status(400).json({ ok: false, error: "JSON body must be an object" });
        return;
      }
      const { status, body } = await runValidator(cmd, req.body);
      res.status(status).json(body);
    }
  );

  // Catch-all for unknown /api/* routes or malformed JSON errors
  app.all(/^\/api(?:\/|$)/, (_req: Request, res: Response) => {
    res.status(404).json({ ok: false, error: "Unknown API endpoint" });
  });

  app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith("/api/")) {
      const status = typeof err.status === "number" ? err.status : 400;
      res.status(status).json({ ok: false, error: err.message || "Invalid request" });
      return;
    }
    next(err);
  });

  // Entry redirects preserving query parameters (e.g. ?autostart=1)
  app.get(["/", "/index.html"], (req: Request, res: Response) => {
    const queryIndex = req.originalUrl.indexOf("?");
    const query = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : "";
    res.redirect(302, `/web/index.html${query}`);
  });

  app.get("/favicon.ico", (_req: Request, res: Response) => {
    const favPath = path.join(rootDir, "favicon.ico");
    if (fs.existsSync(favPath)) {
      res.sendFile(favPath);
      return;
    }
    res.status(204).end();
  });

  // Static directories with ETag revalidation + Gzip compression for large bundles
  const staticOptions = {
    dotfiles: "ignore" as const,
    etag: true,
    lastModified: true,
    maxAge: 0,
    setHeaders: (res: Response, filePath: string) => {
      res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
      if (filePath.endsWith(".jsonl")) {
        res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
      } else if (filePath.endsWith(".md")) {
        res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      }
    },
  };

  const ART_PATH = /^\/assets\/(cards|portraits|portraits-wide)\/([a-zA-Z0-9._/-]+)$/;

  // An art pack kept outside the app folder is served first; anything it lacks falls
  // through to the bundled assets and then to the remote image host.
  app.get(ART_PATH, (req: Request, res: Response, next: NextFunction) => {
    const artDir = currentArtDir();
    if (!artDir || req.path.includes("..")) {
      next();
      return;
    }
    res.sendFile(
      req.path.slice("/assets/".length),
      { root: artDir, dotfiles: "deny", maxAge: 3600_000 },
      (err) => {
        if (err && !res.headersSent) next();
      }
    );
  });

  for (const mountDir of ["web", "assets", "data", "docs"]) {
    const fullDir = path.join(rootDir, mountDir);
    app.use(`/${mountDir}`, createCompressedStaticMiddleware(fullDir), express.static(fullDir, staticOptions));
  }

  // Seamless fallback to configured remote artwork CDN when local card/portrait pack is not unpacked
  if (remoteArtBase) {
    app.get(ART_PATH, (req: Request, res: Response, next: NextFunction) => {
      if (req.path.includes("..")) {
        next();
        return;
      }
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.redirect(302, `${remoteArtBase}${req.path}`);
    });
  }

  return app;
}

const isMain = Boolean(process.argv[1] && path.resolve(process.argv[1]) === __filename);
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const host = "0.0.0.0";
  const app = createApp();
  app.listen(port, host, () => {
    console.log(`ArkhamLibrary server listening on http://${host}:${port}`);
  });
}
