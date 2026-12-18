import { goImage, generateGoRunner, generateGoInteractiveRunner, generateGoClassSolution, localGoMod, localGoBuildArgs } from "$lib/utils/goUtil";
import { getInteractive } from "$lib/utils/interactiveUtil";
import { ensureImageAvailable, EXECUTION_TIMEOUT_SECONDS, LINUX_TIMEOUT_CODE, TIMEOUT_MESSAGE } from "$lib/utils/util";
import Dockerode from "dockerode";
import fs from 'fs/promises';
import tar from 'tar-stream';
import { resolveProblemFile } from "$lib/server/contentPaths";
import { ProgramRunner, RunnerCrashError } from "./ProgramRunner";
import ContainerPool from "./ContainerPool";
import { LocalWorkspace } from "./LocalWorkspace";
import { cojudgeContainerLabels } from "$lib/server/containerSession";

const docker = new Dockerode();

export class GoRunner extends ProgramRunner {
    private container: Dockerode.Container | null = null;
    private local: LocalWorkspace | null = null;
    private compiled = false;

    constructor(problemId: string, testCases: any[], code: string) {
        super(problemId, testCases, code);
    }

    async compile(): Promise<void> {
        try {
            const problemPath = await resolveProblemFile(this.problemId, 'metadata.json');
            const problemContent = await fs.readFile(problemPath, 'utf-8');
            const problemData = JSON.parse(problemContent);

            const className = problemData.classProblem?.userClassName;
            const interactive = getInteractive(problemData);
            const runnerCode = interactive
                ? generateGoInteractiveRunner(problemData.functionName, this.testCases, interactive)
                : generateGoRunner(problemData.functionName, problemData.params, this.testCases, problemData.outputType, className, problemData.checkGraphClone);

            this.local = await LocalWorkspace.forLanguage('go');
            if (this.local) {
                await this.local.writeFiles({ 'go.mod': localGoMod('solution'), 'solution.go': this.code, 'main.go': runnerCode });
                // Generous limit: without the install warm-up, the first build compiles the standard library.
                const r = await this.local.exec('go', localGoBuildArgs(LocalWorkspace.exeName('main')), Number(EXECUTION_TIMEOUT_SECONDS) * 4);
                if (r.exitCode === LINUX_TIMEOUT_CODE) throw new Error(TIMEOUT_MESSAGE);
                if (r.exitCode !== 0) throw new Error(r.stderr || r.stdout);
                this.compiled = true;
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
                    Cmd: ['/bin/sh', '-c', 'go mod init solution'],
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
            pack.entry({ name: 'solution.go' }, Buffer.from(this.code));
            pack.entry({ name: 'main.go' }, Buffer.from(runnerCode));
            pack.finalize();
            await this.container.putArchive(pack as any, { path: '/app' });

            await ProgramRunner.ensureTimeInstalled(this.container);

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
            if (inspect.ExitCode === LINUX_TIMEOUT_CODE) throw new Error(TIMEOUT_MESSAGE);
            if (inspect.ExitCode !== 0) throw new Error(stderr || stdout);
            this.compiled = true;
        } catch (e) {
            if (this.local) {
                await this.local.dispose();
                this.local = null;
            }
            if (this.container) {
                await ContainerPool.markForCleanup(this.container);
                this.container = null;
            }
            throw e;
        }
    }

    async run(): Promise<string[]> {
        if (this.compiled && this.local) return this.runLocal(this.local);
        if (!this.container || !this.compiled) {
            throw new Error('GoRunner: not compiled. Call compile() first.');
        }
        try {
            const exec = await this.container.exec({
                Cmd: ['/bin/sh', '-c', ProgramRunner.wrapWithMetrics('./main')],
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
            const cleanedStderr = this.parseMetricsFromStderr(stderr);
            if (inspect.ExitCode === LINUX_TIMEOUT_CODE) throw new Error(TIMEOUT_MESSAGE);
            if (inspect.ExitCode !== 0) throw new RunnerCrashError(cleanedStderr || stdout, stdout);
            stdout = this.parseInternalTiming(stdout);
            const results = stdout.split('---\n').filter((res) => res.trim() !== '');
            return results;
        } catch (error: any) {
            if (error && typeof error.partialStdout === 'string') throw error;
            throw new Error(`${error}`);
        } finally {
            if (this.container) {
                await ContainerPool.release(goImage, this.container);
                this.container = null;
            }
            this.compiled = false;
        }
    }

    private async runLocal(ws: LocalWorkspace): Promise<string[]> {
        try {
            const r = await ws.execProgram(LocalWorkspace.exeName('main'), [], Number(EXECUTION_TIMEOUT_SECONDS));
            this.lastRunMetrics = { executionTimeMs: r.elapsedMs, memoryKB: 0 };
            if (r.exitCode === LINUX_TIMEOUT_CODE) throw new Error(TIMEOUT_MESSAGE);
            if (r.exitCode !== 0) throw new RunnerCrashError(r.stderr || r.stdout, r.stdout);
            const stdout = this.parseInternalTiming(r.stdout);
            return stdout.split('---\n').filter((res) => res.trim() !== '');
        } catch (error: any) {
            if (error && typeof error.partialStdout === 'string') throw error;
            throw new Error(`${error}`);
        } finally {
            await ws.dispose();
            this.local = null;
            this.compiled = false;
        }
    }
}
