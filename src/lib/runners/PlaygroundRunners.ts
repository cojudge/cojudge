import { cppImage, localCppCompileArgs, localCppSupportFiles } from "$lib/utils/cppUtil";
import { csharpImage } from "$lib/utils/csharpUtil";
import { goImage, localGoMod, localGoBuildArgs } from "$lib/utils/goUtil";
import { JAVAC, LOCAL_JAVAC_ARGS, LOCAL_JAVA_ARGS, javaImage } from "$lib/utils/javaUtil";
import { phpImage } from "$lib/utils/phpUtil";
import { pythonImage } from "$lib/utils/pythonUtil";
import { rustImage } from "$lib/utils/rustUtil";
import { tsImage } from "$lib/utils/tsUtil";
import { ensureImageAvailable, EXECUTION_TIMEOUT_SECONDS, LINUX_TIMEOUT_CODE, TIMEOUT_MESSAGE } from "$lib/utils/util";
import { LocalWorkspace } from "./LocalWorkspace";
import { cleanDotnetBuildOutput, localCsharpProjectFiles, localRustcArgs, LOCAL_DOTNET_BUILD_ARGS } from "$lib/server/plugins";
import Dockerode from "dockerode";
import tar from 'tar-stream';
import ContainerPool from "./ContainerPool";
import { TypeScriptRunner, LOCAL_BUN_ARGS } from "./TypeScriptRunner";
import { cojudgeContainerLabels } from "$lib/server/containerSession";

const docker = new Dockerode();

export type RunCaseResult = {
    output: string;
    logs: string;
    exitCode: number | null;
    timedOut: boolean;
    timeMs: number;
};

export abstract class PlaygroundRunner {
    protected readonly code: string;
    protected abstract readonly image: string;
    protected container: Dockerode.Container | null = null;
    /** Set by subclasses that compiled into a local runtime workspace instead of Docker. */
    protected local: LocalWorkspace | null = null;
    /**
     * What a local run executes; stdin is piped in. `tool` is a runtime
     * executable (e.g. java), `program` a file built in the workspace.
     */
    protected localRun: { tool?: string; program?: string; args: string[] } | null = null;

    constructor(code: string) {
        this.code = code;
    }

    /** Shell command run in /app; must read stdin from cojudge_stdin.txt. */
    protected abstract readonly runCommand: string;

    abstract compile(): Promise<void>;

    /**
     * Run the compiled program once on `stdin` and keep the container, so
     * several test cases can share one compile (see StdioJudge). Never throws
     * on timeout or non-zero exit; the caller decides the verdict. Call
     * finish() (or dispose() on error) when done.
     */
    async runCase(stdin: string = '', timeoutSeconds: number = Number(EXECUTION_TIMEOUT_SECONDS)): Promise<RunCaseResult> {
        if (this.local && this.localRun) {
            const limit = Math.max(0.1, timeoutSeconds);
            const { tool, program, args } = this.localRun;
            const r = program
                ? await this.local.execProgram(program, args, limit, stdin ?? '')
                : await this.local.exec(tool!, args, limit, stdin ?? '');
            const timedOut = r.exitCode === LINUX_TIMEOUT_CODE;
            return { output: r.stdout, logs: r.stderr, exitCode: r.exitCode, timedOut, timeMs: r.elapsedMs };
        }
        if (!this.container) throw new Error('Container not initialized');
        await this.stageStdin(stdin);
        // Fractional seconds are fine for coreutils timeout.
        const limit = String(Math.max(0.1, timeoutSeconds));
        const started = Date.now();
        const exec = await this.container.exec({
            Cmd: ['timeout', limit, '/bin/sh', '-c', this.runCommand],
            AttachStdout: true,
            AttachStderr: true
        });
        const stream: any = await exec.start({ hijack: true, stdin: false });
        let stdout = '';
        let stderr = '';
        await new Promise((resolve, reject) => {
            (this.container as any).modem.demuxStream(
                stream,
                { write: (chunk: any) => (stdout += chunk.toString()) },
                { write: (chunk: any) => (stderr += chunk.toString()) }
            );
            stream.on('end', resolve);
            stream.on('error', reject);
        });
        const timeMs = Date.now() - started;
        const inspect = await exec.inspect();
        const exitCode = inspect.ExitCode ?? null;
        if (exitCode === 124) {
            // A timed-out process may linger; never reuse this container.
            await this.dispose();
        }
        return { output: stdout, logs: stderr, exitCode, timedOut: exitCode === 124, timeMs };
    }

