// electron-builder afterPack hook: ad-hoc sign the macOS app bundle.
// Without a Developer ID the app cannot be notarized, but an unsigned bundle does not
// start on Apple Silicon at all, so give it a local ("-") signature.
"use strict";

const { execFileSync } = require("node:child_process");
const path = require("node:path");

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== "darwin") return;
  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", appPath], { stdio: "inherit" });
  execFileSync("codesign", ["--verify", "--deep", "--strict", appPath], { stdio: "inherit" });
};
