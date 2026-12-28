/**
 * Cojudge problem-pack plugins. Shared by the CLI (`cojudge plugin ...`) and
 * the SvelteKit server (imported from src/lib/server/plugins.ts), so it must
 * stay dependency-free plain Node ESM.
 *
 * A plugin is a GitHub repo (or local folder) with, at its root:
 *   cojudge-plugin.json            { id, name, version, description?, minCojudge? }
 *   problems/<slug>/...            same layout as the bundled problems/
 *   courses/<course-id>/courseinfo.json
 * Courses may reference problems from the plugin itself or from core by slug.
 * Kinds: "problems" (default), "runtime" (toolchain, no problems) and
 * "theme" (theme.json, colours only).
 *
 * Installed plugins live in `<contentRoot>/plugins/<id>/` (override with
 * COJUDGE_PLUGINS_DIR) next to an `install.json` state file:
 *   { source, version, enabled, installedAt }
 *
 * Install sources: `owner/repo`, `github.com/owner/repo`,
 * `https://github.com/owner/repo[.git]`, optionally `@ref`, or a local path.
 * GitHub installs download the latest release tarball (else the default
 * branch tarball); private repos authenticate with GH_TOKEN / GITHUB_TOKEN,
 * else `gh auth token`. After install nothing needs the network.
 *
 * Lookup precedence: user edits in ~/cojudge > enabled plugins (by id) > bundled.
 */
import { spawn, spawnSync } from "child_process";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import sqliteRuntime from "./runtime-sqlite/cojudge-plugin.json" with { type: "json" };

export const MANIFEST = "cojudge-plugin.json";
export const STATE = "install.json";
export const DEFAULT_INDEX_URL =
  "https://raw.githubusercontent.com/cojudge/plugins/main/index.json";
const GITHUB_API = "https://api.github.com";
const MAX_TARBALL = 256 * 1024 * 1024;

function contentRoot() {
  const override =
    (process.env.COJUDGE_CONTENT_DIR || "").trim() ||
    (process.env.COJUDGE_HOME || "").trim();
  if (override) return path.resolve(override);
  return path.join(os.homedir(), "cojudge");
}

export function getPluginsDir() {
  const override = (process.env.COJUDGE_PLUGINS_DIR || "").trim();
  return override ? path.resolve(override) : path.join(contentRoot(), "plugins");
}

export function validId(id) {
  return typeof id === "string" && /^[a-z0-9][a-z0-9-]{0,63}$/.test(id);
}

export function validateManifest(m) {
  if (!m || typeof m !== "object") throw new Error(`${MANIFEST} must be a JSON object`);
  if (!validId(m.id)) throw new Error(`${MANIFEST}: invalid id (lowercase letters, digits, dashes)`);
  if (typeof m.name !== "string" || !m.name.trim()) throw new Error(`${MANIFEST}: name is required`);
  if (typeof m.version !== "string" || !/^\d+\.\d+\.\d+([-+][\w.]+)?$/.test(m.version)) {
    throw new Error(`${MANIFEST}: version must be semver (e.g. 1.0.0)`);
  }
  const kind = m.kind === undefined ? "problems" : m.kind;
  if (kind !== "problems" && kind !== "runtime" && kind !== "theme") {
    // Most likely a newer plugin than this Cojudge understands.
    throw new Error(`${MANIFEST}: unknown kind "${String(kind)}" (this Cojudge knows "problems", "runtime" and "theme")`);
  }
  const out = {
    id: m.id,
    name: m.name.trim().slice(0, 120),
    version: m.version,
    description: typeof m.description === "string" ? m.description.slice(0, 1000) : "",
    minCojudge: typeof m.minCojudge === "string" ? m.minCojudge : undefined,
    homepage: typeof m.homepage === "string" ? m.homepage : undefined,
    kind,
  };
  if (kind === "runtime") {
    if (typeof m.language !== "string" || !m.language) {
      throw new Error(`${MANIFEST}: runtime plugins need a language`);
    }
    if (!RUNTIME_LANGUAGES.includes(m.language)) {
      // Most likely a newer plugin than this Cojudge understands.
      const name = typeof m.name === "string" && m.name.trim() ? m.name.trim() : m.id;
      throw new Error(
        `${name} needs a newer Cojudge: this version can run ${RUNTIME_LANGUAGES.join(", ")} locally, not ${m.language}. Update Cojudge and try again.`,
      );
    }
    out.language = m.language;
    out.downloads = validateDownloads(m.downloads);
    out.requires = validateRequires(m.requires);
  } else if (kind === "problems" && m.requires !== undefined) {
    out.requires = validateRequires(m.requires);
    for (const req of out.requires) {
      const official = RUNTIME_LANGUAGES.some(lang => req.id === `runtime-${lang === 'sql' ? 'sqlite' : lang}`);
      if (!official || req.source !== `cojudge/${req.id}` || req.id === m.id) {
        throw new Error(`${MANIFEST}: problem packs may require only official Cojudge runtimes`);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Runtime plugins
//
// A runtime plugin ships no problems: its manifest pins a toolchain build per
// platform, which is downloaded (sha256-verified) and unpacked into
// `<plugin>/runtime/` at install time, so code runs locally without Docker:
//   { "kind": "runtime", "language": "java",
//     "downloads": { "<process.platform>-<process.arch>":
//                      { "url": "https://...", "sha256": "<hex>", "bin": "jdk-25/bin" } } }
// `bin` is the archive-relative directory holding the executables.
// ---------------------------------------------------------------------------

export const RUNTIME_LANGUAGES = ["java", "cpp", "python", "php", "typescript", "go", "csharp", "rust", "sql"];
const MAX_RUNTIME_ARCHIVE = 1024 * 1024 * 1024;
export const RUNTIME_DIR = "runtime";

export function platformKey() {
  return `${process.platform}-${process.arch}`;
}

function safeRelPath(p) {
  if (typeof p !== "string" || !p || path.isAbsolute(p) || /^[A-Za-z]:/.test(p)) return false;
  return !p.split(/[\\/]+/).some((seg) => seg === "..");
}

/**
 * Other runtime plugins this one relies on, installed alongside it:
 *   "requires": [{ "id": "runtime-java", "source": "cojudge/runtime-java", "for": "grading" }]
 */
function validateRequires(r) {
  if (r === undefined) return [];
  if (!Array.isArray(r)) throw new Error(`${MANIFEST}: requires must be an array`);
  return r.map((e, i) => {
    if (!e || !validId(e.id) || typeof e.source !== "string") {
      throw new Error(`${MANIFEST}: requires[${i}] needs an id and a source`);
    }
    return { id: e.id, source: e.source, for: typeof e.for === "string" ? e.for.slice(0, 200) : "" };
  });
}

function validateDownloads(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) {
    throw new Error(`${MANIFEST}: runtime plugins need a downloads object`);
  }
  const out = {};
  for (const [key, v] of Object.entries(d)) {
    if (!/^[a-z0-9]+-[a-z0-9]+$/.test(key)) throw new Error(`${MANIFEST}: invalid platform key ${key}`);
    if (!v || typeof v.url !== "string" || !/^https:\/\//.test(v.url)) {
      throw new Error(`${MANIFEST}: downloads.${key}.url must be an https URL`);
    }
    if (typeof v.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(v.sha256)) {
      throw new Error(`${MANIFEST}: downloads.${key}.sha256 must be a hex sha256`);
    }
    if (!safeRelPath(v.bin)) throw new Error(`${MANIFEST}: downloads.${key}.bin must be a relative path`);
    out[key] = { url: v.url, sha256: v.sha256.toLowerCase(), bin: v.bin };
  }
  if (!Object.keys(out).length) throw new Error(`${MANIFEST}: downloads is empty`);
  return out;
}

/**
 * Stream a toolchain archive to `file`, hashing as it goes. Never sends the
 * GitHub token: these URLs point at third-party hosts (or release assets).
 */
async function downloadVerified(url, sha256, file, { signal, onProgress } = {}) {
  const res = await fetch(url, { headers: { "User-Agent": "cojudge-plugin-installer" }, redirect: "follow", signal });
  if (!res.ok || !res.body) throw new Error(`Runtime download failed (HTTP ${res.status})`);
  const total = Number(res.headers?.get("content-length")) || undefined;
  if (total && total > MAX_RUNTIME_ARCHIVE) throw new Error("Runtime archive too large");
  const hash = crypto.createHash("sha256");
  const out = fs.createWriteStream(file);
  const reader = res.body.getReader();
  let received = 0;
  try {
    for (;;) {
      throwIfAborted(signal);
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_RUNTIME_ARCHIVE) throw new Error("Runtime archive too large");
      hash.update(value);
      if (!out.write(value)) await new Promise((r) => out.once("drain", r));
      onProgress?.({ phase: "download", received, total, fraction: total ? received / total : undefined });
    }
  } catch (e) {
    reader.cancel().catch(() => {});
    out.destroy();
    throw e;
  }
  await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
  const got = hash.digest("hex");
  if (got !== sha256) throw new Error(`Runtime checksum mismatch (expected ${sha256}, got ${got})`);
}

/**
 * Unpack an archive: .zip / .cojudge with unzip (tar on Windows, whose bsdtar reads zip),
 * anything else (.tar.gz, .tar.xz) with `tar -xf`, which detects compression.
 */
function extractArchive(file, out, signal, onProgress) {
  const isZip = /\.(zip|cojudge)$/i.test(file);
  // Verbose mode lists each member as it is written (GNU tar/unzip on stdout,
  // bsdtar on stderr), which drives a file counter: a JDK is thousands of
  // files and can take minutes on Windows with Defender scanning each one.
  const [cmd, args] = isZip && process.platform !== "win32"
    ? ["unzip", [file, "-d", out]]
    : ["tar", ["-xvf", file, "-C", out]];
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stderr = "";
    let files = 0;
    let lastEmit = 0;
    const count = (d) => {
      for (let i = 0; i < d.length; i++) if (d[i] === 10) files++;
      const now = Date.now();
      if (now - lastEmit >= 250) {
        lastEmit = now;
        onProgress?.({ phase: "extract", current: files });
      }
    };
    child.stdout.on("data", count);
    child.stderr.on("data", (d) => {
      count(d);
      // Keep only the tail: on bsdtar this stream is mostly the file list.
      stderr = (stderr + d).slice(-4000);
    });
    const onAbort = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", onAbort, { once: true });
    child.on("error", (err) => {
      signal?.removeEventListener("abort", onAbort);
      reject(err);
    });
    child.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      if (signal?.aborted) reject(cancelledError());
      else if (code !== 0) reject(new Error(`Unpacking the runtime failed${stderr.trim() ? `: ${stderr.trim()}` : ""}`));
      else resolve();
    });
  });
}