    /** Return the container to the pool after the last runCase(). */
    async finish(): Promise<void> {
        await this.releaseContainer();
    }

    /** Single playground run: throws TIMEOUT_MESSAGE on timeout. */
    async run(stdin: string = ''): Promise<{ output: string; logs: string }> {
        const res = await this.runCase(stdin);
        if (res.timedOut) throw new Error(TIMEOUT_MESSAGE);
        await this.finish();
        return { output: res.output, logs: res.logs };
    }

    /** Stage piped stdin as a file so the program can `<` redirect from it.
     *  Empty stdin yields immediate EOF (same as before). */
    protected async stageStdin(stdin: string = ''): Promise<void> {
        if (!this.container) throw new Error('Container not initialized');
        const stdinPack = tar.pack();
        stdinPack.entry({ name: 'cojudge_stdin.txt' }, Buffer.from(stdin ?? ''));
        stdinPack.finalize();
        await this.container.putArchive(stdinPack as any, { path: '/app' });
    }

    /** Write extra files into /app (e.g. checker inputs). */
    async stageFiles(files: Record<string, string>): Promise<void> {
        if (this.local) return this.local.writeFiles(files);
        if (!this.container) throw new Error('Container not initialized');
        const pack = tar.pack();
        for (const [name, content] of Object.entries(files)) pack.entry({ name }, Buffer.from(content));
        pack.finalize();
        await this.container.putArchive(pack as any, { path: '/app' });
    }

    /** Return the held container to the pool (it is cleaned on release). */
    protected async releaseContainer(): Promise<void> {
        await this.disposeLocal();
        if (!this.container) return;
        const container = this.container;
        this.container = null;
        await ContainerPool.release(this.image, container);
    }

    /**
     * Drop a container still held after compile()/run() failed unexpectedly
     * (e.g. a Docker error). Its state is unknown, so it is not reused.
     * No-op after a normal run, timeout or compile error.
     */
    async dispose(): Promise<void> {
        await this.disposeLocal();
        if (!this.container) return;
        const container = this.container;
        this.container = null;
        await ContainerPool.markForCleanup(container);
    }

    private async disposeLocal(): Promise<void> {
        const ws = this.local;
        this.local = null;
        if (ws) await ws.dispose();
    }
}

export class PlaygroundJavaRunner extends PlaygroundRunner {
    protected readonly image = javaImage;

    async compile(): Promise<void> {
        const local = await LocalWorkspace.forLanguage('java');
        if (local) {
            this.local = local;
            this.localRun = { tool: 'java', args: [...LOCAL_JAVA_ARGS, 'Main'] };
            await local.writeFiles({ 'Main.java': this.code });
            const r = await local.exec('javac', [...LOCAL_JAVAC_ARGS, 'Main.java'], Number(EXECUTION_TIMEOUT_SECONDS));
            if (r.exitCode !== 0) {
                await this.dispose();
                throw new Error(r.exitCode === LINUX_TIMEOUT_CODE ? TIMEOUT_MESSAGE : `Compilation failed:\n${r.stderr || r.stdout}`);
            }
            return;
        }
        this.container = await ContainerPool.acquire(javaImage);
        if (!this.container) {
            await ensureImageAvailable(docker, javaImage);
            this.container = await docker.createContainer({
                Image: javaImage,
                Cmd: ['sh', '-lc', 'tail -f /dev/null'],
                WorkingDir: '/app',
                Tty: false,
                Labels: cojudgeContainerLabels()
            });
            await this.container.start();
        }

        const pack = tar.pack();
        pack.entry({ name: 'Main.java' }, Buffer.from(this.code));
        pack.finalize();
        await this.container.putArchive(pack as any, { path: '/app' });

        const exec = await this.container.exec({
            Cmd: ['/bin/sh', '-c', `${JAVAC} Main.java`],
            AttachStdout: true,
            AttachStderr: true
        });
        const stream: any = await exec.start({ hijack: true, stdin: false });
        let stdout = '';
        let stderr = '';
        await new Promise((resolve, reject) => {
            (this.container as any).modem.demuxStream(
                stream,
                { write: (chunk: any) => (stdout += chunk.toString()) },
                { write: (chunk: any) => (stderr += chunk.toString()) }
            );
            stream.on('end', resolve);
            stream.on('error', reject);
        });
        
        const inspect = await exec.inspect();
        if (inspect.ExitCode !== 0) {
            // No user code ran, so the container is safe to reuse: hand it
            // back to the pool instead of leaking it until cleanupStale.
            await this.releaseContainer();
            throw new Error(`Compilation failed:\n${stderr || stdout}`);
        }
    }

