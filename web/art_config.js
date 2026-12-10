/* ==========================================================================
   Arkham Library — Dual-Source Artwork Resolver (Local Pack / Cloudflare R2)
   Supports three modes:
     - "auto":   Prefer local assets/ pack; automatically fall back to remote CDN.
     - "remote": Always load artwork from configured remote base URL.
     - "local":  Offline local assets/ only (never hits external image hosts).
   Keep skill icons (assets/icons/skill_*.svg) strictly local in all modes.
   ========================================================================== */
(function (root) {
  "use strict";

  root.ARKHAM_ART_CONFIG = Object.assign(
    {
      defaultMode: "auto",
      defaultRemoteBase: "https://pub-511485efd8b44d58ab9f9ba06ebfa38a.r2.dev"
    },
    root.ARKHAM_ART_CONFIG || {}
  );

  const STORAGE_KEY = "arkham_library_art_prefs_v1";
  const VALID_MODES = { auto: true, remote: true, local: true };

  let memPrefs = null;
  let sessionLocalConfirmed = false;
  let sessionLocalMisses = 0;
  let sessionPreferRemote = Boolean(root && root.ArkhamAndroidBridge);

  function cleanBaseUrl(url) {
    return String(url || "").trim().replace(/\/+$/, "");
  }

  function resetSessionCache() {
    sessionLocalConfirmed = false;
    sessionLocalMisses = 0;
    sessionPreferRemote = Boolean(root && root.ArkhamAndroidBridge);
  }

  function getDefaultMode() {
    const m = String(root.ARKHAM_ART_CONFIG?.defaultMode || "auto");
    return VALID_MODES[m] ? m : "auto";
  }

  function getDefaultRemoteBase() {
    return cleanBaseUrl(root.ARKHAM_ART_CONFIG?.defaultRemoteBase || "");
  }

  function readStoredPrefs() {
    try {
      const raw = root.localStorage ? root.localStorage.getItem(STORAGE_KEY) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch {
      // Ignore storage restrictions under strict file:// contexts
    }
    return memPrefs;
  }

  function writeStoredPrefs(prefs) {
    memPrefs = prefs;
    try {
      if (root.localStorage) {
        root.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
      }
    } catch {
      // Ignore storage quota/sandbox errors
    }
  }

  function getPrefs() {
    const raw = readStoredPrefs();
    const defMode = getDefaultMode();
    const mode = raw && VALID_MODES[raw.mode] ? raw.mode : defMode;
    const remoteBase = raw && typeof raw.remoteBase === "string" ? cleanBaseUrl(raw.remoteBase) : "";
    return { mode, remoteBase };
  }

  function getEffectiveRemoteBase() {
    const { remoteBase } = getPrefs();
    return remoteBase || getDefaultRemoteBase();
  }

  function setPrefs(next) {
    const prev = getPrefs();
    const mode = next && VALID_MODES[next.mode] ? next.mode : prev.mode;
    let remoteBase = next && typeof next.remoteBase === "string" ? cleanBaseUrl(next.remoteBase) : prev.remoteBase;
    if (remoteBase && remoteBase === getDefaultRemoteBase()) {
      remoteBase = "";
    }
    const saved = { mode, remoteBase };
    writeStoredPrefs(saved);
    resetSessionCache();
    return getPrefs();
  }

  function resetPrefs() {
    memPrefs = null;
    try {
      if (root.localStorage) {
        root.localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Ignore
    }
    resetSessionCache();
    return getPrefs();
  }

  function normalizeRelPath(relPath) {
    return String(relPath || "")
      .trim()
      .replace(/^(?:\.\.\/)+/, "")
      .replace(/^\/+/, "");
  }

  function isRemoteArtPath(relPath) {
    const norm = normalizeRelPath(relPath);
    return (
      norm.startsWith("assets/cards/") ||
      norm.startsWith("assets/portraits/") ||
      norm.startsWith("assets/portraits-wide/")
    );
  }

  function localUrl(relPath) {
    const norm = normalizeRelPath(relPath);
    return norm ? `../${norm}` : "";
  }

  function remoteUrl(relPath) {
    const norm = normalizeRelPath(relPath);
    const base = getEffectiveRemoteBase();
    if (!norm || !isRemoteArtPath(norm) || !base) return "";
    return `${base}/${norm}`;
  }

  function resolveUrl(relPath) {
    const norm = normalizeRelPath(relPath);
    if (!norm) return "";
    if (!isRemoteArtPath(norm)) return localUrl(norm);
    const { mode } = getPrefs();
    if (mode === "remote") {
      return remoteUrl(norm) || localUrl(norm);
    }
    if (mode === "local") {
      return localUrl(norm);
    }
    if (sessionPreferRemote) {
      const rem = remoteUrl(norm);
      if (rem) return rem;
    }
    return localUrl(norm);
  }

  function handleImgLoad(img) {
    if (!img || !img.dataset) return;
    const rel = img.dataset.artRel;
    if (!rel || !isRemoteArtPath(rel)) return;
    if (!img.dataset.artTriedRemote && getPrefs().mode !== "remote" && !sessionPreferRemote) {
      sessionLocalConfirmed = true;
    }
  }

  function handleImgError(img) {
    if (!img || !img.dataset) return false;
    const rel = img.dataset.artRel;
    if (!rel || !isRemoteArtPath(rel)) return false;
    if (getPrefs().mode !== "auto" || img.dataset.artTriedRemote) return false;
    const fallback = remoteUrl(rel);
    if (!fallback || img.src === fallback) return false;
    img.dataset.artTriedRemote = "1";
    img.classList.remove("is-art-broken");
    const wrap = img.closest(
      ".ah-card-thumb-wrap, .gallery-card-frame, .table-thumb-wrap, .inv-art-banner, .taboo-thumb-wrap, .modal-art-stage"
    );
    if (wrap) wrap.classList.remove("has-art-error");
    sessionLocalMisses += 1;
    if (!sessionLocalConfirmed && sessionLocalMisses >= 2) {
      sessionPreferRemote = true;
    }
    img.src = fallback;
    return true;
  }

  function getModeLabel(mode) {
    const m = mode || getPrefs().mode;
    if (m === "remote") return "在线图床";
    if (m === "local") return "仅本地";
    return "自动 (本地优先)";
  }

  function notifyServerLocalArtPack(hasLocalPack) {
    if (hasLocalPack === false && getPrefs().mode === "auto" && !sessionLocalConfirmed) {
      sessionPreferRemote = true;
    }
  }

  root.ArkhamArt = {
    normalizeRelPath,
    isRemoteArtPath,
    getDefaultRemoteBase,
    getEffectiveRemoteBase,
    getPrefs,
    setPrefs,
    resetPrefs,
    localUrl,
    remoteUrl,
    resolveUrl,
    handleImgLoad,
    handleImgError,
    getModeLabel,
    notifyServerLocalArtPack
  };
})(typeof window !== "undefined" ? window : globalThis);
