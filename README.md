<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="src-tauri/icons/Square71x71Logo-white.png">
    <img src="src-tauri/icons/Square71x71Logo.png" alt="Cojudge" width="71">
  </picture>
</p>

<h1 align="center">Cojudge</h1>

<p align="center"><b>151 built-in problems · installable problem packs · 8 languages · offline</b></p>

<p align="center">Practice coding interviews with a local judge. No AI assistant, no discussion forum, no internet. Just you, the problem and the judge.</p>

<p align="center">
  <a href="https://github.com/cojudge/cojudge/actions/workflows/test.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/cojudge/cojudge/test.yml?branch=main&label=CI&style=flat-square"></a>
  <a href="https://github.com/cojudge/cojudge/releases"><img alt="GitHub Release" src="https://img.shields.io/github/v/release/cojudge/cojudge?include_prereleases&style=flat-square"></a>
  <a href="https://opensource.org/licenses/MIT"><img alt="License: MIT" src="https://img.shields.io/github/license/cojudge/cojudge?style=flat-square"></a>
  <a href="https://github.com/cojudge/cojudge"><img alt="GitHub Stars" src="https://img.shields.io/github/stars/cojudge/cojudge?style=flat-square"></a>
</p>


<p align="center">
  <img src="screenshots/ide.gif" alt="Cojudge editor and visualizer demo" width="900">
</p>

<p align="center"><a href="https://cojudge.cloud"><b>Try the demo at cojudge.cloud</b></a> · <a href="#install">Install</a> · <a href="#features">Features</a> · <a href="#highlights">Highlights</a></p>

## Why Cojudge