    protected readonly runCommand = 'java Main < cojudge_stdin.txt';
}

export class PlaygroundPythonRunner extends PlaygroundRunner {
    protected readonly image = pythonImage;

    async compile(): Promise<void> {
        const local = await LocalWorkspace.forLanguage('python');
        if (local) {
            this.local = local;
            this.localRun = { tool: 'python', args: ['-B', 'main.py'] };
            await local.writeFiles({ 'main.py': this.code });
            return;
        }
        this.container = await ContainerPool.acquire(pythonImage);
        if (!this.container) {
            await ensureImageAvailable(docker, pythonImage);
            this.container = await docker.createContainer({
                Image: pythonImage,
                Cmd: ['sh', '-lc', 'tail -f /dev/null'],
                WorkingDir: '/app',
                Tty: false,
                Labels: cojudgeContainerLabels()
            });
            await this.container.start();
        }

        const pack = tar.pack();
        pack.entry({ name: 'main.py' }, Buffer.from(this.code));
        pack.finalize();
        await this.container.putArchive(pack as any, { path: '/app' });
    }

    protected readonly runCommand = 'python3 main.py < cojudge_stdin.txt';
}

export class PlaygroundCppRunner extends PlaygroundRunner {
    protected readonly image = cppImage;

    async compile(): Promise<void> {
        const local = await LocalWorkspace.forLanguage('cpp');
        if (local) {
            this.local = local;
            const exe = LocalWorkspace.exeName('main');
            this.localRun = { program: exe, args: [] };
            await local.writeFiles({ ...localCppSupportFiles(), 'main.cpp': this.code });
            const r = await local.exec('zig', localCppCompileArgs('main.cpp', exe), Number(EXECUTION_TIMEOUT_SECONDS) * 4);
            if (r.exitCode !== 0) {
                await this.dispose();
                throw new Error(r.exitCode === LINUX_TIMEOUT_CODE ? TIMEOUT_MESSAGE : `Compilation failed:\n${r.stderr || r.stdout}`);
            }
            return;
        }
        this.container = await ContainerPool.acquire(cppImage);
        if (!this.container) {
            await ensureImageAvailable(docker, cppImage);
            this.container = await docker.createContainer({
                Image: cppImage,
                Cmd: ['sh', '-lc', 'tail -f /dev/null'],
                WorkingDir: '/app',
                Tty: false,
                Labels: cojudgeContainerLabels()
            });
            await this.container.start();
        }

        const pack = tar.pack();
        pack.entry({ name: 'main.cpp' }, Buffer.from(this.code));
        pack.finalize();
        await this.container.putArchive(pack as any, { path: '/app' });

        const exec = await this.container.exec({
            Cmd: ['/bin/sh', '-c', 'g++ -std=c++17 -O2 -pipe -g -rdynamic -o main main.cpp'],
            AttachStdout: true,
            AttachStderr: true
        });
        const stream: any = await exec.start({ hijack: true, stdin: false });
        let stdout = '';
        let stderr = '';
        await new Promise((resolve, reject) => {
            (this.container as any).modem.demuxStream(
                stream,
                { write: (chunk: any) => (stdout += chunk.toString()) },
                { write: (chunk: any) => (stderr += chunk.toString()) }
            );
            stream.on('end', resolve);
            stream.on('error', reject);
        });
        
        const inspect = await exec.inspect();
        if (inspect.ExitCode !== 0) {
            // No user code ran, so the container is safe to reuse: hand it
            // back to the pool instead of leaking it until cleanupStale.
            await this.releaseContainer();
            throw new Error(`Compilation failed:\n${stderr || stdout}`);
        }
    }

