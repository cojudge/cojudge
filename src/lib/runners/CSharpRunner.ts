import { generateCSharpRunner, generateCSharpInteractiveRunner, generateCSharpClassSolution, csharpImage, csharpListNodeClass, csharpTreeNodeClass, csharpGraphNodeClass } from "$lib/utils/csharpUtil";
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
import { cleanDotnetBuildOutput, localCsharpProjectFiles, LOCAL_DOTNET_BUILD_ARGS } from "$lib/server/plugins";
import { cojudgeContainerLabels } from "$lib/server/containerSession";

const docker = new Dockerode();

export class CSharpRunner extends ProgramRunner {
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
                ? generateCSharpInteractiveRunner(problemData.functionName, this.testCases, interactive)
                : generateCSharpRunner(problemData.functionName, problemData.params, this.testCases, problemData.outputType, problemData.checkGraphClone);

            const sources: Record<string, string> = {
                'ListNode.cs': csharpListNodeClass,
                'TreeNode.cs': csharpTreeNodeClass,
                'GraphNode.cs': csharpGraphNodeClass,
                'Program.cs': runnerCode
            };
            if (problemData.classProblem) {
                const className = problemData.classProblem.userClassName || 'MedianFinder';
                const operations = extractOperations(this.testCases, className);
                sources[`${className}.cs`] = this.code;
                sources['Solution.cs'] = generateCSharpClassSolution(className, problemData.params, problemData.outputType, operations);
            } else {
                sources['Solution.cs'] = this.code;
            }

            this.local = await LocalWorkspace.forLanguage('csharp');
            if (this.local) {
                await this.local.writeFiles({ ...localCsharpProjectFiles(), ...sources });
                // Generous limit: without the install warm-up, the first build sets up the SDK.
                const r = await this.local.exec('dotnet', LOCAL_DOTNET_BUILD_ARGS, Number(EXECUTION_TIMEOUT_SECONDS) * 4);
                if (r.exitCode === LINUX_TIMEOUT_CODE) throw new Error(TIMEOUT_MESSAGE);
                if (r.exitCode !== 0) throw new Error(cleanDotnetBuildOutput(r.stdout, r.stderr) || 'Build failed');
                this.compiled = true;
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
            for (const [name, content] of Object.entries(sources)) pack.entry({ name }, Buffer.from(content));
            pack.finalize();
            await this.container.putArchive(pack as any, { path: '/app' });

            await ProgramRunner.ensureTimeInstalled(this.container);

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
            if (inspect.ExitCode === LINUX_TIMEOUT_CODE) {
                throw new Error(TIMEOUT_MESSAGE);
            }
            if (inspect.ExitCode !== 0) {
                const combined = (stdout + '\n' + stderr).trim();
                throw new Error(combined || 'Build failed');
            }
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
        if (!this.compiled || !this.container) throw new Error('CSharpRunner: not compiled. Call compile() first.');
        try {
            const exec = await this.container.exec({
                Cmd: ['/bin/sh', '-c', ProgramRunner.wrapWithMetrics('dotnet run --no-build')],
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
            if (inspect.ExitCode === LINUX_TIMEOUT_CODE) {
                throw new Error(TIMEOUT_MESSAGE);
            }
            if (inspect.ExitCode !== 0) {
                throw new RunnerCrashError(cleanedStderr || stdout, stdout);
            }
            stdout = this.parseInternalTiming(stdout);
            const results = stdout.split('---\n').filter(res => res.trim() !== '');
            return results;
        } catch (error: any) {
            if (error && typeof error.partialStdout === 'string') throw error;
            throw new Error(`${error}`);
        } finally {
            if (this.container) {
                await ContainerPool.release(csharpImage, this.container);
                this.container = null;
            }
            this.compiled = false;
        }
    }

    private async runLocal(ws: LocalWorkspace): Promise<string[]> {
        try {
            const r = await ws.exec('dotnet', ['out/app.dll'], Number(EXECUTION_TIMEOUT_SECONDS));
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
