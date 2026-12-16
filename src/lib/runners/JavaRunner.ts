import { JAVAC, LOCAL_JAVAC_ARGS, LOCAL_JAVA_ARGS, generateJavaRunner, generateJavaRunnerWithMarker, generateJavaClassSolution, generateJavaInteractiveRunner, generateJavaInteractiveRunnerWithMarker, javaJudgeClass, javaImage, javaListNodeClass, javaTreeNodeClass, javaGraphNodeClass } from "$lib/utils/javaUtil";
import { getInteractive, judgeFileForKind } from "$lib/utils/interactiveUtil";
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

export class JavaRunner extends ProgramRunner {
    private container: Dockerode.Container | null = null;
    private local: LocalWorkspace | null = null;
    private compiled = false;
    private useMarker = false;

    constructor(problemId: string, testCases: any[], code: string) {
        super(problemId, testCases, code);
    }

    async compile(): Promise<void> {
        try {
            const problemPath = await resolveProblemFile(this.problemId, 'metadata.json');
            const problemContent = await fs.readFile(problemPath, 'utf-8');
            const problemData = JSON.parse(problemContent);

            let runnerCode: string;
            const markerPath = await resolveProblemFile(this.problemId, 'Marker.java');
            let hasMarker = false;
            try {
                await fs.access(markerPath);
                hasMarker = true;
            } catch {}

            if (hasMarker) {
                this.useMarker = true;
                const interactive = getInteractive(problemData);
                if (interactive) {
                    runnerCode = generateJavaInteractiveRunnerWithMarker(
                        problemData.functionName, problemData.params, this.testCases, interactive
                    );
                } else {
                    runnerCode = generateJavaRunnerWithMarker(
                        problemData.functionName, problemData.params, this.testCases, problemData.outputType, problemData.checkGraphClone
                    );
                }
            } else {
                const interactive = getInteractive(problemData);
                if (interactive) {
                    runnerCode = generateJavaInteractiveRunner(
                        problemData.functionName, this.testCases, interactive
                    );
                } else {
                    runnerCode = generateJavaRunner(
                        problemData.functionName, problemData.params, this.testCases, problemData.outputType, problemData.checkGraphClone
                    );
                }
            }

            const files: Record<string, string> = {
                'ListNode.java': javaListNodeClass,
                'TreeNode.java': javaTreeNodeClass,
                'GraphNode.java': javaGraphNodeClass
            };
            if (getInteractive(problemData)) {
                const kind = problemData.interactive?.kind ?? 'guess-word';
                files[judgeFileForKind(kind, 'java')!] = javaJudgeClass(kind);
            }
            if (hasMarker) {
                files['Marker.java'] = await fs.readFile(markerPath, 'utf-8');
            }
            if (problemData.classProblem) {
                const className = problemData.classProblem.userClassName || 'MedianFinder';
                const operations = extractOperations(this.testCases, className);
                files[`${className}.java`] = this.code;
                files['Solution.java'] = generateJavaClassSolution(className, problemData.params, problemData.outputType, operations);
            } else {
                files['Solution.java'] = this.code;
            }
            files['Main.java'] = runnerCode;

            this.local = await LocalWorkspace.forLanguage('java');
            if (this.local) {
                await this.local.writeFiles(files);
                const r = await this.local.exec('javac', [...LOCAL_JAVAC_ARGS, ...(await this.local.listFiles('.java'))], Number(EXECUTION_TIMEOUT_SECONDS));
                if (r.exitCode === LINUX_TIMEOUT_CODE) throw new Error(TIMEOUT_MESSAGE);
                if (r.exitCode !== 0) throw new Error(r.stderr || r.stdout);
                this.compiled = true;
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
            for (const [name, content] of Object.entries(files)) pack.entry({ name }, Buffer.from(content));
            pack.finalize();
            await this.container.putArchive(pack as any, { path: '/app' });

            await ProgramRunner.ensureTimeInstalled(this.container);

            const exec = await this.container.exec({
                Cmd: ['/bin/sh', '-c', `${JAVAC} *.java`],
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
                throw new Error(stderr || stdout);
            }
            this.compiled = true;
        } catch (e) {
            if (this.local) {
                await this.local.dispose();
                this.local = null;
            } else if (this.container) {
                await ContainerPool.markForCleanup(this.container);
            }
            this.container = null;
            throw e;
        }
    }

    async run(): Promise<string[]> {
        if (this.compiled && this.local) return this.runLocal(this.local);
        if (!this.compiled || !this.container) throw new Error('JavaRunner: not compiled. Call compile() first.');
        try {
            const exec = await this.container.exec({
                Cmd: ['/bin/sh', '-c', ProgramRunner.wrapWithMetrics('java Main')],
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
                await ContainerPool.release(javaImage, this.container);
                this.container = null;
            }
            this.compiled = false;
        }
    }

    private async runLocal(ws: LocalWorkspace): Promise<string[]> {
        try {
            const r = await ws.exec('java', [...LOCAL_JAVA_ARGS, 'Main'], Number(EXECUTION_TIMEOUT_SECONDS));
            this.lastRunMetrics = { executionTimeMs: r.elapsedMs, memoryKB: 0 };
            if (r.exitCode === LINUX_TIMEOUT_CODE) throw new Error(TIMEOUT_MESSAGE);
            if (r.exitCode !== 0) throw new RunnerCrashError(r.stderr || r.stdout, r.stdout);
            const stdout = this.parseInternalTiming(r.stdout);
            return stdout.split('---\n').filter(res => res.trim() !== '');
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
