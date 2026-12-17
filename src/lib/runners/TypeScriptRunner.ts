import { tsImage, generateTypeScriptRunner, generateTypeScriptInteractiveRunner, tsJudgeClass, tsGetTypeImports, tsListNodeClass, tsTreeNodeClass, tsGraphNodeClass } from "$lib/utils/tsUtil";
import { getInteractive, judgeFileForKind } from "$lib/utils/interactiveUtil";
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

/**
 * Local runs use Bun (runtime-typescript plugin), which strips types like tsx
 * does in Docker. --no-install: an unknown import fails instead of fetching.
 */
export const LOCAL_BUN_ARGS = ['--no-install', 'main.ts'];

export class TypeScriptRunner extends ProgramRunner {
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

            const hasMarker = false; // TypeScript doesn't use Marker.java pattern
            const interactive = getInteractive(problemData);
            const runnerCode = interactive
                ? generateTypeScriptInteractiveRunner(
                    problemData.functionName, this.testCases, interactive
                )
                : generateTypeScriptRunner(
                    problemData.functionName, problemData.params, this.testCases, problemData.outputType, problemData.checkGraphClone, problemData.classProblem?.userClassName
                );

            const typeImports = tsGetTypeImports(problemData.params, problemData.outputType);
            const prefix = typeImports ? typeImports + '\n' : '';

            const files: Record<string, string> = {
                'ListNode.ts': tsListNodeClass,
                'TreeNode.ts': tsTreeNodeClass,
                'GraphNode.ts': tsGraphNodeClass
            };
            if (interactive) {
                const kind = problemData.interactive?.kind ?? 'guess-word';
                files[judgeFileForKind(kind, 'typescript')!] = tsJudgeClass(kind);
            }
            if (problemData.classProblem) {
                const className = problemData.classProblem.userClassName || 'MedianFinder';
                files[`${className}.ts`] = prefix + this.code;
                files['Solution.ts'] = prefix + generateTypeScriptClassSolution(className, problemData.params, problemData.outputType, extractOperations(this.testCases, className));
            } else {
                files['Solution.ts'] = prefix + this.code;
            }
            files['main.ts'] = runnerCode;

