# Plugins

A plugin adds something to Cojudge from its own GitHub repo: problems and
courses (the default), a local language runtime, or a theme. LeetCode 1000
([`cojudge/leetcode-1000`](https://github.com/cojudge/leetcode-1000))
is the reference problem pack; [`cojudge/basic-50`](https://github.com/cojudge/basic-50)
is a smaller one, and [`cojudge/theme-neon`](https://github.com/cojudge/theme-neon)
is the reference theme.

## Using plugins

```bash
cojudge plugin search [keyword]        # browse the catalog (cojudge/plugins)
cojudge plugin install leetcode-1000   # by catalog id
cojudge plugin install owner/repo      # any GitHub repo (also owner/repo@ref or a github.com URL)
cojudge plugin install ./my-pack       # a local folder (handy while authoring)
cojudge plugin list
cojudge plugin disable <id>            # hide its courses and problems, keep the files
cojudge plugin enable <id>
cojudge plugin upgrade [id]            # re-install from the recorded source
cojudge plugin uninstall <id>
```

The web UI has the same actions on the **Plugins** page (plug icon next to the Playground button): an Installed tab and
an Explore tab that reads the catalog. Changes apply on the next page load,
with no restart.

### Built-in problem sets

Blind 75 and NeetCode 150 ship with Cojudge itself, so there is no pack to
uninstall — but they can be hidden like any pack. On the Plugins page they
appear in the **Installed** list as built-in entries (marked “Built-in”, with
the Blind/NeetCode tile icons) with the same Enabled/Disabled toggle, just no
Upgrade or Uninstall. They count as the oldest installs for the Latest/Oldest
sort (first under Oldest, last under Latest), and the CLI takes the same verbs:

```bash
cojudge plugin list              # also shows the built-in sets and their state
cojudge plugin disable blind75   # hide the Blind 75 tab
cojudge plugin enable blind75    # bring it back
```

Details:

- Disabling hides only the course **tab**. The files stay in `~/cojudge`, and
  the problems remain available through any other set that lists them (most
  Blind 75 problems are also in NeetCode 150), by direct link, and in the CLI.
- The choice is stored in `~/cojudge/.disabled-courses.json`, so it applies
  in the web UI and the CLI alike. Delete the file to show everything again.
- **At least one problem set must stay enabled.** Hiding the last visible set
  is refused in the UI, the API and the CLI — enable another set first.
- If every set is hidden anyway (the state file edited by hand, or the last
  pack uninstalled), the home page shows a "No problem sets enabled" message
  with a button to turn a built-in set back on, plus a link to Plugins.
- Your own courses in `~/cojudge/courses/<id>/` get the same toggle; courses
  shipped by a pack follow the pack's toggle instead.

- GitHub installs download the **latest release** tarball. If the repo has no
  releases, they download the default branch.
- Web installs run in the **background**: the Plugins page shows live
  progress (downloaded MB/%, unpacking, then problems/courses copied) with a
  **Cancel install** button, and the install keeps going if you navigate
  away — come back and the progress is still there. Cancelling (or Ctrl+C
  for the CLI) stops the download/unpack/copy and leaves any previously
  installed version of the pack untouched; only installs one pack at a time.
- **Private repos work.** The installer authenticates with `GH_TOKEN` /
  `GITHUB_TOKEN` if set, else `gh auth token` (so `gh auth login` once is
  enough). This works for the CLI and the web UI: the server process does the
  download. Without auth GitHub reports a private repo as not found, and the
  error says to log in.
- Installed packs live in `~/cojudge/plugins/<id>/` (override with
  `COJUDGE_PLUGINS_DIR`). `install.json` records the source, version and
  enabled state.
- After install, nothing needs the network.
- The catalog URL can be overridden with `COJUDGE_PLUGIN_INDEX` (a URL or a
  local file).

### Offline install (.cojudge)

For a computer without internet: download the plugin's `.cojudge` file on
any machine, carry it over, and install it with **Install from .cojudge file…** on
the Explore tab or `cojudge plugin install <file>.cojudge`.

- A `.cojudge` file is a zip (like `.vsix`). It has its own extension
  because Safari and some other browsers unpack downloaded `.zip` files
  automatically. `.zip` and `.tar.gz` still install, including GitHub's
  "Source code (zip)".
- Problem packs and themes: one file, any OS. The **Offline download ↗**
  link on each Explore card opens the GitHub release for that version.
- Runtimes: one file per platform (`runtime-php-8.4.20-win32-x64.cojudge`),
  with the toolchain inside (`offline/<platform>/<archive>`, sha256-checked
  against the manifest). Pick the `runtime-java` file as well, because Java
  is the grader. In the file picker select both. On the CLI, keep them in
  the same folder. A file for another platform is rejected with the name of
  the right one.
- Build them yourself with
  `cojudge plugin pack <source> [--target <platform>|all] [-o <dir>]`
  (runtimes default to this computer; required runtimes are packed too
  unless `--no-requires`). A bundle records its GitHub source, so
  **Upgrade** works once the computer is online.
- Icons: a plugin may ship `icon.png` at its root (PNG, up to 1 MB).
  Otherwise GitHub installs and `pack` copy the catalog thumbnail in as
  `icon.png`, so the Installed tab shows it without internet.

## Writing a pack

```
cojudge-plugin.json
problems/<slug>/   statement.md, metadata.json, official-tests.json, Marker.java, solution.md
courses/<course-id>/courseinfo.json
theme.json         (theme plugins only: palette + editor theme)
README.md, LICENSE            (optional, copied on install)
```

Problem folders use exactly the format in [`ADD_PROBLEMS.md`](ADD_PROBLEMS.md).
Only the manifest, `theme.json`, `problems/`, `courses/`, README and LICENSE
are installed. Symlinks are rejected.

`cojudge-plugin.json`:

```json
{
  "id": "google-prep",
  "name": "Google Prep",
  "version": "1.0.0",
  "description": "One or two sentences.",
  "homepage": "https://github.com/you/google-prep",
  "minCojudge": "0.10.0"
}
```

`id` uses lowercase letters, digits and dashes, and `version` is semver.
`kind` is optional and defaults to `"problems"`; runtime plugins use
`"runtime"` (section below) and themes use `"theme"` (above).

Problem packs may declare official runtime dependencies, for example
`"requires": [{"id":"runtime-sqlite","source":"cojudge/runtime-sqlite","for":"SQL queries"}]`.
Install fetches missing runtimes; offline pack includes their sibling bundles unless
`--no-requires` is passed. The SQLite manifest ships in `bin/lib/runtime-sqlite/`;
its portable CPython build provides SQLite without the Java grader.

Develop with `cojudge plugin install ./google-prep`. Re-run it after edits,
or edit the installed copy directly. Verify each problem with
`cojudge run` / `cojudge submit`. To publish, push to GitHub, create a
release, and open a PR adding your pack to
[`cojudge/plugins`](https://github.com/cojudge/plugins).

## Runtime plugins (run code without Docker)

A runtime plugin ships no problems. It pins a toolchain build per platform,
which is downloaded, sha256-verified and unpacked into
`~/cojudge/plugins/<id>/runtime/` at install time. While it is enabled, that
language compiles and runs as local processes instead of in Docker (problems,
stdio problems, checkers and the Playground; not the debugger). Disable it to go back to Docker. Supported: `java`, `cpp`, `python`, `php`, `typescript`, `go`, `csharp`, `rust`.

```json
{
  "id": "runtime-java",
  "name": "Java runtime (Temurin 25)",
  "version": "25.0.5",
  "kind": "runtime",
  "language": "java",
  "downloads": {
    "linux-x64": { "url": "https://.../OpenJDK25U-jdk_x64_linux_hotspot_25.0.5.1_2.tar.gz", "sha256": "<hex>", "bin": "jdk-25.0.5.1+2/bin" },
    "win32-x64": { "url": "https://.../OpenJDK25U-jdk_x64_windows_hotspot_25.0.5.1_2.zip", "sha256": "<hex>", "bin": "jdk-25.0.5.1+2/bin" },
    "darwin-arm64": { "url": "https://...", "sha256": "<hex>", "bin": "jdk-25.0.5.1+2/Contents/Home/bin" }
  }
}
```

- Keys are `<process.platform>-<process.arch>`; installing on a platform
  without an entry fails with the list of supported ones.
- `url` must be https; `sha256` is required and checked before unpacking;
  `bin` is the archive-relative folder holding `javac`/`java` (`.` when
  the executable sits at the top of the archive).
- `.tar.gz` unpacks with `tar`; `.zip` with `tar` on Windows (bsdtar) and
  `unzip` elsewhere.
- `requires` lists runtime plugins installed alongside (`{ id, source, for }`).
  `runtime-cpp`, `runtime-python`, `runtime-php`, `runtime-typescript`,
  `runtime-go`, `runtime-csharp` and `runtime-rust` require `runtime-java`: problem Markers, checkers and
  reference solutions are Java, so Java is the *grader* for every language.
  If it is missing, the editor offers "Install grader" (or "Use local
  grader" when it is installed but switched to Docker); the Playground
  never needs it.
- C++ uses Zig (`zig c++`, Clang + libc++, one archive per platform).
  Cojudge adds a `<bits/stdc++.h>` shim to the include path, and install
  runs a one-time warm-up compile (Zig builds libc++, ~30s) into
  `<plugin>/cache`.
- Python uses a portable CPython 3.11 build (python-build-standalone),
  the same minor version as the Docker image.
- PHP uses a standalone PHP 8.4 CLI from static-php-cli (one `php` binary,
  common extensions built in; Docker uses 8.3). The archives are mirrored
  as release assets of `cojudge/runtime-php` so installs don't depend on
  the upstream download server keeping old builds. Host `PHPRC` and
  `PHP_INI_SCAN_DIR` are ignored.
- TypeScript uses Bun (`bun --no-install main.ts`), which strips types
  without checking them, like `tsx` in the Docker image. It comes from
  Oven's npm packages (`@oven/bun-<platform>`, `.tgz`, so no `unzip` is
  needed); x64 gets the `baseline` build (no AVX2 required). Host
  `NODE_OPTIONS`/`NODE_PATH` are ignored, and unknown imports fail instead
  of being fetched.
- Go uses the official toolchain from go.dev (`bin: "go/bin"`; Docker uses
  1.22). Each run writes a `go.mod` with `go 1.22`, so language semantics
  match Docker. Cojudge sets `GOTOOLCHAIN=local` and `GOPROXY=off` (nothing
  is ever downloaded), `GOENV=off`, `CGO_ENABLED=0`, and keeps `GOCACHE` in
  `<plugin>/cache`; host `GOROOT`/`GOFLAGS`/`GOOS`/`GOARCH` are ignored.
  Install runs a one-time warm-up build that compiles the standard library
  packages the runners use.
- C# uses the official .NET 10 SDK from Microsoft (`bin: "."`; Docker uses
  the .NET 8 SDK). Each run writes its own `app.csproj` with
  `<LangVersion>12</LangVersion>`, so the accepted C# matches Docker, and a
  `nuget.config` with no package sources (restore stays offline; the
  targeting packs ship with the SDK). Cojudge sets `DOTNET_ROOT`, turns off
  telemetry, first-run setup, multilevel lookup and the MSBuild/Roslyn build
  servers, and keeps `DOTNET_CLI_HOME`/`NUGET_PACKAGES` in `<plugin>/cache`.
  Install runs a one-time warm-up build (~15s); later builds take ~2s.
- Rust uses a repackaged official toolchain (`rustc` plus `rust-std` merged
  into one sysroot, `bin: "rust/bin"`; Docker uses 1.78), built with
  `--edition 2021 -O` like Docker. No system linker is needed: Linux builds
  static musl binaries linked by the bundled `rust-lld`, Windows uses the
  `windows-gnu` target with its self-contained MinGW objects and `rust-lld`,
  and macOS links through `cojudge-cc`, a wrapper around a bundled Zig.
  Host `RUSTFLAGS`/`RUSTC_WRAPPER`/`RUSTUP_TOOLCHAIN` are ignored.
- Archives may be `.tar.gz`, `.tar.xz` or `.zip`; they are unpacked inside
  the plugins folder so toolchain symlinks stay intact.
- The debugger still needs Docker; in local mode the Debug button is
  disabled with a note.
- When Docker is not detected, the editor links to the language's runtime
  in Explore ("Run without Docker", highlighted) or, if it is installed but
  switched off, offers "Use local runtime".
- Try it from a checkout: `cojudge plugin install ./docs/examples/runtime-java`
  (or `./docs/examples/runtime-cpp`, `runtime-python`, `runtime-php`,
  `runtime-typescript`, `runtime-go`, `runtime-csharp`, `runtime-rust`)
  (Eclipse Temurin JDK 25, ~130 MB download).
- Switch per language with the engine dropdown next to the editor's
  language picker (Local JDK / Docker); it enables/disables the plugin.
- Compatibility: `minCojudge` is enforced from 0.13.0 on. Older versions
  ignore `kind`, so they install a runtime plugin as an empty pack and keep
  using Docker; list runtime plugins in the catalog's `runtimes` array
  (not `plugins`) so older Explore tabs never offer them.
- Local runs are **not sandboxed**: code runs as your user with only the
  time limit enforced. The memory metric is not reported.

## Theme plugins

A theme plugin ships no problems. It carries a `theme.json` that restyles the
app and the code editor, so new themes no longer require an app release. The
built-ins (Light, Dark, Dark (Warm)) stay where they are.

```
cojudge-plugin.json     { "id": "theme-neon", "name": "Neon", "version": "1.0.0", "kind": "theme" }
theme.json              { "base": "dark", "label": "Neon", "variables": {...}, "editor": {...} }
README.md, LICENSE      (optional)
```

```json
{
  "base": "dark",
  "label": "Neon",
  "variables": {
    "--color-bg": "#06070f",
    "--color-primary": "#00f0ff",
    "--hl-keyword": "#ff2bd6"
  },
  "editor": {
    "base": "vs-dark",
    "rules": [{ "token": "keyword", "foreground": "#ff2bd6" }],
    "colors": { "editor.background": "#06070f", "editorCursor.foreground": "#00f0ff" }
  }
}
```

- `base` is `dark` or `light`: the built-in palette the theme layers on top of.
  Anything the theme does not set keeps the base value, including Monaco's
  own defaults.
- `label` is what the theme menu shows (defaults to the plugin name).
- `variables` are CSS custom properties. Only these prefixes are accepted:
  `--color-*`, `--hl-*`, `--scrollbar-*`, `--visual-*` (problem
  visualisations) and `--whiteboard-*` (`--whiteboard-bg` is the canvas).
  Values must be plain colours: `#rgb`/`#rrggbb`/`#rrggbbaa`, `rgb()`/
  `rgba()`/`hsl()`/`hsla()` or a colour keyword (`--visual-shadow` also
  accepts a simple px shadow, e.g. `0 8px 24px rgba(0,0,0,.35)`). Gradients,
  `url()` and anything with `;` or `}` are rejected.
- `editor` is a Monaco theme: `base` (`vs`, `vs-dark`, `hc-black`,
  `hc-light`), `rules` (`token`, `foreground`, `background`, `fontStyle`) and
  `colors` (any Monaco editor colour key). Hex values are fine with or
  without `#` in `rules`; `colors` values need the `#`.
- Nothing in a theme is executable: Cojudge validates the data and generates
  the CSS itself. An invalid or disabled theme is skipped, and a machine that
  lacks the pack falls back to the base palette while keeping the choice
  stored.
- The plugin id is the theme id, so it cannot reuse a built-in one (`light`,
  `dark`, `warm`); prefix it (`theme-neon`) to stay clear.

`cojudge plugin install ./docs/examples/theme-neon` installs a complete
example (the published pack is
[`cojudge/theme-neon`](https://github.com/cojudge/theme-neon)). After
installing, pick it in the theme menu on the home page, in the editor
settings dropdown, or with **Use theme** on the Plugins page. Changes apply
immediately, with no restart.

Theme packs are listed in the catalog's `themes` array (like `runtimes`), so
Explore tabs on older versions never offer them.

## Problem ids and slug conflicts

Different packs can ship the same slug (`two-sum`) without clobbering each
other:

| Problem | Id |
|---|---|
| Core (bundled or created in `~/cojudge`) | `two-sum` |
| Shipped by pack `google-prep` | `google-prep/two-sum` |

- **Courses look in their own pack first, then core.** In
  `google-prep`'s course, a plain `two-sum` means `google-prep/two-sum` if
  the pack ships it, and core's `two-sum` otherwise.
- **Reuse core problems.** If core already has the problem, reference it by
  slug instead of copying it.
- A course can name another pack's problem in full (`leetcode-1000/foo`).
  That problem only shows up when the other pack is installed and enabled.
- Problem URLs are `/problems/<id>`, for example `/problems/google-prep/two-sum`.
- Progress, bookmarks and saved code are keyed by id, so the same slug in two
  packs is tracked separately.
- In the CLI, a bare slug that exists in exactly one pack resolves to it
  (`cojudge run two-sum` → `google-prep/two-sum` if core has none). If several
  packs have it, the CLI lists the full ids to choose from.

**`"unprefixedIds": true`** (manifest) keeps bare ids for a pack's problems.
It exists only for packs moved out of core: LeetCode 1000 uses it so progress
saved before the split still matches. Core always wins a bare-id collision.
Don't use it for new packs.

## Lookup order and editing

For every problem and course, Cojudge reads the first copy it finds:

1. **Your edits** in `~/cojudge`:
   - core and unprefixed problems: `problems/<slug>/`
   - prefixed pack problems: `problems/@<pack-id>/<slug>/`
   - courses: `courses/<course-id>/`
2. **The enabled pack's copy**, from `~/cojudge/plugins/<id>/`.
3. **The bundled copy** shipped with Cojudge.

Edited pack problems show as **Modified**, compared against the pack's copy.
Upgrading a pack never overwrites your edits.

## Known limitations

- Exam mode strips hints and solutions only from core problems.
- Statement images in prefixed packs are untested: the asset route
  (`/api/problems/[slug]/asset/...`) takes the id as a single URL segment.
  Bare-id packs such as LeetCode 1000 are unaffected.
- `minCojudge` is recorded but not yet enforced.