/**
 * Offline bundles (`cojudge plugin pack`) carry the toolchain archive at
 * `offline/<platform>/<archive file name>`, next to the manifest.
 */
export const OFFLINE_DIR = "offline";

/** Hash a file on disk and compare with the manifest's sha256. */
async function verifyFile(file, sha256, signal) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) {
    throwIfAborted(signal);
    hash.update(chunk);
  }
  const got = hash.digest("hex");
  if (got !== sha256) throw new Error(`Runtime checksum mismatch (expected ${sha256}, got ${got})`);
}

function archiveName(dl) {
  return path.basename(new URL(dl.url).pathname);
}

/**
 * Download (or take from an offline bundle) + unpack this platform's
 * toolchain into `<staged>/runtime/`. `srcRoot` is the unpacked plugin tree.
 */
async function stageRuntime(manifest, staged, { log = () => {}, signal, onProgress, srcRoot } = {}) {
  const key = platformKey();
  const dl = manifest.downloads[key];
  if (!dl) {
    throw new Error(`${manifest.name} has no build for this platform (${key}); available: ${Object.keys(manifest.downloads).join(", ")}`);
  }
  const offlineRoot = srcRoot ? path.join(srcRoot, OFFLINE_DIR) : null;
  const bundled = offlineRoot ? path.join(offlineRoot, key, archiveName(dl)) : null;
  let archive;
  if (bundled && fs.existsSync(bundled) && fs.lstatSync(bundled).isFile()) {
    log(`Using the bundled ${manifest.name} build for ${key}...`);
    onProgress?.({ phase: "verify" });
    await verifyFile(bundled, dl.sha256, signal);
    archive = bundled;
  } else if (offlineRoot && fs.existsSync(offlineRoot)) {
    // An offline bundle for another OS: say so instead of trying the network.
    const has = fs.readdirSync(offlineRoot).filter((d) => manifest.downloads[d]);
    throw new Error(
      `This ${manifest.name} bundle is for ${has.join(", ") || "another platform"}, but this computer is ${key}. Use the ${manifest.id}-${manifest.version}-${key}.cojudge bundle instead.`,
    );
  } else {
    archive = path.join(staged, "..", `runtime-${archiveName(dl)}`);
    log(`Downloading ${manifest.name} for ${key}...`);
    await downloadVerified(dl.url, dl.sha256, archive, { signal, onProgress });
  }
  throwIfAborted(signal);
  const dest = path.join(staged, RUNTIME_DIR);
  fs.mkdirSync(dest, { recursive: true });
  onProgress?.({ phase: "extract" });
  await extractArchive(archive, dest, signal, onProgress);
  if (archive !== bundled) fs.rmSync(archive, { force: true });
  // `bin` may be "." when the archive holds the executable at its top level.
  const root = path.resolve(dest);
  const bin = path.resolve(dest, dl.bin);
  if ((bin !== root && !bin.startsWith(root + path.sep)) || !fs.existsSync(bin)) {
    throw new Error(`Runtime archive has no ${dl.bin} directory`);
  }
  return dl.bin;
}

/**
 * The installed runtime plugin for `language` usable on this platform
 * (enabled or not): { id, name, enabled, bin }, or null. Skips installs whose
 * runtime is missing (e.g. a plugins dir copied from another OS).
 */
export function runtimePlugin(language) {
  let fallback = null;
  for (const p of listInstalled()) {
    if (p.kind !== "runtime" || p.language !== language) continue;
    const state = readJson(path.join(p.dir, STATE)) || {};
    if (state.platform !== platformKey() || !safeRelPath(state.runtimeBin)) continue;
    const bin = path.join(p.dir, RUNTIME_DIR, state.runtimeBin);
    if (!fs.existsSync(bin)) continue;
    const entry = { id: p.id, name: p.name, enabled: p.enabled, bin, dir: p.dir };
    if (p.enabled) return entry;
    fallback = fallback || entry;
  }
  return fallback;
}

/** Bin directory of the enabled runtime plugin for `language`, or null. */
export function runtimeBinDir(language) {
  const p = runtimePlugin(language);
  return p && p.enabled ? p.bin : null;
}

// ---------------------------------------------------------------------------
// Theme plugins
//
// A theme plugin ships no problems: it carries a `theme.json` describing a
// colour palette layered on top of a built-in base, so adding themes never
// means touching the app again:
//   { "base": "dark", "label": "Neon",
//     "variables": { "--color-bg": "#08050f", ... },
//     "editor": { "rules": [{ "token": "keyword", "foreground": "#00f0ff" }],
//                 "colors": { "editor.background": "#08050f" } } }
// `variables` are CSS custom properties Cojudge already reads (allowlisted
// prefixes, plain colour values only), `editor` is a Monaco theme. Nothing in
// a theme is executable: no CSS text, no JS, only validated data.
// ---------------------------------------------------------------------------

export const THEME_FILE = "theme.json";
const MAX_THEME_VARIABLES = 128;
const MAX_THEME_RULES = 256;
const MAX_THEME_COLORS = 256;

/** `--color-bg`, `--hl-keyword`, `--visual-surface`, `--whiteboard-bg`, ... */
const THEME_VAR_RE = /^--(?:color|hl|scrollbar|visual|whiteboard)-[a-z0-9-]{1,40}$/;
/**
 * Plain colour values only. The character class is what keeps a value from
 * closing the declaration or the rule: no `;`, `}`, `{`, quotes or `url()`.
 */
const CSS_COLOR_RE = /^(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([0-9.,%\s/]{3,60}\)|[a-zA-Z]{3,24})$/;
/** `0 8px 24px rgba(0, 0, 0, 0.35)` — the one non-colour value themes may set. */
const CSS_SHADOW_RE = /^(?:0|\d{1,3}px) (?:0|\d{1,3}px) (?:0|\d{1,3}px)(?: (?:0|\d{1,3}px))? (?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([0-9.,%\s/]{3,60}\))$/;
const MONACO_HEX_RE = /^#?([0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?)$/;
const MONACO_BASES = ["vs", "vs-dark", "hc-black", "hc-light"];
/** Ships with the app; a theme pack may not reuse one of these ids. */
const BUILTIN_THEME_IDS = ["light", "dark", "warm"];

function themeColor(value, where) {
  if (typeof value !== "string" || !CSS_COLOR_RE.test(value.trim())) {
    throw new Error(`${THEME_FILE}: ${where} must be a plain colour value`);
  }
  return value.trim();
}

/** A theme variable: a colour, or a simple px shadow for `--visual-shadow`. */
function themeVariableValue(key, value, where) {
  if (key === "--visual-shadow") {
    if (typeof value !== "string" || !CSS_SHADOW_RE.test(value.trim())) {
      throw new Error(`${THEME_FILE}: ${where} must be a shadow like "0 8px 24px rgba(0, 0, 0, 0.35)"`);
    }
    return value.trim();
  }
  return themeColor(value, where);
}

/** `theme.json` → { base, label?, variables, editor: { base, rules, colors } }. */
export function validateTheme(t) {
  if (!t || typeof t !== "object" || Array.isArray(t)) {
    throw new Error(`${THEME_FILE} must be a JSON object`);
  }
  if (t.base !== "dark" && t.base !== "light") {
    throw new Error(`${THEME_FILE}: base must be "dark" or "light"`);
  }
  const out = { base: t.base, label: undefined, variables: {}, editor: { base: t.base === "dark" ? "vs-dark" : "vs", rules: [], colors: {} } };
  if (t.label !== undefined) {
    if (typeof t.label !== "string" || !t.label.trim()) throw new Error(`${THEME_FILE}: label must be a non-empty string`);
    out.label = t.label.trim().slice(0, 60);
  }

  if (t.variables !== undefined) {
    if (!t.variables || typeof t.variables !== "object" || Array.isArray(t.variables)) {
      throw new Error(`${THEME_FILE}: variables must be an object`);
    }
    const entries = Object.entries(t.variables);
    if (entries.length > MAX_THEME_VARIABLES) throw new Error(`${THEME_FILE}: too many variables (max ${MAX_THEME_VARIABLES})`);
    for (const [key, value] of entries) {
      if (!THEME_VAR_RE.test(key)) {
        throw new Error(`${THEME_FILE}: variable ${key} is not a Cojudge theme variable (--color-*, --hl-*, --scrollbar-*, --visual-*, --whiteboard-*)`);
      }
      out.variables[key] = themeVariableValue(key, value, key);
    }
  }

  const editor = t.editor;
  if (editor !== undefined) {
    if (!editor || typeof editor !== "object" || Array.isArray(editor)) {
      throw new Error(`${THEME_FILE}: editor must be an object`);
    }
    if (editor.base !== undefined) {
      if (!MONACO_BASES.includes(editor.base)) {
        throw new Error(`${THEME_FILE}: editor.base must be one of ${MONACO_BASES.join(", ")}`);
      }
      out.editor.base = editor.base;
    }
    if (editor.rules !== undefined) {
      if (!Array.isArray(editor.rules)) throw new Error(`${THEME_FILE}: editor.rules must be an array`);
      if (editor.rules.length > MAX_THEME_RULES) throw new Error(`${THEME_FILE}: too many editor rules (max ${MAX_THEME_RULES})`);
      editor.rules.forEach((rule, i) => {
        if (!rule || typeof rule !== "object" || Array.isArray(rule)) {
          throw new Error(`${THEME_FILE}: editor.rules[${i}] must be an object`);
        }
        const token = rule.token === undefined ? "" : rule.token;
        if (typeof token !== "string" || !/^[A-Za-z0-9_.*-]{0,64}$/.test(token)) {
          throw new Error(`${THEME_FILE}: editor.rules[${i}].token is invalid`);
        }
        const clean = { token };
        for (const field of ["foreground", "background"]) {
          if (rule[field] === undefined) continue;
          const m = typeof rule[field] === "string" && MONACO_HEX_RE.exec(rule[field]);
          if (!m) throw new Error(`${THEME_FILE}: editor.rules[${i}].${field} must be a hex colour`);
          clean[field] = m[1];
        }
        if (rule.fontStyle !== undefined) {
          if (typeof rule.fontStyle !== "string" || !/^(?:(?:italic|bold|underline|strikethrough)\s*){0,4}$/.test(rule.fontStyle)) {
            throw new Error(`${THEME_FILE}: editor.rules[${i}].fontStyle is invalid`);
          }
          clean.fontStyle = rule.fontStyle.trim();
        }
        out.editor.rules.push(clean);
      });
    }
    if (editor.colors !== undefined) {
      if (!editor.colors || typeof editor.colors !== "object" || Array.isArray(editor.colors)) {
        throw new Error(`${THEME_FILE}: editor.colors must be an object`);
      }
      const entries = Object.entries(editor.colors);
      if (entries.length > MAX_THEME_COLORS) throw new Error(`${THEME_FILE}: too many editor colours (max ${MAX_THEME_COLORS})`);
      for (const [key, value] of entries) {
        if (!/^[A-Za-z0-9.]{1,64}$/.test(key)) throw new Error(`${THEME_FILE}: editor.colors key ${key} is invalid`);
        if (typeof value !== "string" || !/^#[0-9a-fA-F]{3,8}$/.test(value)) {
          throw new Error(`${THEME_FILE}: editor.colors.${key} must be a hex colour`);
        }
        out.editor.colors[key] = value;
      }
    }
  }
  return out;
}

