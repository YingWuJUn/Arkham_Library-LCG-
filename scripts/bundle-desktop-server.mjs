#!/usr/bin/env node
// Bundles server.ts (with Express) into one CommonJS file for the Electron main process.
import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

await build({
  entryPoints: [path.join(root, "server.ts")],
  outfile: path.join(root, "desktop", "build", "server.cjs"),
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  // server.ts locates itself through import.meta.url, which CommonJS output does not have.
  define: { "import.meta.url": "__arkhamImportMetaUrl" },
  banner: { js: 'const __arkhamImportMetaUrl = require("node:url").pathToFileURL(__filename).href;' },
  logLevel: "info",
});
