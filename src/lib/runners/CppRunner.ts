import { cppImage, localCppCompileArgs, localCppSupportFiles, cppListNodeClass, cppTreeNodeClass, cppGraphNodeClass, generateCppRunner, generateCppInteractiveRunner, generateCppClassSolution } from "$lib/utils/cppUtil";
import { getInteractive } from "$lib/utils/interactiveUtil";
import { extractOperations } from "$lib/utils/util";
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

export class CppRunner extends ProgramRunner {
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
            const interactive = getInteractive(problemData);
            const runnerCode = interactive
                ? generateCppInteractiveRunner(problemData.functionName, this.testCases, interactive)
                : generateCppRunner(problemData.functionName, problemData.params, this.testCases, problemData.checkGraphClone);

            const files: Record<string, string> = {
                'ListNode.cpp': cppListNodeClass,
                'TreeNode.cpp': cppTreeNodeClass,
                'GraphNode.cpp': cppGraphNodeClass
            };
            if (problemData.classProblem) {
                const className = problemData.classProblem.userClassName || 'MedianFinder';
                const operations = extractOperations(this.testCases, className);
                files[`${className}.cpp`] = this.code;
                files['Solution.cpp'] = generateCppClassSolution(className, problemData.params, problemData.outputType, operations);
            } else {
                files['Solution.cpp'] = this.code;
            }
            files['Main.cpp'] = runnerCode;

            this.local = await LocalWorkspace.forLanguage('cpp');
            if (this.local) {
                await this.local.writeFiles({ ...localCppSupportFiles(), ...files });
                // Generous limit: a first compile without warm-up builds libc++.
                const r = await this.local.exec('zig', localCppCompileArgs('Main.cpp', LocalWorkspace.exeName('main')), Number(EXECUTION_TIMEOUT_SECONDS) * 4);
                if (r.exitCode === LINUX_TIMEOUT_CODE) throw new Error(TIMEOUT_MESSAGE);
                if (r.exitCode !== 0) throw new Error(r.stderr || r.stdout);
                this.compiled = true;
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
            for (const [name, content] of Object.entries(files)) pack.entry({ name }, Buffer.from(content));
            pack.finalize();
            await this.container.putArchive(pack as any, { path: '/app' });

            await ProgramRunner.ensureTimeInstalled(this.container);

            const exec = await this.container.exec({
                Cmd: ['/bin/sh', '-c', 'g++ -std=c++17 -O2 -pipe -g -rdynamic -o main Main.cpp'],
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
            throw new Error('CppRunner: not compiled. Call compile() first.');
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
        } finally {
            if (this.container) {
                await ContainerPool.release(cppImage, this.container);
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
        } finally {
            await ws.dispose();
            this.local = null;
            this.compiled = false;
        }
    }
}