/** Read + validate `<plugin>/theme.json`; null when missing or invalid. */
function readTheme(dir) {
  try {
    return validateTheme(readJson(path.join(dir, THEME_FILE)));
  } catch {
    return null;
  }
}

/**
 * Enabled theme plugins, ready for the client: [{ id, name, label, version,
 * base, variables, editor }]. Invalid themes are skipped rather than breaking
 * the app, the same way a broken problem pack cannot stop the server.
 */
export function listThemes() {
  const out = [];
  for (const p of listInstalled()) {
    if (p.kind !== "theme" || !p.enabled) continue;
    const theme = readTheme(p.dir);
    if (!theme) continue;
    out.push({
      id: p.id,
      name: p.name,
      label: theme.label || p.name,
      version: p.version,
      base: theme.base,
      variables: theme.variables,
      editor: theme.editor,
    });
  }
  return out;
}

/**
 * CSS for the selected theme. `data-palette` is on <html> alongside
 * `data-theme`, so the selector stays specific enough to beat the built-in
 * palettes no matter where the style tag lands in the document.
 */
export function themesCss(themes = listThemes()) {
  return themes
    .map((t) => {
      const decls = Object.entries(t.variables).map(([k, v]) => `${k}:${v}`).join(";");
      return decls ? `:root[data-theme][data-palette="${t.id}"]{${decls}}` : "";
    })
    .filter(Boolean)
    .join("\n");
}

/** Out of file handles means "unknown", never "missing": callers must not act on it. */
function throwIfOutOfHandles(error) {
  if (error?.code === "EMFILE" || error?.code === "ENFILE") throw error;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throwIfOutOfHandles(error);
    return null;
  }
}

/** All installed plugins (valid manifest only), sorted by id. */
export function listInstalled() {
  const dir = getPluginsDir();
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    throwIfOutOfHandles(error);
    return [];
  }
  const out = [];
  for (const e of entries) {
    if (!e.isDirectory() || !validId(e.name)) continue;
    const root = path.join(dir, e.name);
    let manifest;
    try {
      manifest = validateManifest(readJson(path.join(root, MANIFEST)));
    } catch (error) {
      throwIfOutOfHandles(error);
      continue;
    }
    if (manifest.id !== e.name) continue;
    const state = readJson(path.join(root, STATE)) || {};
    out.push({
      ...manifest,
      dir: root,
      source: typeof state.source === "string" ? state.source : "",
      enabled: state.enabled !== false,
      installedAt: typeof state.installedAt === "number" ? state.installedAt : 0,
      hasIcon: fs.existsSync(path.join(root, ICON_FILE)),
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

export function getInstalled(id) {
  return listInstalled().find((p) => p.id === id) || null;
}

function writeState(id, patch) {
  const file = path.join(getPluginsDir(), id, STATE);
  const prev = readJson(file) || {};
  fs.writeFileSync(file, JSON.stringify({ ...prev, ...patch }, null, 2) + "\n", "utf8");
}

export function setEnabled(id, enabled) {
  const p = getInstalled(id);
  if (!p) throw new Error(`Plugin '${id}' is not installed`);
  writeState(id, { enabled: !!enabled });
  return { ...p, enabled: !!enabled };
}

export function uninstall(id) {
  if (!validId(id)) throw new Error(`Invalid plugin id: ${id}`);
  const dir = path.join(getPluginsDir(), id);
  if (!fs.existsSync(dir)) throw new Error(`Plugin '${id}' is not installed`);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  return { id };
}

// ---------------------------------------------------------------------------
// Built-in (core) courses
//
// Blind 75, NeetCode 150 and any course the user keeps in
// `<contentRoot>/courses/` ship with / belong to Cojudge itself, so there is
// no plugin `install.json` to flip enabled off. Their on/off state lives in
// `<contentRoot>/.disabled-courses.json` ({ "version": 1, "disabled": [...] })
// next to the other dotfile state (.cojudge-seed.json, .exam-lock). A course
// id listed there is hidden from the course tabs; its files and problems stay
// put (others sets usually list the same problems). Plugin-owned courses are
// governed by the plugin's own enabled flag, never by this list — callers
// filter those out via anyPluginForCourse().
// ---------------------------------------------------------------------------

export const DISABLED_COURSES_FILE = ".disabled-courses.json";
const COURSE_ID_RE = /^[a-z0-9][a-z0-9_-]*$/i;

export function getDisabledCoursesPath() {
  return path.join(contentRoot(), DISABLED_COURSES_FILE);
}

/**
 * Ids of the hidden core courses. A missing or malformed file (hand-edited,
 * truncated) counts as "nothing hidden" rather than breaking course loading.
 */
export function listDisabledCourses() {
  const raw = readJson(getDisabledCoursesPath());
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.disabled) ? raw.disabled : [];
  return [...new Set(list.filter((id) => typeof id === "string" && COURSE_ID_RE.test(id)))].sort();
}

export function isCourseDisabled(id) {
  return listDisabledCourses().includes(id);
}

/**
 * Hide (`enabled=false`) or show (`enabled=true`) a core course. This is the
 * low-level state write shared by the CLI and the web UI; the "keep at least
 * one problem set enabled" guard lives with the callers, which are the ones
 * that can enumerate every visible course.
 */
export function setCourseEnabled(id, enabled) {
  if (typeof id !== "string" || !COURSE_ID_RE.test(id)) throw new Error(`Invalid course id: ${id}`);
  const disabled = new Set(listDisabledCourses());
  if (enabled) disabled.delete(id);
  else disabled.add(id);
  const file = getDisabledCoursesPath();
  if (disabled.size === 0) {
    fs.rmSync(file, { force: true });
  } else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ version: 1, disabled: [...disabled].sort() }, null, 2) + "\n", "utf8");
  }
  return { id, enabled: !!enabled };
}

let cachedVersion;
/**
 * Running Cojudge version from package.json (next to bin/ in a checkout or
 * the packaged app; the server's cwd otherwise), or null when unknown.
 */
export function cojudgeVersion() {
  if (cachedVersion !== undefined) return cachedVersion;
  cachedVersion = null;
  const candidates = [];
  try {
    candidates.push(fileURLToPath(new URL("../../package.json", import.meta.url)));
  } catch {}
  candidates.push(path.join(process.cwd(), "package.json"));
  for (const file of candidates) {
    const pkg = readJson(file);
    if (pkg && pkg.name === "cojudge" && typeof pkg.version === "string") {
      cachedVersion = pkg.version;
      break;
    }
  }
  return cachedVersion;
}

/** Compare dotted numeric versions (prerelease/build suffixes ignored). */
export function compareVersions(a, b) {
  const pa = String(a).split(/[-+]/)[0].split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(/[-+]/)[0].split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** Throw when the manifest needs a newer Cojudge than this one. */
export function assertCompatible(manifest, current = cojudgeVersion()) {
  if (manifest.minCojudge && current && compareVersions(current, manifest.minCojudge) < 0) {
    throw new Error(`${manifest.name} needs Cojudge ${manifest.minCojudge} or newer (this is ${current}). Update Cojudge first.`);
  }
}

/** Plugin bundle / source archive file names install accepts. */
/**
 * Plugin files install accepts. Offline bundles use `.cojudge` (a zip inside,
 * like .vsix): browsers such as Safari unpack downloaded .zip files on their
 * own, which would leave a folder instead of the file to install.
 */
export const BUNDLE_EXT = ".cojudge";
export const ARCHIVE_RE = /\.(cojudge|zip|tar\.gz|tgz)$/i;

/**
 * Parse an install source. Returns {kind:'github', owner, repo, ref},
 * {kind:'local', path} (a folder) or {kind:'archive', path} (a .zip /
 * .tar.gz: an offline bundle or a GitHub "Source code" download).
 */
export function parseSource(src) {
  const s = String(src || "").trim();
  if (!s) throw new Error("Missing plugin source");
  const local = s.startsWith(".") || s.startsWith("/") || s.startsWith("~") || /^[A-Za-z]:[\\/]/.test(s);
  if (local || fs.existsSync(s)) {
    const p = path.resolve(s.startsWith("~") ? path.join(os.homedir(), s.slice(1)) : s);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      if (!ARCHIVE_RE.test(p)) throw new Error(`Unsupported plugin file: ${s} (expected .cojudge, .zip or .tar.gz)`);
      return { kind: "archive", path: p };
    }
    if (local || fs.statSync(p).isDirectory()) return { kind: "local", path: p };
  }
  let rest = s.replace(/^https?:\/\//i, "").replace(/^github\.com\//i, "");
  let ref;
  const at = rest.lastIndexOf("@");
  if (at > 0) {
    ref = rest.slice(at + 1);
    rest = rest.slice(0, at);
  }
  rest = rest.replace(/\.git$/i, "").replace(/\/+$/, "");
  const m = /^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)$/.exec(rest);
  if (!m) throw new Error(`Unsupported plugin source: ${s} (use owner/repo, a GitHub URL, or a local path)`);
  if (ref !== undefined && !/^[A-Za-z0-9._\/-]+$/.test(ref)) throw new Error(`Invalid ref: ${ref}`);
  return { kind: "github", owner: m[1], repo: m[2], ref };
}

