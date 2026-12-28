import {
  fetchCatalog,
  getPluginsDir,
  install,
  listInstalled,
  pack,
  setCourseEnabled,
  setEnabled,
  uninstall,
  upgrade,
} from "../plugins.js";
import { listCoreCoursesSync, listCourseIdsSync } from "../contentPaths.js";

const USAGE = `Usage:
  cojudge plugin list                 List installed plugins
  cojudge plugin search [keyword]     Browse the plugin catalog
  cojudge plugin install <source>     Install from owner/repo[@ref], a GitHub URL, a catalog id, a local path,
                                      a .cojudge offline bundle, or a .zip/.tar.gz (e.g. GitHub "Source code")
  cojudge plugin pack <source> [--target <platform>|all] [-o <dir>] [--no-requires]
                                      Write offline bundles (.cojudge) to install on a computer without internet.
                                      Runtimes get one zip per platform (default: this one), e.g. win32-x64
  cojudge plugin uninstall <id>       Remove a plugin
  cojudge plugin enable <id>          Enable a plugin, or a built-in problem set (e.g. blind75)
  cojudge plugin disable <id>         Disable a plugin, or hide a built-in problem set's tab (keeps files)
  cojudge plugin upgrade [id]         Re-install from source (all plugins if no id)`;

function printInstalled() {
  const list = listInstalled();
  console.log(`Plugins: ${getPluginsDir()}`);
  if (list.length === 0) {
    console.log("  (none installed) — try: cojudge plugin search");
  }
  for (const p of list) {
    const state = p.enabled ? "enabled " : "disabled";
    console.log(`  [${state}] ${p.id}@${p.version}  ${p.name}${p.source ? `  (${p.source})` : ""}`);
  }
  // Built-in problem sets (Blind 75, NeetCode 150, your own courses) ride
  // along: same enable/disable verbs, no install/uninstall.
  const core = listCoreCoursesSync();
  if (core.length > 0) {
    console.log("Built-in problem sets:");
    for (const c of core) {
      const state = c.enabled ? "enabled " : "disabled";
      console.log(`  [${state}] ${c.id}  ${c.title} (${c.problems} problems)`);
    }
  }
}

/** A bare id (no slash, not a path) is looked up in the catalog. */
async function resolveInstallSource(src) {
  if (src === "runtime-sqlite") return "cojudge/runtime-sqlite";
  if (/^[a-z0-9][a-z0-9-]*$/.test(src)) {
    const hit = (await fetchCatalog()).find((e) => e.id === src);
    if (!hit) throw new Error(`No plugin '${src}' in the catalog`);
    return hit.source;
  }
  return src;
}

function restartHint() {
  console.log("Refresh the browser to see the change (no restart needed).");
}

