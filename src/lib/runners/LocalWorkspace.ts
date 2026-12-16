import { spawn } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { runtimeBinDir } from '$lib/server/plugins';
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
    private constructor(readonly dir: string, private readonly binDir: string) {}

    /** Workspace for `language`, or null when no runtime plugin provides it. */
    static async forLanguage(language: string): Promise<LocalWorkspace | null> {
        const binDir = runtimeBinDir(language);
        if (!binDir) return null;
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cojudge-run-'));
        return new LocalWorkspace(dir, binDir);
    }

    async writeFiles(files: Record<string, string>): Promise<void> {
        await Promise.all(Object.entries(files).map(([name, content]) => {
            if (name !== path.basename(name)) throw new Error(`Invalid workspace file name: ${name}`);
            return fs.writeFile(path.join(this.dir, name), content, 'utf8');
        }));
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
        const exe = path.join(this.binDir, process.platform === 'win32' ? `${tool}.exe` : tool);
        const javaHome = path.dirname(this.binDir);
        const env = {
            ...process.env,
            JAVA_HOME: javaHome,
            PATH: `${this.binDir}${path.delimiter}${process.env.PATH ?? ''}`
        };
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
                    stdout: Buffer.concat(out).toString('utf8'),
                    stderr: Buffer.concat(err).toString('utf8'),
                    elapsedMs: Date.now() - started
                });
            });
        });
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