export function canonicalSource(parsed) {
  if (parsed.kind === "local" || parsed.kind === "archive") return parsed.path;
  return `${parsed.owner}/${parsed.repo}${parsed.ref ? `@${parsed.ref}` : ""}`;
}

/**
 * Where to look for the GitHub CLI. Desktop apps launched from Finder or the
 * Start menu do not inherit the shell PATH, so `gh` alone misses Homebrew and
 * other common install locations.
 */
function ghCandidates() {
  const list = ["gh"];
  if (process.platform === "win32") {
    for (const base of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs")]) {
      if (base) list.push(path.join(base, "GitHub CLI", "gh.exe"));
    }
    if (process.env.USERPROFILE) list.push(path.join(process.env.USERPROFILE, "scoop", "shims", "gh.exe"));
  } else {
    list.push("/opt/homebrew/bin/gh", "/usr/local/bin/gh", "/home/linuxbrew/.linuxbrew/bin/gh", "/usr/bin/gh", "/snap/bin/gh", path.join(os.homedir(), ".local", "bin", "gh"));
  }
  return list;
}

let cachedToken;
function githubToken() {
  // Only a found token is cached, so `gh auth login` takes effect without
  // restarting the app.
  if (cachedToken) return cachedToken;
  const env = (process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "").trim();
  if (env) return (cachedToken = env);
  for (const gh of ghCandidates()) {
    if (gh !== "gh" && !fs.existsSync(gh)) continue;
    try {
      const r = spawnSync(gh, ["auth", "token"], { encoding: "utf8", timeout: 5000, windowsHide: true });
      if (r.status === 0 && r.stdout.trim()) return (cachedToken = r.stdout.trim());
    } catch {}
  }
  return null;
}

/** Throw an AbortError when `signal` has fired (no-op without a signal). */
function throwIfAborted(signal) {
  if (!signal) return;
  if (typeof signal.throwIfAborted === "function") signal.throwIfAborted();
  else if (signal.aborted) {
    const e = new Error("Install cancelled");
    e.name = "AbortError";
    throw e;
  }
}

function cancelledError() {
  const e = new Error("Install cancelled");
  e.name = "AbortError";
  return e;
}

async function ghFetch(url, { json = true, signal } = {}) {
  const headers = { "User-Agent": "cojudge-plugin-installer", Accept: json ? "application/vnd.github+json" : "*/*" };
  const tok = githubToken();
  if (tok) headers.Authorization = `Bearer ${tok}`;
  return fetch(url, { headers, redirect: "follow", signal });
}

const GITHUB_WEB = "https://github.com";
const GITHUB_CODELOAD = "https://codeload.github.com";

/**
 * Resolve a public repo without the REST API, whose unauthenticated limit
 * (60 requests/hour per IP) is easily used up on shared school, office or
 * mobile IPs (#236). Returns null when the repo is not publicly visible, so
 * the caller falls back to the (authenticated) API.
 */
async function resolvePublicTarball({ owner, repo, ref }, signal) {
  const headers = { "User-Agent": "cojudge-plugin-installer" };
  const codeload = (r) => `${GITHUB_CODELOAD}/${owner}/${repo}/tar.gz/${r.split("/").map(encodeURIComponent).join("/")}`;
  if (ref) {
    const res = await fetch(codeload(ref), { method: "HEAD", headers, redirect: "follow", signal });
    return res.ok ? { url: codeload(ref), label: ref, auth: false } : null;
  }
  // /releases/latest redirects to /releases/tag/<tag>, or to /releases when
  // the repo has no release yet; 404 means private or missing.
  const res = await fetch(`${GITHUB_WEB}/${owner}/${repo}/releases/latest`, { method: "HEAD", headers, redirect: "follow", signal });
  if (!res.ok) return null;
  const m = /\/releases\/tag\/([^/?#]+)$/.exec(new URL(res.url).pathname);
  if (m) {
    const tag = decodeURIComponent(m[1]);
    return { url: codeload(`refs/tags/${tag}`), label: tag, auth: false };
  }
  return { url: codeload("HEAD"), label: "default branch", auth: false };
}

function apiError(res, owner, repo) {
  const remaining = res.headers?.get?.("x-ratelimit-remaining");
  if ((res.status === 403 || res.status === 429) && (remaining === "0" || res.status === 429)) {
    return new Error(
      `GitHub rate limit reached while fetching ${owner}/${repo}. Try again in an hour, or run \`gh auth login\` (or set GH_TOKEN) to raise the limit`,
    );
  }
  return new Error(`GitHub API error ${res.status} for ${owner}/${repo}`);
}

/** Resolve a GitHub source to a tarball URL + label. */
async function resolveGithubTarball({ owner, repo, ref }, signal) {
  try {
    const pub = await resolvePublicTarball({ owner, repo, ref }, signal);
    if (pub) return pub;
  } catch (e) {
    if (e?.name === "AbortError") throw e;
    // Network hiccup on the web path: the API path below reports the error.
  }
  const base = `${GITHUB_API}/repos/${owner}/${repo}`;
  if (ref) return { url: `${base}/tarball/${encodeURIComponent(ref)}`, label: ref, auth: true };
  const rel = await ghFetch(`${base}/releases/latest`, { signal });
  if (rel.ok) {
    const data = await rel.json();
    if (data && data.tarball_url) return { url: data.tarball_url, label: data.tag_name || "latest", auth: true };
  } else if (rel.status !== 404) {
    throw apiError(rel, owner, repo);
  }
  const info = await ghFetch(base, { signal });
  if (!info.ok && info.status !== 404) throw apiError(info, owner, repo);
  if (!info.ok) {
    const hint = info.status === 404 && !githubToken()
      ? ". If it is private, run `gh auth login` or set GH_TOKEN"
      : "";
    throw new Error(`Repository ${owner}/${repo} not found (HTTP ${info.status})${hint}`);
  }
  return { url: `${base}/tarball`, label: "default branch", auth: true };
}

async function downloadTo(url, file, { signal, onProgress, auth = true } = {}) {
  // Public codeload URLs get no token: a stale one would only cause a 401.
  const res = auth
    ? await ghFetch(url, { json: false, signal })
    : await fetch(url, { headers: { "User-Agent": "cojudge-plugin-installer" }, redirect: "follow", signal });
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
  const total = Number(res.headers?.get("content-length")) || undefined;
  if (total && total > MAX_TARBALL) throw new Error("Plugin archive too large");
  if (!res.body?.getReader) {
    throwIfAborted(signal);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_TARBALL) throw new Error("Plugin archive too large");
    fs.writeFileSync(file, buf);
    onProgress?.({ phase: "download", received: buf.length, total, fraction: total ? 1 : undefined });
    return;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  try {
    for (;;) {
      throwIfAborted(signal);
      const { done, value } = await reader.read();
      if (done) break;
      throwIfAborted(signal);
      received += value.byteLength;
      if (received > MAX_TARBALL) throw new Error("Plugin archive too large");
      chunks.push(Buffer.from(value));
      onProgress?.({
        phase: "download",
        received,
        total,
        fraction: total ? received / total : undefined,
      });
    }
  } catch (e) {
    reader.cancel().catch(() => {});
    throw e;
  }
  fs.writeFileSync(file, Buffer.concat(chunks, received));
}

/**
 * Extract a tarball with the system tar, without blocking the event loop
 * (so status polling and cancellation stay responsive). Aborting kills tar.
 * GNU/bsdtar both refuse absolute paths and `..` members by default;
 * symlinks are rejected after extraction by assertPlainTree.
 */
function extractTarball(tgz, out, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn("tar", ["-xzf", tgz, "-C", out], { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    const onAbort = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", onAbort, { once: true });
    const settle = (fn, arg) => {
      signal?.removeEventListener("abort", onAbort);
      fn(arg);
    };
    child.on("error", (err) => settle(reject, err));
    child.on("close", (code) => {
      if (signal?.aborted) settle(reject, cancelledError());
      else if (code !== 0) settle(reject, new Error(`Unpacking the plugin archive failed${stderr.trim() ? `: ${stderr.trim()}` : ""}`));
      else settle(resolve);
    });
  });
}

/** Reject symlinks / special files anywhere in the tree. */
function assertPlainTree(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) throw new Error(`Plugin contains a symlink: ${e.name}`);
    if (e.isDirectory()) assertPlainTree(p);
    else if (!e.isFile()) throw new Error(`Plugin contains a special file: ${e.name}`);
  }
}

/**
 * Copy only manifest, problems/, courses/, README/LICENSE from a plugin tree.
 * Copies one problem/course at a time so progress can be reported per entry
 * and an abort lands between entries (a single entry copies in one go).
 */
async function stagePlugin(srcRoot, destRoot, { signal, onProgress } = {}) {
  fs.mkdirSync(destRoot, { recursive: true });
  for (const name of [MANIFEST, THEME_FILE, ICON_FILE, "README.md", "LICENSE"]) {
    const p = path.join(srcRoot, name);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) fs.copyFileSync(p, path.join(destRoot, name));
  }
  const sections = [];
  for (const name of ["problems", "courses"]) {
    const p = path.join(srcRoot, name);
    if (fs.existsSync(p)) {
      assertPlainTree(p);
      sections.push({ name, from: p, entries: fs.readdirSync(p, { withFileTypes: true }) });
    }
  }
  const total = sections.reduce((n, s) => n + s.entries.length, 0);
  let current = 0;
  onProgress?.({ phase: "stage", current: 0, total, fraction: total ? 0 : undefined });
  for (const s of sections) {
    for (const e of s.entries) {
      throwIfAborted(signal);
      const from = path.join(s.from, e.name);
      const to = path.join(destRoot, s.name, e.name);
      if (e.isDirectory()) await fs.promises.cp(from, to, { recursive: true });
      else if (e.isFile()) fs.copyFileSync(from, to);
      current += 1;
      onProgress?.({ phase: "stage", section: s.name, current, total, fraction: total ? current / total : undefined });
    }
  }
}

