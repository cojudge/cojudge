import { generatePythonRunner, generatePythonInteractiveRunner, generatePythonClassSolution, pythonImage, pythonListNodeClass, pythonTreeNodeClass, pythonGraphNodeClass } from "$lib/utils/pythonUtil";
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

export class PythonRunner extends ProgramRunner {
    private container: Dockerode.Container | null = null;
    private local: LocalWorkspace | null = null;
    private prepared = false;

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
                ? generatePythonInteractiveRunner(problemData.functionName, this.testCases, interactive)
                : generatePythonRunner(problemData.functionName, problemData.params, this.testCases, problemData.checkGraphClone);

            const files: Record<string, string> = {
                'ListNode.py': pythonListNodeClass,
                'TreeNode.py': pythonTreeNodeClass,
                'GraphNode.py': pythonGraphNodeClass
            };
            if (problemData.classProblem) {
                const className = problemData.classProblem.userClassName || 'MedianFinder';
                const operations = extractOperations(this.testCases, className);
                files[`${className}.py`] = this.code;
                files['Solution.py'] = generatePythonClassSolution(className, problemData.params, problemData.outputType, operations);
            } else {
                files['Solution.py'] = this.code;
            }
            files['main.py'] = runnerCode;

            this.local = await LocalWorkspace.forLanguage('python');
            if (this.local) {
                await this.local.writeFiles(files);
                this.prepared = true;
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
            for (const [name, content] of Object.entries(files)) pack.entry({ name }, Buffer.from(content));
            pack.finalize();
            await this.container.putArchive(pack as any, { path: '/app' });

            await ProgramRunner.ensureTimeInstalled(this.container);
            this.prepared = true;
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
        if (this.prepared && this.local) return this.runLocal(this.local);
        if (!this.prepared || !this.container) throw new Error('PythonRunner: not prepared. Call compile() first.');
        try {
            const exec = await this.container.exec({
                Cmd: ['/bin/sh', '-c', ProgramRunner.wrapWithMetrics('python -B -u main.py')],
                AttachStdout: true,
                AttachStderr: true,
                WorkingDir: '/app',
                Env: ['PYTHONDONTWRITEBYTECODE=1']
            } as any);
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
                await ContainerPool.release(pythonImage, this.container);
                this.container = null;
            }
            this.prepared = false;
        }
    }

    private async runLocal(ws: LocalWorkspace): Promise<string[]> {
        try {
            const r = await ws.exec('python', ['-B', '-u', 'main.py'], Number(EXECUTION_TIMEOUT_SECONDS));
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
            this.prepared = false;
        }
    }
}