    protected readonly runCommand = './main < cojudge_stdin.txt';
}

export class PlaygroundCSharpRunner extends PlaygroundRunner {
    protected readonly image = csharpImage;

    async compile(): Promise<void> {
        const local = await LocalWorkspace.forLanguage('csharp');
        if (local) {
            this.local = local;
            this.localRun = { tool: 'dotnet', args: ['out/app.dll'] };
            await local.writeFiles({ ...localCsharpProjectFiles(), 'Program.cs': this.code });
            const r = await local.exec('dotnet', LOCAL_DOTNET_BUILD_ARGS, Number(EXECUTION_TIMEOUT_SECONDS) * 4);
            if (r.exitCode !== 0) {
                await this.dispose();
                throw new Error(r.exitCode === LINUX_TIMEOUT_CODE ? TIMEOUT_MESSAGE : `Compilation failed:\n${cleanDotnetBuildOutput(r.stdout, r.stderr)}`);
            }
            return;
        }
        this.container = await ContainerPool.acquire(csharpImage);
        if (!this.container) {
            await ensureImageAvailable(docker, csharpImage);
            this.container = await docker.createContainer({
                Image: csharpImage,
                Cmd: ['sh', '-lc', 'tail -f /dev/null'],
                WorkingDir: '/app',
                Tty: false,
                Labels: cojudgeContainerLabels()
            });
            await this.container.start();

            const initExec = await this.container.exec({
                Cmd: ['/bin/sh', '-c', 'dotnet new console'],
                AttachStdout: true,
                AttachStderr: true
            });
            const initStream: any = await initExec.start({ hijack: true, stdin: false });
            await new Promise((resolve, reject) => {
                initStream.on('end', resolve);
                initStream.on('error', reject);
                initStream.resume();
            });
        }

        const pack = tar.pack();
        pack.entry({ name: 'Program.cs' }, Buffer.from(this.code));
        pack.finalize();
        await this.container.putArchive(pack as any, { path: '/app' });

        const exec = await this.container.exec({
            Cmd: ['/bin/sh', '-c', 'dotnet build'],
            AttachStdout: true,
            AttachStderr: true
        });
        const stream: any = await exec.start({ hijack: true, stdin: false });
        let stdout = '';
        let stderr = '';
        await new Promise((resolve, reject) => {
            (this.container as any).modem.demuxStream(
                stream,
                { write: (chunk: any) => (stdout += chunk.toString()) },
                { write: (chunk: any) => (stderr += chunk.toString()) }
            );
            stream.on('end', resolve);
            stream.on('error', reject);
        });
        
        const inspect = await exec.inspect();
        if (inspect.ExitCode !== 0) {
            // No user code ran, so the container is safe to reuse: hand it
            // back to the pool instead of leaking it until cleanupStale.
            await this.releaseContainer();
            throw new Error(`Compilation failed:\n${stderr || stdout}`);
        }
    }

    protected readonly runCommand = 'dotnet run --no-build < cojudge_stdin.txt';
}

export class PlaygroundRustRunner extends PlaygroundRunner {
    protected readonly image = rustImage;