/**
 * Install (or upgrade, if already installed) a plugin. Keeps the existing
 * enabled flag on upgrade. Returns the installed entry.
 *
 * Options: `log(message)` for human-readable lines, `onProgress(event)` for
 * structured progress ({phase:'resolve'|'download'|'extract'|'stage'|
 * 'installing'|'done', received?, total?, fraction?, current?, section?}),
 * and `signal` (AbortSignal) to cancel. Cancellation is honoured while
 * resolving, downloading, unpacking and staging; the previously installed
 * copy (if any) is untouched until the final swap, so cancelling before
 * that point leaves the old version in place.
 */
/**
 * Get the plugin tree for a parsed source into reach: a local folder as is,
 * a GitHub repo downloaded and unpacked into `tmp`, an archive file unpacked
 * into `tmp`. Returns the folder holding the manifest.
 */
async function resolveSourceRoot(parsed, tmp, { log = () => {}, signal, onProgress } = {}) {
  throwIfAborted(signal);
  if (parsed.kind === "github" && parsed.owner === "cojudge" && parsed.repo === sqliteRuntime.id && !parsed.ref) {
    const root = path.join(tmp, "sqlite-manifest");
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(root, MANIFEST), JSON.stringify(sqliteRuntime));
    return root;
  }
  if (parsed.kind === "local") {
    if (!fs.existsSync(path.join(parsed.path, MANIFEST))) {
      throw new Error(`No ${MANIFEST} in ${parsed.path}`);
    }
    return parsed.path;
  }
  const out = path.join(tmp, "x");
  fs.mkdirSync(out);
  let what;
  if (parsed.kind === "archive") {
    what = path.basename(parsed.path);
    log(`Unpacking ${what}...`);
    onProgress?.({ phase: "extract" });
    // Same unpacker as toolchains: unzip / tar both refuse `..` and absolute
    // member paths; symlinks are rejected later where content is copied.
    await extractArchive(parsed.path, out, signal, onProgress);
  } else {
    onProgress?.({ phase: "resolve" });
    const { url, label, auth } = await resolveGithubTarball(parsed, signal);
    what = `${parsed.owner}/${parsed.repo}`;
    log(`Downloading ${what} (${label})...`);
    const tgz = path.join(tmp, "plugin.tar.gz");
    await downloadTo(url, tgz, { signal, onProgress, auth });
    throwIfAborted(signal);
    onProgress?.({ phase: "extract" });
    await extractTarball(tgz, out, signal);
  }
  // Bundles keep the manifest at the top; GitHub archives (tarballs and the
  // "Source code (zip)" release download) wrap everything in one folder.
  if (fs.existsSync(path.join(out, MANIFEST))) return out;
  const tops = fs.readdirSync(out);
  if (tops.length !== 1) throw new Error(`Unexpected archive layout in ${what}`);
  const root = path.join(out, tops[0]);
  if (!fs.existsSync(path.join(root, MANIFEST))) {
    throw new Error(`No ${MANIFEST} at the root of ${what}; is this a Cojudge plugin?`);
  }
  return root;
}

export async function install(src, { log = () => {}, signal, onProgress, recordSource } = {}) {
  const parsed = parseSource(src);
  // Stage next to the destination (same filesystem): the final swap is then
  // a rename, not a copy of a several-hundred-MB runtime, and symlinks in
  // toolchains (python/bin/python3 -> python3.11) stay relative. Dot-names
  // are never valid plugin ids, so listInstalled() ignores this folder.
  fs.mkdirSync(getPluginsDir(), { recursive: true });
  const tmp = fs.mkdtempSync(path.join(getPluginsDir(), ".staging-"));
  try {
    const srcRoot = await resolveSourceRoot(parsed, tmp, { log, signal, onProgress });
    throwIfAborted(signal);
    const manifest = validateManifest(readJson(path.join(srcRoot, MANIFEST)));
    assertCompatible(manifest);
    if (manifest.kind === "theme") {
      // Built-in ids are already taken by Light, Dark and Dark (Warm); a pack
      // using one would silently shadow it (and its editor theme).
      if (BUILTIN_THEME_IDS.includes(manifest.id)) {
        throw new Error(`${manifest.id} is a built-in theme id; pick another id for the plugin`);
      }
      const file = path.join(srcRoot, THEME_FILE);
      if (!fs.existsSync(file)) throw new Error(`${manifest.id} is a theme plugin, so it needs ${THEME_FILE} at the root`);
      try {
        validateTheme(readJson(file));
      } catch (e) {
        throw new Error(`${manifest.id}: ${e?.message || e}`);
      }
    }
    const staged = path.join(tmp, "staged");
    await stagePlugin(srcRoot, staged, { signal, onProgress });
    if (!fs.existsSync(path.join(staged, ICON_FILE)) && parsed.kind === "github") {
      await fetchCatalogIcon(manifest.id, path.join(staged, ICON_FILE), signal);
    }
    const runtimeBin = manifest.kind === "runtime"
      ? await stageRuntime(manifest, staged, { log, signal, onProgress, srcRoot })
      : undefined;

    throwIfAborted(signal);
    onProgress?.({ phase: "installing" });
    const pluginsDir = getPluginsDir();
    fs.mkdirSync(pluginsDir, { recursive: true });
    const dest = path.join(pluginsDir, manifest.id);
    const prev = readJson(path.join(dest, STATE));
    fs.rmSync(dest, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    try {
      fs.renameSync(staged, dest);
    } catch {
      // Keep symlinks as-is: by default cpSync rewrites relative links to
      // absolute paths into the staging dir, which is deleted below.
      fs.cpSync(staged, dest, { recursive: true, verbatimSymlinks: true });
    }
    writeState(manifest.id, {
      source: recordSource || bundleSource(srcRoot) || canonicalSource(parsed),
      version: manifest.version,
      enabled: prev ? prev.enabled !== false : true,
      installedAt: Date.now(),
      ...(runtimeBin ? { runtimeBin, platform: platformKey() } : {}),
    });
    if (manifest.kind === "runtime") {
      // Compile-bound warm-up and network-bound requirements overlap. While
      // a requirement installs, its progress is shown; the warm-up's
      // "prepare" label returns if it is still running afterwards.
      let warming = true;
      const warm = warmUpRuntime(manifest.language, dest, { log, signal, onProgress })
        .finally(() => { warming = false; });
      try {
        const reqsDone = await installRequirements(manifest, {
          log,
          signal,
          onProgress,
          bundleDir: parsed.kind === "archive" ? path.dirname(parsed.path) : undefined,
        });
        if (reqsDone && warming) onProgress?.({ phase: "prepare" });
      } finally {
        await warm.catch(() => {});
      }
      await warm;
    } else if (manifest.requires?.length) {
      await installRequirements(manifest, {
        log, signal, onProgress,
        bundleDir: parsed.kind === "archive" ? path.dirname(parsed.path) : undefined,
      });
    }
    const installed = getInstalled(manifest.id);
    onProgress?.({ phase: "done", fraction: 1 });
    return installed;
  } catch (e) {
    if (signal?.aborted || e?.name === "AbortError") throw cancelledError();
    throw e;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Install missing `requires` (e.g. C++ needs the Java grader). A failure here
 * is reported but does not undo the main install: the UI offers the missing
 * piece again where it is needed.
 */
async function installRequirements(manifest, { log, signal, onProgress, bundleDir }) {
  let any = false;
  for (const req of manifest.requires || []) {
    if (getInstalled(req.id)) continue;
    throwIfAborted(signal);
    any = true;
    log(`${manifest.name} also needs ${req.id}${req.for ? ` (${req.for})` : ""}; installing it...`);
    onProgress?.({ phase: "requires", id: req.id });
    // Installed from an offline bundle: prefer the requirement's bundle from
    // the same folder (packed alongside by `cojudge plugin pack`).
    const sibling = bundleDir ? findSiblingBundle(bundleDir, req.id) : null;
    try {
      await install(sibling || req.source, {
        log,
        signal,
        onProgress: (e) => onProgress?.({ ...e, dependency: req.id }),
        recordSource: sibling ? req.source : undefined,
      });
    } catch (e) {
      if (signal?.aborted || e?.name === "AbortError") throw e;
      log(`Warning: could not install ${req.id}: ${e?.message || e}. Install it later with \`cojudge plugin install ${req.source}\`.`);
    }
  }
  return any;
}

// ---------------------------------------------------------------------------
// Offline bundles
//
// `cojudge plugin pack <source>` writes `<id>-<version>.zip` (problem packs,
// themes) or `<id>-<version>-<platform>.zip` per platform (runtimes), with
// the plugin files at the top and, for runtimes, the verified toolchain
// archive under `offline/<platform>/`. `offline/bundle.json` records the
// GitHub source, so an install from a bundle can later be upgraded online.
// Installing a bundle needs no network; required runtimes (the Java grader)
// are picked up from bundles in the same folder.
// ---------------------------------------------------------------------------

const BUNDLE_INFO = "bundle.json";

/**
 * Card image kept inside the plugin (`icon.png` at its root), so installed
 * plugins show it without the catalog or internet. A repo may ship one;
 * otherwise install and pack copy the catalog thumbnail in.
 */
export const ICON_FILE = "icon.png";
const MAX_ICON = 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Best effort: write the catalog thumbnail of `id` to `file` as PNG. Never throws. */
async function fetchCatalogIcon(id, file, signal) {
  try {
    const entry = (await fetchCatalog()).find((e) => e.id === id);
    if (!entry?.thumbnail || !/^https:\/\//.test(entry.thumbnail)) return false;
    const res = await fetch(entry.thumbnail, {
      headers: { "User-Agent": "cojudge-plugin-installer" },
      redirect: "follow",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_ICON || !buf.subarray(0, 8).equals(PNG_MAGIC)) return false;
    fs.writeFileSync(file, buf);
    return true;
  } catch {
    return false;
  }
}

/** GitHub source recorded in an offline bundle, or null. */
function bundleSource(srcRoot) {
  const info = readJson(path.join(srcRoot, OFFLINE_DIR, BUNDLE_INFO));
  if (!info || typeof info.source !== "string") return null;
  try {
    return parseSource(info.source).kind === "github" ? info.source : null;
  } catch {
    return null;
  }
}

/** `<id>-<version>-<this platform>.cojudge` (or `<id>-<version>.cojudge`) in `dir`. */
function findSiblingBundle(dir, id) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return null;
  }
  const key = platformKey();
  const mine = names.filter((n) => n.startsWith(`${id}-`) && ARCHIVE_RE.test(n));
  const hit = mine.find((n) => n.includes(`-${key}.`)) || mine.find((n) => !/-(linux|darwin|win32)-/.test(n));
  return hit ? path.join(dir, hit) : null;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf, crc = 0) {
  crc = ~crc >>> 0;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return ~crc >>> 0;
}

/**
 * Write a zip of `entries` ([{ name, file }], names with `/`). Plain files
 * are deflated; toolchain archives (already compressed) are stored and
 * streamed. No zip64, so each entry and the whole zip must stay under 4 GB.
 * Kept dependency-free: neither `zip` nor bsdtar is on every OS.
 */
async function writeZip(outFile, entries, { signal } = {}) {
  const zlib = await import("zlib");
  const out = fs.createWriteStream(outFile);
  const write = (buf) => new Promise((resolve, reject) => out.write(buf, (e) => (e ? reject(e) : resolve())));
  const central = [];
  let offset = 0;
  try {
    for (const { name, file } of entries) {
      throwIfAborted(signal);
      const nameBuf = Buffer.from(name, "utf8");
      const size = fs.statSync(file).size;
      const store = ARCHIVE_RE.test(name) || /\.tar\.xz$/i.test(name) || size > 64 * 1024 * 1024;
      let data = null;
      let crc = 0;
      let csize = size;
      if (store) {
        for await (const chunk of fs.createReadStream(file)) crc = crc32(chunk, crc);
      } else {
        const raw = fs.readFileSync(file);
        crc = crc32(raw);
        data = zlib.deflateRawSync(raw);
        csize = data.length;
      }
      if (offset + csize > 0xffffffff) throw new Error("Bundle too large (over 4 GB)");
      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50, 0);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(0x0800, 6); // UTF-8 names
      header.writeUInt16LE(store ? 0 : 8, 8);
      header.writeUInt32LE(0x00210000, 10); // 1980-01-01, fixed for reproducible bundles
      header.writeUInt32LE(crc, 14);
      header.writeUInt32LE(csize, 18);
      header.writeUInt32LE(size, 22);
      header.writeUInt16LE(nameBuf.length, 26);
      await write(header);
      await write(nameBuf);
      if (data) await write(data);
      else {
        for await (const chunk of fs.createReadStream(file)) {
          throwIfAborted(signal);
          await write(chunk);
        }
      }
      central.push({ nameBuf, crc, csize, size, store, offset });
      offset += 30 + nameBuf.length + csize;
    }
    const cdStart = offset;
    for (const e of central) {
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014b50, 0);
      h.writeUInt16LE(0x031e, 4); // made by: Unix, so unzip keeps the mode below
      h.writeUInt16LE(20, 6);
      h.writeUInt16LE(0x0800, 8);
      h.writeUInt16LE(e.store ? 0 : 8, 10);
      h.writeUInt32LE(0x00210000, 12);
      h.writeUInt32LE(e.crc, 16);
      h.writeUInt32LE(e.csize, 20);
      h.writeUInt32LE(e.size, 24);
      h.writeUInt16LE(e.nameBuf.length, 28);
      h.writeUInt32LE((0o100644 << 16) >>> 0, 38);
      h.writeUInt32LE(e.offset, 42);
      await write(h);
      await write(e.nameBuf);
      offset += 46 + e.nameBuf.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(central.length, 8);
    end.writeUInt16LE(central.length, 10);
    end.writeUInt32LE(offset - cdStart, 12);
    end.writeUInt32LE(cdStart, 16);
    await write(end);
    await new Promise((resolve, reject) => out.end((e) => (e ? reject(e) : resolve())));
  } catch (e) {
    out.destroy();
    fs.rmSync(outFile, { force: true });
    throw e;
  }
}

/** Plugin files a bundle carries (what stagePlugin would copy). */
function bundleEntries(srcRoot) {
  const entries = [];
  for (const name of [MANIFEST, THEME_FILE, ICON_FILE, "README.md", "LICENSE"]) {
    const p = path.join(srcRoot, name);
    if (fs.existsSync(p) && fs.lstatSync(p).isFile()) entries.push({ name, file: p });
  }
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, e.name);
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(p, r);
      else if (e.isFile()) entries.push({ name: r, file: p });
    }
  };
  for (const name of ["problems", "courses"]) {
    const p = path.join(srcRoot, name);
    if (fs.existsSync(p)) {
      assertPlainTree(p);
      walk(p, name);
    }
  }
  return entries;
}