function fmtMB(n) {
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** One-line progress reporter for TTYs (silent otherwise; `log` still prints). */
function progressReporter() {
  return (p) => {
    if (!process.stdout.isTTY) return;
    let line;
    switch (p.phase) {
      case "resolve":
        line = "Looking up latest release…";
        break;
      case "download":
        line = p.total
          ? `Downloading… ${Math.round((p.fraction ?? 0) * 100)}% (${fmtMB(p.received ?? 0)} of ${fmtMB(p.total)})`
          : p.received
            ? `Downloading… ${fmtMB(p.received)}`
            : "Downloading…";
        break;
      case "verify":
        line = "Checking bundled runtime…";
        break;
      case "extract":
        line = p.current ? `Unpacking archive… ${p.current} files` : "Unpacking archive…";
        break;
      case "stage":
        line = `Installing ${p.section === "courses" ? "courses" : "problems"}…${p.total ? ` ${p.current ?? 0} of ${p.total}` : ""}`;
        break;
      case "installing":
        line = "Finishing…";
        break;
      default:
        return;
    }
    process.stdout.write(`\r\x1b[K${line}`);
  };
}

/** Run an install/upgrade with Ctrl+C cancellation and TTY progress. */
async function withProgress(work) {
  const controller = new AbortController();
  const onSigint = () => controller.abort();
  process.once("SIGINT", onSigint);
  try {
    return await work({ signal: controller.signal, onProgress: progressReporter() });
  } finally {
    process.removeListener("SIGINT", onSigint);
    if (process.stdout.isTTY) process.stdout.write("\r\x1b[K");
  }
}

export async function handlePlugin(args) {
  const [sub, arg] = [args[1], args[2]];
  try {
    switch (sub) {
      case undefined:
      case "list":
      case "ls":
        printInstalled();
        return;
      case "search": {
        const kw = (arg || "").toLowerCase();
        const installed = new Map(listInstalled().map((p) => [p.id, p]));
        const hits = (await fetchCatalog()).filter(
          (e) => !kw || `${e.id} ${e.name} ${e.description}`.toLowerCase().includes(kw),
        );
        if (hits.length === 0) console.log("No plugins found.");
        for (const e of hits) {
          const mine = installed.get(e.id);
          const tag = mine ? ` [installed ${mine.version}${mine.enabled ? "" : ", disabled"}]` : "";
          console.log(`  ${e.id}${e.version ? `@${e.version}` : ""}${tag}\n      ${e.name} — ${e.description}\n      source: ${e.source}`);
        }
        return;
      }
      case "install":
      case "add": {
        if (!arg) throw new Error("Specify a source, e.g. cojudge plugin install cojudge/leetcode-1000");
        const source = await resolveInstallSource(arg);
        const p = await withProgress((opts) => install(source, { log: console.log, ...opts }));
        console.log(`Installed ${p.id}@${p.version} (${p.enabled ? "enabled" : "disabled"}).`);
        if (p.kind === "theme") console.log(`Choose ${p.name} in the Theme menu (or on the Plugins page) to use it.`);
        restartHint();
        return;
      }
      case "pack": {
        if (!arg) throw new Error("Specify a source, e.g. cojudge plugin pack runtime-java --target win32-x64");
        const source = await resolveInstallSource(arg);
        const flags = args.slice(3);
        const targets = [];
        let outDir = ".";
        let withRequires = true;
        for (let i = 0; i < flags.length; i++) {
          const f = flags[i];
          if (f === "--target" || f === "-t") targets.push(...String(flags[++i] || "").split(",").filter(Boolean));
          else if (f.startsWith("--target=")) targets.push(...f.slice(9).split(",").filter(Boolean));
          else if (f === "-o" || f === "--out") outDir = flags[++i] || ".";
          else if (f === "--no-requires") withRequires = false;
          else throw new Error(`Unknown option ${f}`);
        }
        const files = await withProgress((opts) => pack(source, { log: console.log, targets, outDir, withRequires, ...opts }));
        console.log(`Done. Copy ${files.length === 1 ? "this file" : "these files"} to the other computer and run \`cojudge plugin install <file>.cojudge\` (or Plugins → Explore → Install from .cojudge file…).`);
        return;
      }
      case "uninstall":
      case "remove":
      case "rm":
        if (!arg) throw new Error("Specify a plugin id");
        uninstall(arg);
        console.log(`Uninstalled ${arg}.`);
        restartHint();
        return;
      case "enable":
      case "disable": {
        if (!arg) throw new Error("Specify a plugin id");
        const isCore = listCoreCoursesSync().some((c) => c.id === arg);
        if (!isCore) {
          setEnabled(arg, sub === "enable");
        } else {
          // Same guard as the web UI: the last visible problem set stays on.
          if (sub === "disable" && listCourseIdsSync().includes(arg) && listCourseIdsSync().length <= 1) {
            throw new Error(`Cannot disable ${arg}: it is the only problem set left. Enable another problem set first.`);
          }
          setCourseEnabled(arg, sub === "enable");
        }
        console.log(`${sub === "enable" ? "Enabled" : "Disabled"} ${arg}.`);
        restartHint();
        return;
      }
      case "upgrade":
      case "update": {
        const ids = arg ? [arg] : listInstalled().map((p) => p.id);
        for (const id of ids) {
          const p = await withProgress((opts) => upgrade(id, { log: console.log, ...opts }));
          console.log(`Upgraded ${p.id} to ${p.version}.`);
        }
        return;
      }
      default:
        console.log(USAGE);
        if (sub !== "help" && sub !== "-h" && sub !== "--help") process.exitCode = 1;
    }
  } catch (e) {
    console.error(`Error: ${e.message}`);
    process.exitCode = 1;
  }
}