- **Honest practice.** Nothing to reach for when a problem gets hard: no AI, no hints tab, no solutions forum (until you open the reference solution yourself).
- **Works anywhere.** On a plane, on a train, on a locked-down network, or with Wi-Fi off on purpose. Everything runs on your machine.
- **A real judge.** 151 built-in problems (plus more from [problem packs](https://github.com/cojudge/plugins)) with sample tests, hidden tests and reference solutions, judged in Docker sandboxes or, for Java, C++ and Python, with optional local runtimes that need no Docker, plus a step debugger and a visualizer. All problems are tested for all programming languages we support
- **Free and open source.** MIT-licensed. Your code and progress stay local.


## Features

<table>
<tr>
<td width="40%" valign="middle">
<h3>Problem view</h3>
Statement, examples and hints on the left; an editor for 8 languages on the right. Run the sample tests or submit against the hidden ones, judged on your machine in a Docker sandbox or with a local runtime.
</td>
<td width="60%">
<img src="screenshots/problem.png" alt="Problem view" width="100%" />
</td>
</tr>
<tr>
<td width="40%" valign="middle">
<h3>Debugger</h3>
Step through your solution line by line in any of the 8 languages, with a data-structure visualizer.
</td>
<td width="60%">
<img src="screenshots/debugger.png" alt="Debugger" width="100%" />
</td>
</tr>
<tr>
<td width="40%" valign="middle">
<h3>CLI</h3>
Prefer your own editor? <code>cojudge init</code> writes the starter code; <code>cojudge run</code> and <code>cojudge submit</code> judge it from the terminal.
</td>
<td width="60%">
<img src="screenshots/cli.png" alt="cojudge CLI" width="100%" />
</td>
</tr>
<tr>
<td width="40%" valign="middle">
<h3>Progress tracker</h3>
Courses grouped by pattern, with solved counts per category, bookmarks and search across problem titles and statements.
</td>
<td width="60%">
<img src="screenshots/progresstracker.png" alt="Progress tracker" width="100%" />
</td>
</tr>
<tr>
<td width="40%" valign="middle">
<h3>Problem packs (plugins)</h3>
Add problems and courses from any GitHub repo, public or private: <code>cojudge plugin install leetcode-1000</code>, or one click on the Plugins page. Enable, disable, upgrade or remove packs at any time; installed packs work offline. <a href="https://github.com/cojudge/plugins#create-your-own-problem-set">Create your own</a>
</td>
<td width="60%">
<img src="screenshots/plugins.jpg" alt="Plugins page" width="100%" />
</td>
</tr>
</table>


## Install

macOS / Linux
```sh
curl -fsSL https://raw.githubusercontent.com/cojudge/cojudge/main/install-desktop.sh | sh
```

Windows (PowerShell)
```powershell
irm https://raw.githubusercontent.com/cojudge/cojudge/main/install-desktop.ps1 | iex
```

To judge code you need either [Docker](https://docs.docker.com/get-docker/) running, or **no Docker at all** for Java, C++ and Python: install their [local runtimes](#local-runtimes-no-docker) from the in-app Plugins page (Explore). Browsing problems works without either. More options (CLI-only, from source, containerized) are in [Quickstart](#quickstart).

## Highlights

- **151 built-in problems** in two courses (Blind 75, NeetCode 150), each with sample tests, hidden tests and a reference solution
- **Problem packs (plugins)**: add more problems and courses from any GitHub repo, public or private, with `cojudge plugin` or the in-app Plugins page. Official packs: [Basic 50](https://github.com/cojudge/basic-50) for beginners, [NeetCode 250](https://github.com/cojudge/neetcode-250) the 950-problem [LeetCode 1000](https://github.com/cojudge/leetcode-1000), and the [CSES Problem Set](https://github.com/cojudge/cses) (394 stdin/stdout problems). Installed packs work offline. [Browse packs or create your own](https://github.com/cojudge/plugins)
- **8 languages for every problem**: Java, C++, Python, TypeScript, Rust, C#, Go and PHP
- **Debugger** for all 8 languages, plus a data-structure visualizer
- **Custom test cases**: add your own inputs and compare the expected output with yours
- **Dynamic judging**: each problem can use custom `isCorrect(output)` logic, so any valid answer passes, not just one exact string
- **Docker sandboxes**: consistent, isolated runs on every machine
- **No Docker? Local runtimes** for Java, C++ and Python: one-click plugins that download a pinned JDK, C++ compiler or Python and judge without Docker ([details](#local-runtimes-no-docker))
- **Desktop app and CLI**: native app for macOS, Windows and Linux, plus `cojudge init / run / submit` from your own editor
- **Code playground**: run snippets in any of the 8 languages without a problem
- **Progress tracking** and browser-like tabs for your solutions, stored locally
- **Optional cloud sync** through Google sign-in; local storage stays the source of truth offline
- **Extensible**: add problems by dropping folders into `~/cojudge/problems/`, or publish your own pack as a GitHub repo

*Cojudge is a practice judge with a curated set of tests, not a replacement for a full online judge. Practice offline, then run a full submission online when you're ready.*

## Requirements

- Node.js (v18+) and npm for CLI or source installs; desktop releases bundle Node.js
- To judge code, either Docker (installed and running) or the [local runtimes](#local-runtimes-no-docker) for Java, C++ and Python (no Docker needed)

## Quickstart

### 1. Installation

#### Desktop app
Desktop builds bundle Node.js. Running, submitting and debugging code need Docker, except Java, C++ and Python with [local runtimes](#local-runtimes-no-docker) (the debugger still needs Docker). After installing the app, open the homepage menu and choose **CLI** to put `cojudge` on your PATH (no separate Node.js install).

- **macOS / Linux** (recommended, no Gatekeeper `xattr` needed):
  ```bash
  curl -fsSL https://raw.githubusercontent.com/cojudge/cojudge/main/install-desktop.sh | sh
  ```
  On Linux, this installs the `.AppImage` to `~/.local/bin/cojudge-desktop` by default (set `COJUDGE_LINUX_FORMAT=deb` or `rpm` to install system packages instead).
- **Windows** (PowerShell):
  ```powershell
  irm https://raw.githubusercontent.com/cojudge/cojudge/main/install-desktop.ps1 | iex
  ```
- **Alternatives / manual downloads**:
  - **Windows** (winget):
    ```powershell
    winget install -e --id Cojudge.Cojudge
    ```
    Update with `winget upgrade Cojudge.Cojudge`.
  - **Manual installers**: `.dmg`, `-setup.exe`, `.deb`, `.rpm`, and `.AppImage` are also attached to [GitHub Releases](https://github.com/cojudge/cojudge/releases). On macOS, browser-downloaded `.dmg`s are ad-hoc signed and require `xattr -dr com.apple.quarantine /Applications/Cojudge.app` after dragging to `/Applications`.

#### CLI
If you are not using the desktop app, the easiest way to install the `cojudge` CLI without dealing with NPM permission issues is to run our install script:

#### Mac / Linux
```bash
git clone https://github.com/cojudge/cojudge
cd cojudge
./install.sh
source ~/.zshrc # or ~/.bashrc, depending on your shell
```

#### Windows Powershell
```powershell
git clone https://github.com/cojudge/cojudge
cd cojudge
./install.ps1
. $PROFILE
```

This will install dependencies, build the app, and add a `cojudge` alias to your shell configuration.

### 2. Usage
Open the installed desktop app, or run `cojudge` to start the server and open it in your browser:
```bash
cojudge
```

### CLI Commands
| Command | Description |
| --- | --- |
| `cojudge` | Start server & open browser |
| `cojudge <slug> <file>` | Open specific problem in browser with local file |
| `cojudge init <slug> [--lang <lang>] [--output <filename>]` | Initialize a problem file with starter code with filename. Fall back to, for example `solution.rs`, if `filename` is not provided |
| `cojudge run <slug> <file>` | Run sample tests for a problem from CLI (needs Docker or a local runtime) |
| `cojudge submit <slug> <file>`| Submit code for a problem from CLI (needs Docker or a local runtime) |
| `cojudge run <file>` | Run a playground file from CLI (needs Docker or a local runtime) |
| `cojudge list` | List all available problem slugs |
| `cojudge plugin search [keyword]` | Browse the problem-pack catalog |
| `cojudge plugin install <id\|owner/repo>` | Install a problem pack (catalog id, GitHub repo, URL or local folder) |
| `cojudge plugin list` | List installed packs |
| `cojudge plugin enable\|disable <id>` | Show or hide a pack without removing it |
| `cojudge plugin upgrade [id]` | Update packs from their source |
| `cojudge plugin uninstall <id>` | Remove a pack (your progress is kept) |
| `cojudge mark <slug>` | Mark a problem as solved |
| `cojudge unmark <slug>` | Unmark a problem as solved |
| `cojudge -p, --port <port>` | Start server on specific port (default 5375) |
| `cojudge -s, --status` | Check if server is running |
| `cojudge -u, --update` | Update to latest version (git pull, or check GitHub Releases in the desktop CLI) |
| `cojudge update` | Same as `--update` |
| `cojudge -l, --logs` | Stream the server logs |
| `cojudge -k, --kill` | Stop the server |
| `cojudge -v, --version` | Show current version & age |
| `cojudge version` | Same as `--version` |
| `cojudge -h, --help` | Show help message |

**Note:** You can browse problems and organize solutions without Docker. To `Run` or `Submit` code (web UI or CLI) you need Docker, or a [local runtime](#local-runtimes-no-docker) for Java, C++ or Python.

### Manual Global Installation (If you prefer)
If you'd rather install it globally via NPM and have the necessary permissions:
```bash
npm install -g .
```

### Troubleshooting Installation (Permission Denied)

If you encounter an `EACCES` error when running `npm install -g .` (especially on macOS with Homebrew), it's likely because your user doesn't have permissions to write to the global `node_modules` folder.

You can fix this by either:
1. **Using sudo** (not recommended but fast):
   ```bash
   sudo npm install -g .
   ```
2. **Fixing npm permissions** (recommended): Follow the [official npm guide](https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally) to change npm's default directory.
3. **Using the install script** (easiest): Use `./install.sh` as described in the Quickstart section.

## Alternative: Manual Run
If you don't want to install the CLI:
```bash
chmod +x run.sh
./run.sh
```
This starts the app at: http://localhost:5375.

## Running with Docker (Containerized)

If you prefer to run the entire application inside a Docker container:
```bash
chmod +x docker.sh
./docker.sh
```
This builds a local image named `cojudge` and runs it, mapping the host Docker socket so the judge can spawn sibling containers.

## Desktop Apps

Cojudge can also run as a native Tauri application on macOS, Windows, and Linux. The application bundles its Node.js backend, problems, and courses, so users do not need to install Node.js. Running code needs Docker or, for Java, C++ and Python, a [local runtime](#local-runtimes-no-docker); debugging needs Docker.

See [`docs/DESKTOP.md`](docs/DESKTOP.md) for development, DMG, signing, and notarization instructions.

## Development

1) Add $USER to docker group (if using Docker)
```bash
sudo usermod -aG docker "$USER"
newgrp docker
```

2) Install dependencies
```bash
npm install
```
3) Start the app (dev)
```bash
npm run dev
```

## Local runtimes (no Docker)

Java, C++ and Python can run and be judged **without Docker**. Install the runtime from the in-app **Plugins** page (Explore tab), or from the CLI:

```bash
cojudge plugin install runtime-java     # Eclipse Temurin JDK 25 (~130 MB)
cojudge plugin install runtime-cpp      # Zig 0.17.1 as a self-contained Clang/libc++ toolchain (~55 MB)
cojudge plugin install runtime-python   # portable CPython 3.11 (~25 MB)
```

- Nothing needs to be installed on the computer first: each plugin downloads a pinned, checksum-verified build (no system Java, compiler, Xcode or Python required).
- Problems are graded by Java, so the C++ and Python runtimes install `runtime-java` (the "grader") alongside. The Playground doesn't need it.
- Switch per language between **Local** and **Docker** with the engine dropdown next to the editor's language picker, or `cojudge plugin enable|disable <id>`.
- Limits: local runs are not sandboxed (time limit only), the memory metric isn't reported, and the debugger still needs Docker. The other languages (TypeScript, Rust, C#, Go, PHP) still use Docker.
- Requires Cojudge 0.13.0 or newer. Format and details: [`docs/PLUGINS.md`](docs/PLUGINS.md#runtime-plugins-run-code-without-docker).

## Problem packs (plugins)

Cojudge ships 151 problems (Blind 75 and NeetCode 150). Packs add more problems and courses:

```bash
cojudge plugin search                  # browse the catalog
cojudge plugin install basic-50        # 50 beginner problems: if/else, loops, arrays, strings, recursion
cojudge plugin install neetcode-250    # NeetCode 150 plus 100 more
cojudge plugin install leetcode-1000   # 950-problem archive grouped by pattern
cojudge plugin install cses            # CSES Problem Set: 394 stdin/stdout problems
cojudge plugin install owner/repo      # any GitHub repo, including private ones (after `gh auth login` or with GH_TOKEN)
```

You can also use the **Plugins** page (plug icon next to the Playground button) to browse, install, enable, disable or remove packs. Packs are downloaded once and then work offline. Packs can't clobber each other: problems with the same slug in different packs are kept apart.

**Create your own problem set**, public or private: follow the step-by-step guide in [`cojudge/plugins`](https://github.com/cojudge/plugins#create-your-own-problem-set). It covers the folder layout, testing locally, publishing on GitHub, private repos, and getting listed in the catalog. The full reference is [`docs/PLUGINS.md`](docs/PLUGINS.md).

## Add a problem

Local content lives in `~/cojudge` (auto-seeded from the repo's bundled `problems/` + `courses/` on first start; your copy overrides bundled content — edit / add / delete files there, changes apply immediately). Unedited copies auto-update when Cojudge ships fixes; your edits are never overwritten (reset stale "Modified" items in Manage Problems or via `cojudge sync --reset <id>`). Override the location with `COJUDGE_CONTENT_DIR`.

See [`docs/ADD_PROBLEMS.md`](docs/ADD_PROBLEMS.md) for a comprehensive guide covering:

- Required files (`statement.md`, `metadata.json`, `official-tests.json`, `Marker.java`)
- Standard function-based problems vs class-based design problems
- Supported parameter/output types
- Starter code conventions for all languages
- How to write `Marker.java` with the reference solution and `isCorrect` validator
- Registration in `~/cojudge/courses/blind75/courseinfo.json`
- Verification checklist (`cojudge init`/`run`/`submit`)

Refer to `~/cojudge/problems/two-sum` (seeded from `problems/two-sum`) for a minimal example. To share a set of problems with others, package them as a [problem pack](https://github.com/cojudge/plugins#create-your-own-problem-set).

#### Note on problems

Some test cases and reference marker solutions were AI‑assisted and human‑reviewed. Issues may remain—please open an issue or PR if you spot anything.

## Add a programming language

This is a more complicated process but it is definitely doable.

1. For starter you need to create a new class that extends class `ProgramRunner.ts` (e.g. `JavascriptRunner.ts`) and implement your own `abstract compile()` and `abstract run()`. Runtimes execute via [Dockerode](https://github.com/apocas/dockerode); a language can additionally support Docker-free runs through a runtime plugin and `LocalWorkspace` (see Java, C++ and Python, and [`docs/PLUGINS.md`](docs/PLUGINS.md#runtime-plugins-run-code-without-docker))

2. Implement all the `displayOutput({inputType})` and `to_{inputType}()` methods on your custom utilitiy class (e.g. `javascriptUtil.ts`)

3. Add your new languages on `api/image/pull` and `api/image/status`

4. Add `starterCode` to the problem you like to solve in your language. Just the starter code is needed for existing problems. No need for solution in the new language. Our codebase will handle the rest.

5. Update `type ProgrammingLanguage = 'java' | 'python' | 'cpp' | 'your_new_lang'` on `util.ts`;

6. Add a new `<option>` on the UI for the new language in `#language-select`

7. Create a new class that extends `PlaygroundRunner` (e.g. `PlaygroundJavascriptRunner`) in `src/lib/runners/PlaygroundRunners.ts` and add the instantiation logic in `src/routes/api/playground/run/+server.ts`.

Refer to `javaUtil.ts`, `JavaRunner.ts` and `problems/two-sum` (runtime copy: `~/cojudge/problems/two-sum`) for a detailed example.

## Troubleshooting

### Error Connecting to Docker on macOS with Colima

Some Docker environments on macOS (like Colima) use a non-default Docker socket path. If the application has trouble connecting to Docker, you can specify the path manually by setting the `HOST_DOCKER_SOCKET` environment variable.

**Example:**
```bash
# Find your socket path by running `colima status`
HOST_DOCKER_SOCKET="/Users/your-user/.colima/default/docker.sock" ./docker.sh
```

### Docker Not Found on macOS with Orbstack

If you're using [Orbstack](https://orbstack.dev) instead of Docker Desktop, you may need to set the `DOCKER_HOST` environment variable so the app can locate the Docker socket:

```bash
export DOCKER_HOST="unix://$HOME/.orbstack/run/docker.sock"
```

Add this line to your `~/.zshrc` (or `~/.bashrc`) to make it permanent:

## Contact

Feel free to use the [Issue page](https://github.com/cojudge/cojudge/issues) or [Discussion page](https://github.com/cojudge/cojudge/discussions) for any issues, feedback, comments, feature requests, or anything else related to cojudge.