/**
 * Build offline bundles for a plugin. `targets`: platform keys for runtimes
 * ("all", or e.g. ["win32-x64"]; default: this computer). Required runtimes
 * (the Java grader) are packed alongside unless `withRequires` is false.
 * Returns the written file paths.
 */
export async function pack(src, { outDir = ".", targets, withRequires = true, skipMissing = false, log = () => {}, signal, onProgress } = {}) {
  const parsed = parseSource(src);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cojudge-pack-"));
  const written = [];
  try {
    const srcRoot = await resolveSourceRoot(parsed, tmp, { log, signal, onProgress });
    const manifest = validateManifest(readJson(path.join(srcRoot, MANIFEST)));
    const source = parsed.kind === "github" ? `${parsed.owner}/${parsed.repo}` : bundleSource(srcRoot);
    fs.mkdirSync(outDir, { recursive: true });
    const info = path.join(tmp, BUNDLE_INFO);
    const base = bundleEntries(srcRoot);
    if (!base.some((e) => e.name === ICON_FILE)) {
      const icon = path.join(tmp, ICON_FILE);
      if (await fetchCatalogIcon(manifest.id, icon, signal)) base.splice(1, 0, { name: ICON_FILE, file: icon });
      else log(`No icon for ${manifest.id} in the catalog; the bundle has none`);
    }

    if (manifest.kind !== "runtime") {
      const file = path.join(outDir, `${manifest.id}-${manifest.version}${BUNDLE_EXT}`);
      fs.writeFileSync(info, JSON.stringify({ id: manifest.id, version: manifest.version, ...(source ? { source } : {}) }, null, 2));
      await writeZip(file, [...base, { name: `${OFFLINE_DIR}/${BUNDLE_INFO}`, file: info }], { signal });
      log(`Wrote ${file}`);
      const bundles = [file];
      if (withRequires) {
        for (const req of manifest.requires || []) {
          bundles.push(...await pack(req.source, { outDir, targets, withRequires, skipMissing: true, log, signal, onProgress }));
        }
      }
      return bundles;
    }

    const all = Object.keys(manifest.downloads);
    const keys = !targets || targets.length === 0 ? [platformKey()] : targets.includes("all") ? all : targets;
    for (const key of keys) {
      throwIfAborted(signal);
      const dl = manifest.downloads[key];
      if (!dl) {
        // A requirement (the grader) may support fewer platforms than the runtime needing it.
        if (skipMissing) {
          log(`${manifest.id} has no build for ${key}; skipped`);
          continue;
        }
        throw new Error(`${manifest.id} has no build for ${key}; available: ${all.join(", ")}`);
      }
      const archive = path.join(tmp, `${key}-${archiveName(dl)}`);
      log(`Downloading ${manifest.name} for ${key}...`);
      await downloadVerified(dl.url, dl.sha256, archive, { signal, onProgress });
      fs.writeFileSync(info, JSON.stringify({ id: manifest.id, version: manifest.version, platform: key, ...(source ? { source } : {}) }, null, 2));
      const file = path.join(outDir, `${manifest.id}-${manifest.version}-${key}${BUNDLE_EXT}`);
      await writeZip(file, [
        ...base,
        { name: `${OFFLINE_DIR}/${BUNDLE_INFO}`, file: info },
        { name: `${OFFLINE_DIR}/${key}/${archiveName(dl)}`, file: archive },
      ], { signal });
      fs.rmSync(archive, { force: true });
      log(`Wrote ${file}`);
      written.push(file);
    }
    if (withRequires) {
      for (const req of manifest.requires || []) {
        log(`${manifest.id} needs ${req.id}${req.for ? ` (${req.for})` : ""}; packing it too...`);
        written.push(...(await pack(req.source, { outDir, targets: keys, withRequires, skipMissing: true, log, signal, onProgress })));
      }
    }
    return written;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Environment for running a runtime plugin's tools (shared by warm-up and runs). */
export function runtimeEnv(language, pluginDir, binDir) {
  const env = { ...process.env, PATH: `${binDir}${path.delimiter}${process.env.PATH || ""}` };
  // Keep host toolchain settings out of plugin runs so local results match
  // Docker: JVM option hooks and classpath, extra C/C++ include/library dirs.
  for (const k of [
    "JAVA_TOOL_OPTIONS", "_JAVA_OPTIONS", "JDK_JAVA_OPTIONS", "CLASSPATH",
    "CPATH", "C_INCLUDE_PATH", "CPLUS_INCLUDE_PATH", "LIBRARY_PATH",
  ]) delete env[k];
  if (language === "java") env.JAVA_HOME = path.dirname(binDir);
  if (language === "python") {
    // UTF-8 pipes on every OS (Windows defaults to the ANSI code page) and
    // no __pycache__ litter in workspaces.
    env.PYTHONIOENCODING = "utf-8";
    env.PYTHONUTF8 = "1";
    env.PYTHONDONTWRITEBYTECODE = "1";
    // Ignore the host's ~/.local site-packages (pip install --user).
    env.PYTHONNOUSERSITE = "1";
    delete env.PYTHONHOME;
    delete env.PYTHONPATH;
  }
  if (language === "php") {
    // Only the plugin's php: no host php.ini or extra .ini scan dirs.
    delete env.PHPRC;
    delete env.PHP_INI_SCAN_DIR;
  }
  if (language === "typescript") {
    // Host Node settings must not leak into Bun (it honours NODE_OPTIONS);
    // no telemetry or ANSI colour in captured output. Runs pass --no-install
    // so an unknown import fails instead of fetching from npm.
    delete env.NODE_OPTIONS;
    delete env.NODE_PATH;
    env.BUN_RUNTIME_TRANSPILER_CACHE_PATH = "0";
    env.DO_NOT_TRACK = "1";
    env.NO_COLOR = "1";
  }
  if (language === "cpp") {
    // Zig builds libc++ once into this cache; keep it inside the plugin so
    // uninstalling removes it and runs share it.
    env.ZIG_GLOBAL_CACHE_DIR = path.join(pluginDir, "cache");
    env.ZIG_LOCAL_CACHE_DIR = path.join(pluginDir, "cache");
  }
  if (language === "go") {
    // The plugin's go finds its own GOROOT next to the binary. Ignore the
    // host's Go settings and config file (GOENV=off), never download a
    // toolchain or module (go.mod has no requirements), no cgo (no C
    // compiler needed), and keep the build cache inside the plugin so the
    // install warm-up is reused and uninstalling removes it.
    for (const k of [
      "GOROOT", "GOFLAGS", "GO111MODULE", "GOOS", "GOARCH", "GOEXPERIMENT",
      "GOAMD64", "GOARM64", "GOMODCACHE",
    ]) delete env[k];
    env.GOENV = "off";
    env.GOTOOLCHAIN = "local";
    env.GOPROXY = "off";
    env.GOWORK = "off";
    env.GOTELEMETRY = "off";
    env.CGO_ENABLED = "0";
    env.GOCACHE = path.join(pluginDir, "cache", "go-build");
    env.GOPATH = path.join(pluginDir, "cache", "gopath");
  }
  if (language === "csharp") {
    // The plugin's SDK only: no global/multilevel .NET installs, no
    // telemetry or first-run setup, and no long-lived MSBuild/Roslyn build
    // servers (they would outlive the run and lock the temp workspace on
    // Windows). Per-user SDK state stays inside the plugin. Runs write a
    // nuget.config with no package sources, so restore never goes online.
    for (const k of [
      "DOTNET_INSTALL_DIR", "DOTNET_HOST_PATH", "MSBuildSDKsPath", "MSBUILD_EXE_PATH",
      "MSBuildExtensionsPath", "NUGET_PACKAGES", "DOTNET_ROLL_FORWARD",
    ]) delete env[k];
    env.DOTNET_ROOT = binDir;
    env.DOTNET_CLI_HOME = path.join(pluginDir, "cache", "dotnet-home");
    env.NUGET_PACKAGES = path.join(pluginDir, "cache", "nuget");
    env.DOTNET_MULTILEVEL_LOOKUP = "0";
    env.DOTNET_CLI_TELEMETRY_OPTOUT = "1";
    env.DOTNET_NOLOGO = "1";
    env.DOTNET_SKIP_FIRST_TIME_EXPERIENCE = "1";
    env.DOTNET_GENERATE_ASPNET_CERTIFICATE = "false";
    env.DOTNET_ADD_GLOBAL_TOOLS_TO_PATH = "false";
    env.DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE = "1";
    env.DOTNET_CLI_USE_MSBUILD_SERVER = "0";
    env.MSBUILDDISABLENODEREUSE = "1";
    env.UseSharedCompilation = "false";
  }
  if (language === "rust") {
    // Host rustup/cargo settings must not change how rustc builds. The
    // linker (rust-lld, or Zig on macOS) ships inside the plugin; put its
    // directories on PATH so `-C linker=...` resolves to them.
    for (const k of [
      "RUSTFLAGS", "RUSTC_WRAPPER", "RUSTUP_TOOLCHAIN", "RUSTC", "SDKROOT",
      "CARGO_ENCODED_RUSTFLAGS", "CARGO_BUILD_TARGET", "MACOSX_DEPLOYMENT_TARGET",
    ]) delete env[k];
    const root = path.dirname(binDir);
    const extra = [];
    const rustlib = path.join(root, "lib", "rustlib");
    let triples = [];
    try { triples = fs.readdirSync(rustlib); } catch {}
    for (const t of triples) {
      const dir = path.join(rustlib, t, "bin");
      if (fs.existsSync(path.join(dir, process.platform === "win32" ? "rust-lld.exe" : "rust-lld"))) extra.push(dir);
    }
    if (fs.existsSync(path.join(root, "zig"))) {
      extra.push(path.join(root, "zig"));
      env.ZIG_GLOBAL_CACHE_DIR = path.join(pluginDir, "cache");
      env.ZIG_LOCAL_CACHE_DIR = path.join(pluginDir, "cache");
    }
    if (extra.length) env.PATH = [binDir, ...extra, process.env.PATH || ""].join(path.delimiter);
  }
  return env;
}

/**
 * rustc flags for local runs (runtime-rust), shared by the runners and the
 * install warm-up. No system linker or C toolchain is needed:
 * - Linux: the static musl target (its CRT and libc ship with rust-std),
 *   linked by the bundled rust-lld.
 * - Windows: the windows-gnu host target with its self-contained MinGW
 *   objects, linked by rust-lld.
 * - macOS: `cojudge-cc`, a wrapper around the bundled Zig (`zig cc`), which
 *   carries the macOS system library stubs Xcode would otherwise provide.
 * Edition 2021 and -O match the Docker image.
 */
export function localRustcArgs(src, out, platform = process.platform, arch = process.arch) {
  const base = ["--edition", "2021", "-O", src, "-o", out];
  if (platform === "darwin") return [...base, "-C", "linker=cojudge-cc"];
  const lld = ["-C", "linker=rust-lld", "-C", "linker-flavor=ld.lld"];
  if (platform === "win32") return [...base, ...lld, "-C", "link-self-contained=yes"];
  const cpu = arch === "arm64" ? "aarch64" : "x86_64";
  return [...base, "--target", `${cpu}-unknown-linux-musl`, ...lld];
}

/**
 * Project files for local C# builds (runtime-csharp), written instead of
 * running `dotnet new console`. LangVersion 12 keeps the C# accepted by the
 * Docker image (.NET 8 SDK) on the newer SDK; the empty nuget.config keeps
 * restore offline (the targeting packs ship with the SDK).
 */
export function localCsharpProjectFiles() {
  return {
    "app.csproj": [
      '<Project Sdk="Microsoft.NET.Sdk">',
      "  <PropertyGroup>",
      "    <OutputType>Exe</OutputType>",
      "    <TargetFramework>net10.0</TargetFramework>",
      "    <LangVersion>12</LangVersion>",
      "    <ImplicitUsings>enable</ImplicitUsings>",
      "    <Nullable>enable</Nullable>",
      "    <AssemblyName>app</AssemblyName>",
      "    <InvariantGlobalization>true</InvariantGlobalization>",
      "    <SatelliteResourceLanguages>en</SatelliteResourceLanguages>",
      "    <GenerateDocumentationFile>false</GenerateDocumentationFile>",
      "  </PropertyGroup>",
      "</Project>",
      "",
    ].join("\n"),
    "nuget.config": '<?xml version="1.0" encoding="utf-8"?>\n<configuration>\n  <packageSources>\n    <clear />\n  </packageSources>\n</configuration>\n',
  };
}

/** `dotnet build` arguments for local C# runs: output to `out/`, no build servers. */
export const LOCAL_DOTNET_BUILD_ARGS = [
  "build", "-nologo", "-v", "q", "-clp:NoSummary;ErrorsOnly", "-nodeReuse:false",
  "-p:UseSharedCompilation=false", "-p:GenerateFullPaths=false", "-o", "out",
];

/**
 * Compiler output of a local C# build, cleaned for display: MSBuild prints
 * errors to stdout (twice, plus a summary) and tags each line with its
 * project (` [/tmp/.../app.csproj]`).
 */
export function cleanDotnetBuildOutput(stdout, stderr) {
  const text = `${stdout}\n${stderr}`.replace(/ \[[^\]\n]*\.csproj\]/g, "").trim();
  // Keep just the error lines (not the "Build FAILED" / counts footer).
  const errors = [...new Set(text.split("\n").filter((l) => /: error [A-Z]+\d+:/.test(l)))];
  return errors.length ? errors.join("\n") : text;
}

/**
 * One-time work so the user's first run is not slow, by building a small
 * program now. Zig compiles libc++ on first use (~30s on Linux, several
 * minutes on Windows where it also builds the MinGW CRT and Defender scans
 * every object); Go compiles the standard library packages into GOCACHE;
 * the .NET SDK sets itself up on its first build; Rust checks its linker.
 * Failure or timeout is logged only: the first real compile finishes the job.
 */
const WARMUP_TIMEOUT_MS = 10 * 60 * 1000;

const WARMUPS = {
  cpp: {
    label: "C++ compiler (one-time, may take a few minutes)",
    tool: "zig",
    files: { "main.cpp": "#include <iostream>\n#include <vector>\n#include <string>\nint main(){ std::vector<std::string> v{\"ok\"}; std::cout << v[0] << std::endl; }\n" },
    args: (out) => ["c++", "-std=c++17", "-O2", "-o", out, "main.cpp"],
  },
  go: {
    label: "Go compiler (one-time, may take a minute)",
    tool: "go",
    // The packages the generated problem runners import, plus common picks.
    files: {
      "go.mod": "module warmup\n\ngo 1.22\n",
      "main.go": 'package main\n\nimport (\n\t"bufio"\n\t"container/heap"\n\t"fmt"\n\t"math"\n\t"os"\n\t"sort"\n\t"strconv"\n\t"strings"\n\t"time"\n)\n\nvar _ heap.Interface\n\nfunc main() {\n\tw := bufio.NewWriter(os.Stdout)\n\tdefer w.Flush()\n\ts := []int{2, 1}\n\tsort.Ints(s)\n\tfmt.Fprintln(w, strings.TrimSpace(strconv.Itoa(s[0])), math.MaxInt32, time.Now().IsZero())\n}\n',
    },
    args: (out) => ["build", "-o", out, "."],
  },
  csharp: {
    // The first build sets up the SDK (~15s); later builds take ~2s.
    label: "C# compiler (one-time, may take a minute)",
    tool: "dotnet",
    files: {
      ...localCsharpProjectFiles(),
      "Program.cs": 'var d = new Dictionary<int, string> { { 1, "ok" } };\nvar q = new PriorityQueue<int, int>();\nq.Enqueue(1, 1);\nConsole.WriteLine(d[q.Dequeue()]);\n',
    },
    args: () => LOCAL_DOTNET_BUILD_ARGS,
  },
  rust: {
    // std is prebuilt, so this mainly checks the bundled linker works.
    label: "Rust compiler",
    tool: "rustc",
    files: { "main.rs": 'use std::collections::HashMap;\nfn main() { let mut m = HashMap::new(); m.insert(1, "ok"); println!("{}", m[&1]); }\n' },
    args: (out) => localRustcArgs("main.rs", out),
  },
};

async function warmUpRuntime(language, dir, { log, signal, onProgress }) {
  const spec = WARMUPS[language];
  if (!spec) return;
  const state = readJson(path.join(dir, STATE)) || {};
  const bin = path.join(dir, RUNTIME_DIR, state.runtimeBin || "");
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "cojudge-warmup-"));
  log(`Preparing the ${spec.label}...`);
  onProgress?.({ phase: "prepare" });
  try {
    for (const [name, content] of Object.entries(spec.files)) fs.writeFileSync(path.join(work, name), content);
    const exe = path.join(bin, process.platform === "win32" ? `${spec.tool}.exe` : spec.tool);
    const out = process.platform === "win32" ? "main.exe" : "main";
    await new Promise((resolve, reject) => {
      const child = spawn(exe, spec.args(out), {
        cwd: work, env: runtimeEnv(language, dir, bin), stdio: ["ignore", "ignore", "pipe"], windowsHide: true,
      });
      let stderr = "";
      child.stderr.on("data", (d) => (stderr += d));
      const onAbort = () => child.kill("SIGTERM");
      signal?.addEventListener("abort", onAbort, { once: true });
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); }, WARMUP_TIMEOUT_MS);
      child.on("error", (err) => { clearTimeout(timer); reject(err); });
      child.on("close", (code) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        if (signal?.aborted) reject(cancelledError());
        else if (timedOut) reject(new Error(`timed out after ${WARMUP_TIMEOUT_MS / 60000} minutes`));
        else if (code !== 0) reject(new Error(stderr.trim() || `exit ${code}`));
        else resolve();
      });
    });
  } catch (e) {
    if (signal?.aborted || e?.name === "AbortError") throw e;
    log(`Warning: compiler warm-up failed (the first run will be slower): ${e?.message || e}`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/** Re-install from the recorded source. Options: same as install(). */
export async function upgrade(id, opts) {
  const p = getInstalled(id);
  if (!p) throw new Error(`Plugin '${id}' is not installed`);
  if (!p.source) throw new Error(`Plugin '${id}' has no recorded source`);
  return install(p.source, opts);
}

/** Catalog thumbnails are plain https URLs the browser loads itself. */
const THUMBNAIL_RE = /^https?:\/\/[^\s"'<>]{1,400}$/;

/** Fetch the plugin catalog. Entries: {id, name, description, source, version, thumbnail}. */
export async function fetchCatalog() {
  const url = (process.env.COJUDGE_PLUGIN_INDEX || "").trim() || DEFAULT_INDEX_URL;
  let data;
  if (/^https?:\/\//.test(url)) {
    const res = await fetch(url, { headers: { "User-Agent": "cojudge-plugin-installer" } });
    if (!res.ok) throw new Error(`Could not fetch plugin index (HTTP ${res.status})`);
    data = await res.json();
  } else {
    data = readJson(path.resolve(url));
    if (!data) throw new Error(`Could not read plugin index ${url}`);
  }
  const list = Array.isArray(data) ? data : Array.isArray(data && data.plugins) ? data.plugins : [];
  // Runtime and theme plugins live in separate arrays older versions do not
  // read (they would install them as empty packs and keep using Docker/built-in
  // themes).
  if (data && Array.isArray(data.runtimes)) list.push(...data.runtimes.map((e) => ({ ...e, kind: "runtime" })));
  if (url === DEFAULT_INDEX_URL && !list.some(entry => entry?.id === sqliteRuntime.id)) {
    list.push({ ...sqliteRuntime, source: "cojudge/runtime-sqlite" });
  }
  if (data && Array.isArray(data.themes)) list.push(...data.themes.map((e) => ({ ...e, kind: "theme" })));
  const out = [];
  for (const e of list) {
    if (!e || !validId(e.id) || typeof e.source !== "string") continue;
    out.push({
      id: e.id,
      name: typeof e.name === "string" ? e.name : e.id,
      description: typeof e.description === "string" ? e.description : "",
      source: e.source,
      version: typeof e.version === "string" ? e.version : "",
      problems: typeof e.problems === "number" ? e.problems : undefined,
      kind: e.kind === "runtime" ? "runtime" : e.kind === "theme" ? "theme" : "problems",
      // Optional card image. Anything that is not a plain http(s) URL is
      // dropped rather than passed through to the page.
      thumbnail:
        typeof e.thumbnail === "string" && THUMBNAIL_RE.test(e.thumbnail.trim())
          ? e.thumbnail.trim()
          : undefined,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Problem ids
//
// Core problems (bundled or user-created) have bare ids: `two-sum`.
// Plugin problems are owned by their pack: `<plugin-id>/<slug>`, so two packs
// can both ship `two-sum` without clobbering each other. Packs migrated out of
// core (LeetCode 1000) set `"unprefixedIds": true` so their problems keep the
// bare ids existing progress / bookmarks / saved code are keyed by; core
// always wins a bare-id collision.
//
// User edits of a prefixed plugin problem live in
// `<contentRoot>/problems/@<plugin-id>/<slug>/` (the `@` keeps them apart
// from core slugs); edits of unprefixed ones in `problems/<slug>/` as before.
// ---------------------------------------------------------------------------

const SLUG_RE = /^[a-z0-9][a-z0-9_-]*$/i;

export function isValidSlug(s) {
  return typeof s === "string" && SLUG_RE.test(s);
}

/** Split an id into {pluginId|null, slug}, or null if malformed. */
export function parseProblemId(id) {
  if (typeof id !== "string") return null;
  const parts = id.split("/");
  if (parts.length === 1) return isValidSlug(id) ? { pluginId: null, slug: id } : null;
  if (parts.length === 2 && validId(parts[0]) && isValidSlug(parts[1])) {
    return { pluginId: parts[0], slug: parts[1] };
  }
  return null;
}

/** Enabled plugins with their content dirs and id mode, in precedence order. */
export function enabledPlugins() {
  return listInstalled()
    .filter((p) => p.enabled)
    .map((p) => {
      const raw = readJson(path.join(p.dir, MANIFEST)) || {};
      return {
        id: p.id,
        problems: path.join(p.dir, "problems"),
        courses: path.join(p.dir, "courses"),
        unprefixed: raw.unprefixedIds === true,
      };
    });
}

function subdirs(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && isValidSlug(e.name))
      .map((e) => e.name);
  } catch (error) {
    throwIfOutOfHandles(error);
    return [];
  }
}

/**
 * Candidate dirs for a problem id, most-preferred first: [user override,
 * ...base copies]. `base` (the last entry that exists) is what a user copy is
 * compared against for Modified badges. Returns null for malformed ids or
 * ids of plugins that are not installed+enabled.
 */
export function problemDirCandidates(id, { userProblemsDir, bundledProblemsDir, plugins = enabledPlugins() }) {
  const parsed = parseProblemId(id);
  if (!parsed) return null;
  if (parsed.pluginId) {
    const p = plugins.find((x) => x.id === parsed.pluginId);
    if (!p) return null;
    if (p.unprefixed) return null; // its problems are addressed by bare id
    return {
      user: path.join(userProblemsDir, `@${p.id}`, parsed.slug),
      bases: [path.join(p.problems, parsed.slug)],
    };
  }
  return {
    user: path.join(userProblemsDir, parsed.slug),
    bases: [
      path.join(bundledProblemsDir, parsed.slug),
      ...plugins.filter((p) => p.unprefixed).map((p) => path.join(p.problems, parsed.slug)),
    ],
  };
}

/** Every problem id visible: core + unprefixed plugin slugs + `<plugin>/<slug>`. */
export function listProblemIds({ userProblemsDir, bundledProblemsDir, plugins = enabledPlugins() }) {
  const ids = new Set([...subdirs(userProblemsDir), ...subdirs(bundledProblemsDir)]);
  for (const p of plugins) {
    for (const slug of subdirs(p.problems)) ids.add(p.unprefixed ? slug : `${p.id}/${slug}`);
  }
  return [...ids].sort();
}

/** All ids whose slug part equals `slug` (for CLI convenience lookups). */
export function findProblemIdsBySlug(slug, opts) {
  return listProblemIds(opts).filter((id) => id === slug || id.endsWith(`/${slug}`));
}

/**
 * Qualify a plugin course's problem references: a bare entry resolves to the
 * pack's own problem first, then core. Entries already containing `/` and
 * entries of unprefixed packs are kept as-is.
 */
export function qualifyCourseEntry(entry, plugin) {
  if (!plugin || plugin.unprefixed || entry.includes("/")) return entry;
  return fs.existsSync(path.join(plugin.problems, entry)) ? `${plugin.id}/${entry}` : entry;
}

/** The enabled plugin that ships course `courseId`, if any. */
export function pluginForCourse(courseId, plugins = enabledPlugins()) {
  return plugins.find((p) => fs.existsSync(path.join(p.courses, courseId, "courseinfo.json"))) || null;
}

/**
 * The plugin that ships course `courseId`, whether enabled or not. Used to
 * tell plugin-owned courses (toggled with their pack) apart from core ones.
 */
export function anyPluginForCourse(courseId) {
  const installed = listInstalled().map((p) => ({ id: p.id, courses: path.join(p.dir, "courses") }));
  return pluginForCourse(courseId, installed);
}