    async compile(): Promise<void> {
        const local = await LocalWorkspace.forLanguage('rust');
        if (local) {
            this.local = local;
            const exe = LocalWorkspace.exeName('main');
            this.localRun = { program: exe, args: [] };
            await local.writeFiles({ 'main.rs': this.code });
            const r = await local.exec('rustc', localRustcArgs('main.rs', exe), Number(EXECUTION_TIMEOUT_SECONDS) * 4);
            if (r.exitCode !== 0) {
                await this.dispose();
                throw new Error(r.exitCode === LINUX_TIMEOUT_CODE ? TIMEOUT_MESSAGE : `Compilation failed:\n${r.stderr || r.stdout}`);
            }
            return;
        }
        this.container = await ContainerPool.acquire(rustImage);
        if (!this.container) {
            await ensureImageAvailable(docker, rustImage);
            this.container = await docker.createContainer({
                Image: rustImage,
                Cmd: ['sh', '-lc', 'tail -f /dev/null'],
                WorkingDir: '/app',
                Tty: false,
                Labels: cojudgeContainerLabels()
            });
            await this.container.start();
        }

        const pack = tar.pack();
        pack.entry({ name: 'main.rs' }, Buffer.from(this.code));
        pack.finalize();
        await this.container.putArchive(pack as any, { path: '/app' });

        const exec = await this.container.exec({
            Cmd: ['/bin/sh', '-c', 'rustc --edition 2021 -O main.rs -o main'],
            AttachStdout: true,
            AttachStderr: true
        });
        const stream: any = await exec.start({ hijack: true, stdin: false });
        let stdout = '';
        let stderr = '';
        await new Promise((resolve, reject) => {
            (this.container as any).modem.demuxStream(
                stream,
                { write: (chunk: any) => (stdout += chunk.toString()) },
                { write: (chunk: any) => (stderr += chunk.toString()) }
            );
            stream.on('end', resolve);
            stream.on('error', reject);
        });
        
        const inspect = await exec.inspect();
        if (inspect.ExitCode !== 0) {
            // No user code ran, so the container is safe to reuse: hand it
            // back to the pool instead of leaking it until cleanupStale.
            await this.releaseContainer();
            throw new Error(`Compilation failed:\n${stderr || stdout}`);
        }
    }

    protected readonly runCommand = './main < cojudge_stdin.txt';
}

export class PlaygroundGoRunner extends PlaygroundRunner {
    protected readonly image = goImage;

    async compile(): Promise<void> {
        const local = await LocalWorkspace.forLanguage('go');
        if (local) {
            this.local = local;
            const exe = LocalWorkspace.exeName('main');
            this.localRun = { program: exe, args: [] };
            await local.writeFiles({ 'go.mod': localGoMod('playground'), 'main.go': this.code });
            const r = await local.exec('go', localGoBuildArgs(exe), Number(EXECUTION_TIMEOUT_SECONDS) * 4);
            if (r.exitCode !== 0) {
                await this.dispose();
                throw new Error(r.exitCode === LINUX_TIMEOUT_CODE ? TIMEOUT_MESSAGE : `Compilation failed:\n${r.stderr || r.stdout}`);
            }
            return;
        }
        this.container = await ContainerPool.acquire(goImage);
        if (!this.container) {
            await ensureImageAvailable(docker, goImage);
            this.container = await docker.createContainer({
                Image: goImage,
                Cmd: ['sh', '-lc', 'tail -f /dev/null'],
                WorkingDir: '/app',
                Tty: false,
                Labels: cojudgeContainerLabels()
            });
            await this.container.start();

            const initExec = await this.container.exec({
                Cmd: ['/bin/sh', '-c', 'go mod init playground'],
                AttachStdout: true,
                AttachStderr: true
            });
            const initStream: any = await initExec.start({ hijack: true, stdin: false });
            await new Promise((resolve, reject) => {
                initStream.on('end', resolve);
                initStream.on('error', reject);
                initStream.resume();
            });
        }

        const pack = tar.pack();
        pack.entry({ name: 'main.go' }, Buffer.from(this.code));
        pack.finalize();
        await this.container.putArchive(pack as any, { path: '/app' });

        const exec = await this.container.exec({
            Cmd: ['/bin/sh', '-c', 'go build -o main .'],
            AttachStdout: true,
            AttachStderr: true
        });
        const stream: any = await exec.start({ hijack: true, stdin: false });
        let stdout = '';
        let stderr = '';
        await new Promise((resolve, reject) => {
            (this.container as any).modem.demuxStream(
                stream,
                { write: (chunk: any) => (stdout += chunk.toString()) },
                { write: (chunk: any) => (stderr += chunk.toString()) }
            );
            stream.on('end', resolve);
            stream.on('error', reject);
        });
        
        const inspect = await exec.inspect();
        if (inspect.ExitCode !== 0) {
            // No user code ran, so the container is safe to reuse: hand it
            // back to the pool instead of leaking it until cleanupStale.
            await this.releaseContainer();
            throw new Error(`Compilation failed:\n${stderr || stdout}`);
        }
    }

