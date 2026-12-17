import { phpImage, generatePhpRunner, generatePhpInteractiveRunner, generatePhpClassSolution, phpGetTypeImports, phpListNodeClass, phpTreeNodeClass, phpGraphNodeClass } from "$lib/utils/phpUtil";
import { getInteractive } from "$lib/utils/interactiveUtil";
import { ensureImageAvailable, EXECUTION_TIMEOUT_SECONDS, LINUX_TIMEOUT_CODE, TIMEOUT_MESSAGE, extractOperations, type Param } from "$lib/utils/util";
import Dockerode from "dockerode";
import fs from 'fs/promises';
import tar from 'tar-stream';
import { resolveProblemFile } from "$lib/server/contentPaths";
import { ProgramRunner, RunnerCrashError } from "./ProgramRunner";
import ContainerPool from "./ContainerPool";
import { LocalWorkspace } from "./LocalWorkspace";
import { cojudgeContainerLabels } from "$lib/server/containerSession";

const docker = new Dockerode();

function stripPhpTag(code: string): string {
    return code.replace(/^\s*<\?php\s?/, '');
}

/** PHP CLI flags shared by Docker and local runs: diagnostics go to stderr. */
const PHP_RUN_ARGS = ['-d', 'display_errors=stderr', 'main.php'];

export class PhpRunner extends ProgramRunner {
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
                ? generatePhpInteractiveRunner(
                    problemData.functionName, this.testCases, interactive
                )
                : generatePhpRunner(
                    problemData.functionName, problemData.params, this.testCases, problemData.outputType, problemData.checkGraphClone, problemData.classProblem?.userClassName
                );

            const typeImports = phpGetTypeImports(problemData.params, problemData.outputType);
            const prefix = `<?php\n${typeImports ? typeImports + '\n' : ''}`;
            const userCode = prefix + stripPhpTag(this.code);

            const files: Record<string, string> = {
                'ListNode.php': phpListNodeClass,
                'TreeNode.php': phpTreeNodeClass,
                'GraphNode.php': phpGraphNodeClass
            };
            if (problemData.classProblem) {
                const className = problemData.classProblem.userClassName || 'MedianFinder';
                files[`${className}.php`] = userCode;
                files['Solution.php'] = generatePhpClassSolution(className, problemData.params, problemData.outputType, extractOperations(this.testCases, className));
            } else {
                files['Solution.php'] = userCode;
            }
            files['main.php'] = runnerCode;
            // Syntax-check user code early for a clear error message
            const lintTarget = problemData.classProblem ? `${problemData.classProblem.userClassName || 'MedianFinder'}.php` : 'Solution.php';

            this.local = await LocalWorkspace.forLanguage('php');
            if (this.local) {
                await this.local.writeFiles(files);
                const lint = await this.local.exec('php', ['-l', lintTarget], Number(EXECUTION_TIMEOUT_SECONDS));
                if (lint.exitCode !== 0) {
                    throw new Error(lint.exitCode === LINUX_TIMEOUT_CODE ? TIMEOUT_MESSAGE : `Compilation failed:\n${lint.stderr || lint.stdout}`);
                }
                this.prepared = true;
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
            for (const [name, content] of Object.entries(files)) pack.entry({ name }, Buffer.from(content));
            pack.finalize();
            await this.container.putArchive(pack as any, { path: '/app' });

            const lintExec = await this.container.exec({
                Cmd: ['/bin/sh', '-c', `php -l ${lintTarget}`],
                AttachStdout: true,
                AttachStderr: true
            });
            const lintStream: any = await lintExec.start({ hijack: true, stdin: false });
            let lintOut = '';
            let lintErr = '';
            await new Promise((resolve, reject) => {
                (this.container as any).modem.demuxStream(
                    lintStream,
                    { write: (chunk: any) => (lintOut += chunk.toString()) },
                    { write: (chunk: any) => (lintErr += chunk.toString()) }
                );
                lintStream.on('end', resolve);
                lintStream.on('error', reject);
            });
            const lintInspect = await lintExec.inspect();
            if (lintInspect.ExitCode !== 0) {
                throw new Error(`Compilation failed:\n${lintErr || lintOut}`);
            }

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
        if (!this.prepared || !this.container) throw new Error('PhpRunner: not prepared. Call compile() first.');
        try {
            // PHP CLI prints errors (fatal errors, uncaught exceptions, warnings)
            // to stdout by default. Send them to stderr so a crash shows the
            // actual error text, as other languages do, and so diagnostics
            // never mix with the test outputs parsed from stdout.
            const exec = await this.container.exec({
                Cmd: ['/bin/sh', '-c', ProgramRunner.wrapWithMetrics(['php', ...PHP_RUN_ARGS].join(' '))],
                AttachStdout: true,
                AttachStderr: true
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
                await ContainerPool.release(phpImage, this.container);
                this.container = null;
            }
            this.prepared = false;
        }
    }

    private async runLocal(ws: LocalWorkspace): Promise<string[]> {
        try {
            const r = await ws.exec('php', PHP_RUN_ARGS, Number(EXECUTION_TIMEOUT_SECONDS));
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
