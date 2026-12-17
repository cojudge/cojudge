import { PlaygroundRunner, PlaygroundCppRunner, PlaygroundCSharpRunner, PlaygroundGoRunner, PlaygroundJavaRunner, PlaygroundPhpRunner, PlaygroundPythonRunner, PlaygroundRustRunner, PlaygroundTypeScriptRunner } from '$lib/runners/PlaygroundRunners';
import { startDebugSession, getDebugState } from '$lib/runners/DebugRunner';
import { TIMEOUT_MESSAGE, type JobStatus } from '$lib/utils/util';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

type RunResult = {
    output: string | null;
    logs: string;
    error: string | null;
};

type RunJob = {
    id: string;
    status: JobStatus;
    createdAt: number;
    result?: RunResult;
    timeout?: boolean;
    error?: string;
};

const jobs: Map<string, RunJob> = new Map();

function genId() {
    const g: any = globalThis as any;
    if (g.crypto && typeof g.crypto.randomUUID === 'function') return g.crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function executeRun(language: string, code: string, job: RunJob, stdin: string = '') {
    let runner: PlaygroundRunner | null = null;
    try {
        if (language === 'java') {
            runner = new PlaygroundJavaRunner(code);
        } else if (language === 'python') {
            runner = new PlaygroundPythonRunner(code);
        } else if (language === 'cpp') {
            runner = new PlaygroundCppRunner(code);
        } else if (language === 'csharp') {
            runner = new PlaygroundCSharpRunner(code);
        } else if (language === 'rust') {
            runner = new PlaygroundRustRunner(code);
        } else if (language === 'go') {
            runner = new PlaygroundGoRunner(code);
        } else if (language === 'typescript') {
            runner = new PlaygroundTypeScriptRunner(code);
        } else if (language === 'php') {
            runner = new PlaygroundPhpRunner(code);
        }
        if (!runner) {
            throw new Error(`${language} is not supported yet`);
        }

        job.status = 'preparing';
        await runner.compile();
        job.status = 'running';
        const rawOutput = await runner.run(stdin);

        job.result = {
            output: rawOutput.output,
            logs: rawOutput.logs,
            error: null
        };
        job.status = 'completed';
    } catch (error: any) {
        if (error && error.toString && error.toString().indexOf(TIMEOUT_MESSAGE) !== -1) {
            job.timeout = true;
            job.status = 'completed';
        } else {
            job.error = `Execution failed: details: ${error}`;
            job.status = 'error';
        }
    } finally {
        await runner?.dispose().catch(() => {});
    }
}

export const POST: RequestHandler = async ({ request }) => {
    const { language, code, debugLines, stdin } = await request.json();

    if (debugLines && Array.isArray(debugLines) && debugLines.length > 0) {
        try {
            const jobId = await startDebugSession(language, code, debugLines.map(Number), typeof stdin === 'string' ? stdin : '');
            const state = await getDebugState(jobId);
            return json({ jobId, debug: true, state });
        } catch (e: any) {
            return json({ error: e.message || 'Failed to start debug session' }, { status: 400 });
        }
    }

    const id = genId();
    const job: RunJob = { id, status: 'pending', createdAt: Date.now() };
    jobs.set(id, job);
    executeRun(language, code, job, typeof stdin === 'string' ? stdin : '');
    return json({ jobId: id, debug: false });
};

export const GET: RequestHandler = async ({ url }) => {
    const jobId = url.searchParams.get('jobId') || '';
    const job = jobs.get(jobId);
    if (!job) {
        return json({ error: 'Job not found' }, { status: 404 });
    }
    if (job.status === 'pending' || job.status === 'running' || job.status === 'preparing') {
        return json({ ready: false, status: job.status });
    }
    if (job.timeout) {
        return json({ ready: true, timeout: true });
    }
    if (job.status === 'error') {
        return json({ ready: true, error: job.error || 'Execution failed' }, { status: 400 });
    }
    return json({ ready: true, ...job.result });
};