    protected readonly runCommand = './main < cojudge_stdin.txt';
}

export class PlaygroundTypeScriptRunner extends PlaygroundRunner {
    protected readonly image = tsImage;

    async compile(): Promise<void> {
        const local = await LocalWorkspace.forLanguage('typescript');
        if (local) {
            this.local = local;
            this.localRun = { tool: 'bun', args: LOCAL_BUN_ARGS };
            await local.writeFiles({ 'main.ts': this.code });
            return;
        }
        this.container = await ContainerPool.acquire(tsImage);
        if (!this.container) {
            await ensureImageAvailable(docker, tsImage);
            this.container = await docker.createContainer({
                Image: tsImage,
                Cmd: ['sh', '-lc', 'tail -f /dev/null'],
                WorkingDir: '/app',
                Tty: false,
                Labels: cojudgeContainerLabels()
            });
            await this.container.start();

            const initExec = await this.container.exec({
                Cmd: ['/bin/sh', '-c', 'npm init -y'],
                AttachStdout: true,
                AttachStderr: true
            });
            const initStream: any = await initExec.start({ hijack: true, stdin: false });
            await new Promise((resolve, reject) => {
                initStream.on('end', resolve);
                initStream.on('error', reject);
                initStream.resume();
            });
        }

        const pack = tar.pack();
        pack.entry({ name: 'main.ts' }, Buffer.from(this.code));
        pack.finalize();
        await this.container.putArchive(pack as any, { path: '/app' });

        // Same tsx provisioning as problem Run/Submit: inject the cached
        // install if we have one, otherwise provision it in the background.
        // Never blocks on the network; TSX_CMD falls back to `npx --yes tsx`.
        await TypeScriptRunner.ensureTsx(this.container);
    }

    protected readonly runCommand = `${TypeScriptRunner.TSX_CMD} < cojudge_stdin.txt`;
}

export class PlaygroundPhpRunner extends PlaygroundRunner {
    protected readonly image = phpImage;

    async compile(): Promise<void> {
        const local = await LocalWorkspace.forLanguage('php');
        if (local) {
            this.local = local;
            this.localRun = { tool: 'php', args: ['main.php'] };
            await local.writeFiles({ 'main.php': this.code });
            return;
        }
        this.container = await ContainerPool.acquire(phpImage);
        if (!this.container) {
            await ensureImageAvailable(docker, phpImage);
            this.container = await docker.createContainer({
                Image: phpImage,
                Cmd: ['sh', '-lc', 'tail -f /dev/null'],
                WorkingDir: '/app',
                Tty: false,
                Labels: cojudgeContainerLabels()
            });
            await this.container.start();
        }

        const pack = tar.pack();
        pack.entry({ name: 'main.php' }, Buffer.from(this.code));
        pack.finalize();
        await this.container.putArchive(pack as any, { path: '/app' });
    }

    protected readonly runCommand = 'php main.php < cojudge_stdin.txt';
}

/** Construct the playground runner for `language`, or null if unsupported. */
export function createPlaygroundRunner(language: string, code: string): PlaygroundRunner | null {
    switch (language) {
        case 'java': return new PlaygroundJavaRunner(code);
        case 'python': return new PlaygroundPythonRunner(code);
        case 'cpp': return new PlaygroundCppRunner(code);
        case 'csharp': return new PlaygroundCSharpRunner(code);
        case 'rust': return new PlaygroundRustRunner(code);
        case 'go': return new PlaygroundGoRunner(code);
        case 'typescript': return new PlaygroundTypeScriptRunner(code);
        case 'php': return new PlaygroundPhpRunner(code);
        default: return null;
    }
}