            this.local = await LocalWorkspace.forLanguage('typescript');
            if (this.local) {
                await this.local.writeFiles(files);
                this.prepared = true;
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
            for (const [name, content] of Object.entries(files)) pack.entry({ name }, Buffer.from(content));
            pack.finalize();
            await this.container.putArchive(pack as any, { path: '/app' });

            await Promise.all([
                ProgramRunner.ensureTimeInstalled(this.container),
                TypeScriptRunner.ensureTsx(this.container)
            ]);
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

    private static readonly TSX_DIR = '/opt/cojudge-tsx';
    /**
     * Prefer the per-container tsx install; fall back to `npx --yes tsx`
     * (previous behaviour) if it is missing. `npx` resolves the package on
     * every call (~1s even when cached) and, on a fresh container, downloads
     * it inside the execution timeout window.
     */
    static readonly TSX_CMD = `sh -c 'if [ -x ${TypeScriptRunner.TSX_DIR}/node_modules/.bin/tsx ]; then exec ${TypeScriptRunner.TSX_DIR}/node_modules/.bin/tsx main.ts; else exec npx --yes tsx main.ts; fi'`;

    /**
     * Provision tsx in the background (never awaited): offline or on the very
     * first run the command falls back to `npx --yes tsx` exactly as before;
     * once the sidecar install has been cached, containers get tsx injected.
     */
    static async ensureTsx(container: Dockerode.Container): Promise<void> {
        await ProgramRunner.provisionTool(container, {
            name: 'tsx',
            probe: `[ -x ${TypeScriptRunner.TSX_DIR}/node_modules/.bin/tsx ]`,
            install: `timeout 110 npm install --silent --no-audit --no-fund --fetch-retries=0 --fetch-timeout=15000 --prefix ${TypeScriptRunner.TSX_DIR} tsx >/dev/null 2>&1`,
            harvestPath: TypeScriptRunner.TSX_DIR,
            extractTo: '/opt',
            installTimeoutMs: 120000,
            background: true
        });
    }

    async run(): Promise<string[]> {
        if (this.prepared && this.local) return this.runLocal(this.local);
        if (!this.prepared || !this.container) throw new Error('TypeScriptRunner: not prepared. Call compile() first.');
        try {
            const exec = await this.container.exec({
                Cmd: ['/bin/sh', '-c', ProgramRunner.wrapWithMetrics(TypeScriptRunner.TSX_CMD)],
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
                await ContainerPool.release(tsImage, this.container);
                this.container = null;
            }
            this.prepared = false;
        }
    }

    private async runLocal(ws: LocalWorkspace): Promise<string[]> {
        try {
            const r = await ws.exec('bun', LOCAL_BUN_ARGS, Number(EXECUTION_TIMEOUT_SECONDS));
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

export function generateTypeScriptClassSolution(className: string, params?: Param[], outputType?: string, operations?: string[]): string {
    const importLine = `import { ${className} } from './${className}';`;
    // Stateful flip/reset design (e.g. Random Flip Matrix as FlipMatrix):
    // constructor takes (m, n) from values[i]; flip() returns [r, c].
    if (operations && operations.includes('flip')) {
        return `
${importLine}
export class Solution {
    solve(operations: string[], values: number[][]): string[] {
        const result: string[] = [];
        let obj: any = null;
        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];
            if (op === "${className}") {
                obj = new ${className}(values[i][0], values[i][1]);
                result.push("null");
            } else if (op === "flip") {
                const c = obj.flip();
                result.push("[" + c[0] + "," + c[1] + "]");
            } else if (op === "reset") {
                obj.reset();
                result.push("null");
            }
        }
        return result;
    }
}`;
    }
    // Class-design problems: constructor args and value-returning methods.
    if (className === 'Shuffler') {
        return `
${importLine}
export class Solution {
    solve(operations: string[], values: number[][]): string[] {
        const result: string[] = [];
        let obj: any = null;
        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];
            if (op === "Shuffler") {
                obj = new Shuffler(values[i]);
                result.push("null");
            } else if (op === "shuffle") {
                result.push("[" + obj.shuffle().join(",") + "]");
            } else if (op === "reset") {
                result.push("[" + obj.reset().join(",") + "]");
            }
        }
        return result;
    }
}`;
    }
    if (className === 'RandPoint') {
        return `
${importLine}
export class Solution {
    solve(operations: string[], values: number[][]): string[] {
        const result: string[] = [];
        let obj: any = null;
        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];
            if (op === "RandPoint") {
                obj = new RandPoint(values[i][0], values[i][1], values[i][2]);
                result.push("null");
            } else if (op === "randPoint") {
                const p = obj.randPoint();
                result.push("[" + p[0] + "," + p[1] + "]");
            }
        }
        return result;
    }
}`;
    }
    if (className === 'WeightedPicker') {
        return `
${importLine}
export class Solution {
    solve(operations: string[], values: number[][]): string[] {
        const result: string[] = [];
        let obj: any = null;
        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];
            if (op === "WeightedPicker") {
                obj = new WeightedPicker(values[i]);
                result.push("null");
            } else if (op === "pickIndex") {
                result.push(String(obj.pickIndex()));
            }
        }
        return result;
    }
}`;
    }
    if (className === 'RandomPickIndex') {
        return `
${importLine}
export class Solution {
    solve(operations: string[], values: number[][]): string[] {
        const result: string[] = [];
        let obj: any = null;
        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];
            if (op === "RandomPickIndex") {
                obj = new RandomPickIndex(values[i]);
                result.push("null");
            } else if (op === "pick") {
                result.push(String(obj.pick(values[i][0])));
            }
        }
        return result;
    }
}`;
    }
    if (className === 'TwoSum') {
        return `
${importLine}
export class Solution {
    solve(operations: string[], values: number[][]): string[] {
        const result: string[] = [];
        let obj: any = null;
        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];
            if (op === "TwoSum") {
                obj = new TwoSum();
                result.push("null");
            } else if (op === "add") {
                obj.add(values[i][0]);
                result.push("null");
            } else if (op === "find") {
                result.push(String(obj.find(values[i][0])).toLowerCase());
            }
        }
        return result;
    }
}`;
    }
    if (className === 'MaxStack') {
        return `
${importLine}
export class Solution {
    solve(operations: string[], values: number[][]): string[] {
        const result: string[] = [];
        let obj: any = null;
        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];
            if (op === "MaxStack") {
                obj = new MaxStack();
                result.push("null");
            } else if (op === "push") {
                obj.push(values[i][0]);
                result.push("null");
            } else if (op === "pop") {
                result.push(String(obj.pop()));
            } else if (op === "top") {
                result.push(String(obj.top()));
            } else if (op === "peekMax") {
                result.push(String(obj.peekMax()));
            } else if (op === "popMax") {
                result.push(String(obj.popMax()));
            }
        }
        return result;
    }
}`;
    }
    if (className === 'MyHashSet') {
        return `
${importLine}
export class Solution {
    solve(operations: string[], values: number[][]): string[] {
        const result: string[] = [];
        let obj: any = null;
        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];
            if (op === "MyHashSet") {
                obj = new MyHashSet();
                result.push("null");
            } else if (op === "add") {
                obj.add(values[i][0]);
                result.push("null");
            } else if (op === "remove") {
                obj.remove(values[i][0]);
                result.push("null");
            } else if (op === "contains") {
                result.push(String(obj.contains(values[i][0])).toLowerCase());
            }
        }
        return result;
    }
}`;
    }
    if (className === 'HitCounter') {
        return `
${importLine}
export class Solution {
    solve(operations: string[], values: number[][]): string[] {
        const result: string[] = [];
        let obj: any = null;
        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];
            if (op === "HitCounter") {
                obj = new HitCounter();
                result.push("null");
            } else if (op === "hit") {
                obj.hit(values[i][0]);
                result.push("null");
            } else if (op === "getHits") {
                result.push(String(obj.getHits(values[i][0])));
            }
        }
        return result;
    }
}`;
    }
    if (className === 'StockSpanner') {
        return `
${importLine}
export class Solution {
    solve(operations: string[], values: number[][]): string[] {
        const result: string[] = [];
        let obj: any = null;
        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];
            if (op === "StockSpanner") {
                obj = new StockSpanner();
                result.push("null");
            } else if (op === "next") {
                result.push(String(obj.next(values[i][0])));
            }
        }
        return result;
    }
}`;
    }
    if (className === 'RandomizedSet' || className === 'RandomizedCollection') {
        return `
${importLine}
export class Solution {
    solve(operations: string[], values: number[][]): string[] {
        const result: string[] = [];
        let obj: any = null;
        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];
            if (op === "${className}") {
                obj = new ${className}();
                result.push("null");
            } else if (op === "insert") {
                result.push(String(obj.insert(values[i][0])).toLowerCase());
            } else if (op === "remove") {
                result.push(String(obj.remove(values[i][0])).toLowerCase());
            } else if (op === "getRandom") {
                result.push(String(obj.getRandom()));
            }
        }
        return result;
    }
}`;
    }
    if (className === 'MyHashMap') {
        return `
${importLine}
export class Solution {
    solve(operations: string[], values: number[][]): string[] {
        const result: string[] = [];
        let obj: any = null;
        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];
            if (op === "MyHashMap") {
                obj = new MyHashMap();
                result.push("null");
            } else if (op === "put") {
                obj.put(values[i][0], values[i][1]);
                result.push("null");
            } else if (op === "get") {
                result.push(String(obj.get(values[i][0])));
            } else if (op === "remove") {
                obj.remove(values[i][0]);
                result.push("null");
            }
        }
        return result;
    }
}`;
    }
    if (params && params.length > 0 && params[0]?.type === 'tree_node') {
        return `
${importLine}
export class Solution {
    solve(root: TreeNode | null): TreeNode | null {
        const ser = new ${className}();
        const deser = new ${className}();
        return deser.deserialize(ser.serialize(root));
    }
}`;
    }
    if (params && params.length === 1 && params[0]?.type === 'string' && params[0]?.name === 'data') {
        return `
${importLine}
export class Solution {
    solve(data: string): string[] {
        const codec = new ${className}();
        const binA = codec.encode(data);
        const binB = codec.encode(data);
        const nary = codec.decode(binA);
        return [binA, binB, nary];
    }
}`;
    }
    if (params && params.length === 1 && params[0]?.type === 'string_array' && params[0]?.name === 'urls') {
        return `
${importLine}
export class Solution {
    solve(urls: string[]): string[] {
        const codec = new ${className}();
        const result: string[] = [];
        for (const url of urls) {
            const shortA = codec.encode(url);
            const shortB = codec.encode(url);
            const decoded = codec.decode(shortA);
            result.push(shortA, shortB, decoded);
        }
        return result;
    }
}`;
    }
    if (params && params.length === 1 && params[0]?.type === 'string_array') {
        return `
${importLine}
export class Solution {
    solve(strs: string[]): string[] {
        const codec = new ${className}();
        const encoded = codec.encode(strs);
        return codec.decode(encoded);
    }
}`;
    }
    return `
${importLine}
export class Solution {
    solve(operations: string[], values: any[]): string[] {
        const result: string[] = [];
        let obj: any = null;
        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];
            if (op === "${className}") {
                obj = new ${className}();
                result.push("null");
            } else if (op === "addNum") {
                obj.addNum(values[i][0]);
                result.push("null");
            } else if (op === "findMedian") {
                const med = obj.findMedian();
                if (med === Math.floor(med)) {
                    result.push(med.toFixed(0) + ".0");
                } else {
                    result.push(med.toString());
                }
            } else if (op === "addWord") {
                obj.addWord(values[i]);
                result.push("null");
            } else if (op === "insert") {
                obj.insert(values[i]);
                result.push("null");
            } else if (op === "search") {
                result.push(obj.search(values[i]).toString().toLowerCase());
            } else if (op === "startsWith") {
                result.push(obj.startsWith(values[i]).toString().toLowerCase());
            }
        }
        return result;
    }
}`;
}
