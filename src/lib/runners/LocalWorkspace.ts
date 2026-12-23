import { duelEngine } from '$lib/server/duelEngine';
import { guestRoom } from '$lib/server/duelShare';
import { getDuel } from '$lib/server/duel';
import { spawn } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { runtimeEnv, runtimePlugin } from '$lib/server/plugins';
import { LINUX_TIMEOUT_CODE } from '$lib/utils/util';

/** Cap per stream so a runaway print loop cannot exhaust server memory. */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

export type LocalExecResult = { exitCode: number; stdout: string; stderr: string; elapsedMs: number };

/**
 * Docker-free execution: a temp directory plus child processes using a
 * toolchain installed by a runtime plugin (see docs/PLUGINS.md). There is no
 * sandbox beyond the timeout: code runs as the current user, which is the
 * trade-off for not needing Docker on a single-user offline judge.
 */
export class LocalWorkspace {
    private constructor(
        readonly dir: string,
        private readonly binDir: string,
        private readonly env: NodeJS.ProcessEnv
    ) {}

    /** Workspace for `language`, or null when no enabled runtime plugin provides it. */
    static async forLanguage(language: string): Promise<LocalWorkspace | null> {
        const selection = duelEngine.getStore();
        const engine = selection?.language === language ? selection.engine : undefined;
        if (engine === 'docker') return null;
        // Invite-link guests must not run programs as the desktop user, unless the host
        // explicitly allowed it for this room (trusted players only).
        const room = guestRoom.getStore();
        if (room) {
            let allowed = false;
            try { allowed = getDuel(room).guestsUnsandboxed; } catch { /* closed room */ }
            if (!allowed) {
                if (engine === 'plugin') throw new Error('Guest plugin access is disabled.');
                return null;
            }
        }
        const rt = runtimePlugin(language);
        if (!rt?.enabled) {
            if (engine === 'plugin') throw new Error('The selected runtime plugin is unavailable.');
            return null;
        }
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cojudge-run-'));
        return new LocalWorkspace(dir, rt.bin, runtimeEnv(language, rt.dir, rt.bin));
    }

    /** Write files; names may contain `/` for subfolders but never leave the workspace. */
    async writeFiles(files: Record<string, string>): Promise<void> {
        await Promise.all(Object.entries(files).map(async ([name, content]) => {
            const target = path.resolve(this.dir, name);
            if (!target.startsWith(path.resolve(this.dir) + path.sep)) throw new Error(`Invalid workspace file name: ${name}`);
            await fs.mkdir(path.dirname(target), { recursive: true });
            await fs.writeFile(target, content, 'utf8');
        }));
    }

    /** Platform file name of an executable built in the workspace (`main` -> `main.exe` on Windows). */
    static exeName(base: string): string {
        return process.platform === 'win32' ? `${base}.exe` : base;
    }

    async listFiles(ext: string): Promise<string[]> {
        return (await fs.readdir(this.dir)).filter((f) => f.endsWith(ext)).sort();
    }

    /**
     * Run a toolchain executable (resolved from the runtime's bin dir) in the
     * workspace. A timeout kills the whole process tree and reports
     * LINUX_TIMEOUT_CODE, matching the `timeout` exit code Docker runs use.
     */
    exec(tool: string, args: string[], timeoutSec: number, stdin: string = ''): Promise<LocalExecResult> {
        return this.spawnIn(path.join(this.binDir, LocalWorkspace.exeName(tool)), args, timeoutSec, stdin);
    }

    /** Run a program built in the workspace (e.g. the compiled C++ binary). */
    execProgram(file: string, args: string[], timeoutSec: number, stdin: string = ''): Promise<LocalExecResult> {
        return this.spawnIn(path.join(this.dir, file), args, timeoutSec, stdin);
    }

    private spawnIn(exe: string, args: string[], timeoutSec: number, stdin: string): Promise<LocalExecResult> {
        const env = this.env;
        const started = Date.now();
        return new Promise((resolve, reject) => {
            const child = spawn(exe, args, {
                cwd: this.dir,
                env,
                stdio: ['pipe', 'pipe', 'pipe'],
                // Own process group on POSIX so a timeout can kill grandchildren too.
                detached: process.platform !== 'win32',
                windowsHide: true
            });
            const out: Buffer[] = [];
            const err: Buffer[] = [];
            let outBytes = 0;
            let errBytes = 0;
            let timedOut = false;
            child.stdout.on('data', (d: Buffer) => {
                if (outBytes < MAX_OUTPUT_BYTES) out.push(d);
                outBytes += d.length;
            });
            child.stderr.on('data', (d: Buffer) => {
                if (errBytes < MAX_OUTPUT_BYTES) err.push(d);
                errBytes += d.length;
            });
            // A program that exits without reading stdin closes the pipe: ignore EPIPE.
            child.stdin.on('error', () => {});
            child.stdin.end(stdin);
            const timer = setTimeout(() => {
                timedOut = true;
                killTree(child.pid);
            }, timeoutSec * 1000);
            child.on('error', (e) => {
                clearTimeout(timer);
                reject(e);
            });
            child.on('close', (code) => {
                clearTimeout(timer);
                resolve({
                    exitCode: timedOut ? LINUX_TIMEOUT_CODE : (code ?? 1),
                    // Native Windows binaries (MinGW/MSVC text-mode stdout) emit CRLF;
                    // runners split on '---\n', so normalize to LF.
                    stdout: Buffer.concat(out).toString('utf8').replace(/\r\n/g, '\n'),
                    stderr: this.relativize(Buffer.concat(err).toString('utf8').replace(/\r\n/g, '\n')),
                    elapsedMs: Date.now() - started
                });
            });
        });
    }

    /** Show workspace paths as relative (`main.py`, not `/tmp/cojudge-run-x/main.py`) in errors. */
    private relativize(text: string): string {
        return text.split(this.dir + path.sep).join('');
    }

    async dispose(): Promise<void> {
        await fs.rm(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
    }
}

function killTree(pid: number | undefined): void {
    if (!pid) return;
    if (process.platform === 'win32') {
        spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => {});
        return;
    }
    try {
        process.kill(-pid, 'SIGKILL');
    } catch {
        try { process.kill(pid, 'SIGKILL'); } catch {}
    }
}
