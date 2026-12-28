import { duelEngine, selectedEngine } from '$lib/server/duelEngine';
import { guestRoom, guestSafeError } from '$lib/server/duelShare';
import { getDuel } from '$lib/server/duel';
import { duelsEnabled } from '$lib/server/duelsEnabled';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import fs from 'fs/promises';
import { GRADER_MISSING_MESSAGE } from '$lib/server/grader';
import { getMarkerResponses, prepareMarker, type PreparedMarker } from '../../../lib/markerRunner';
import { ensureUserContentSeeded, resolveProblemFile } from '$lib/server/contentPaths';
import { ProgramRunner } from '$lib/runners/ProgramRunner';
import { judgeSql } from '$lib/server/sqlProblem';
import { JavaRunner } from '$lib/runners/JavaRunner';
import { PythonRunner } from '$lib/runners/PythonRunner';
import { CppRunner } from '$lib/runners/CppRunner';
import { CSharpRunner } from '$lib/runners/CSharpRunner';
import { RustRunner } from '$lib/runners/RustRunner';
import { GoRunner } from '$lib/runners/GoRunner';
import { PhpRunner } from '$lib/runners/PhpRunner';
import { TypeScriptRunner } from '$lib/runners/TypeScriptRunner';
import { startDebugSession, startProblemDebugSession, getDebugState } from '$lib/runners/DebugRunner';
import { TIMEOUT_MESSAGE, annotateCrashSignal, type JobStatus } from '$lib/utils/util';
import { STDIO_PARAM, expectedOutputsFor, isStdioProblem, judgeStdio, loadChecker, timeLimitSeconds, toPanelResult } from '$lib/server/stdioProblem';

type RunSuccess = Array<{
    output: string | null;
    logs: string;
    isCorrect: boolean;
    correctAnswer: any;
    error: string | null;
    [key: string]: any;
}>;

type RunJob = {
    room?: string;
    id: string;
    status: JobStatus;
    createdAt: number;
    results?: RunSuccess;
    timeout?: boolean;
    error?: string;
    /** 0-based index into the requested testCases of the test that crashed the runner, if any. */
    crashedTestIndex?: number;
    executionTimeMs?: number;
    memoryKB?: number;
};

const jobs: Map<string, RunJob> = new Map();

function genId() {
    const g: any = globalThis as any;
    if (g.crypto && typeof g.crypto.randomUUID === 'function') return g.crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isJavaLanguage(language: string): boolean {
    return language === 'java';
}

async function judgeRawResults(rawResults: string[], testCases: any[], problemData: any, problemId: string, language: string, preparedMarker: PreparedMarker | null = null): Promise<RunSuccess> {
    // Check if this is a merged marker result (Java with Marker.java)
    const hasMergedMarker = isJavaLanguage(language) &&
        rawResults.length > 0 &&
        rawResults[0].includes(':::VERDICT:::');

    if (hasMergedMarker) {
        // Parse merged output format: :::RESULT:::, :::VERDICT:::, :::ANSWER:::
        const finalResponse: RunSuccess = rawResults.map((chunk, index) => {
            try {
                const lines = (chunk || '').split('\n');
                const errorLine = lines.find((l) => l.startsWith(':::ERROR:::'));
                if (errorLine) {
                    const errMsg = errorLine.slice(':::ERROR:::'.length).trim();
                    return {
                        ...(testCases[index] || {}),
                        output: errMsg,
                        logs: errMsg,
                        isCorrect: false,
                        correctAnswer: '',
                        error: errMsg
                    };
                }
                const resultLine = lines.find((l) => l.startsWith(':::RESULT:::'));
                const verdictLine = lines.find((l) => l.startsWith(':::VERDICT:::'));
                const answerLine = lines.find((l) => l.startsWith(':::ANSWER:::'));

                const output = resultLine ? resultLine.slice(':::RESULT:::'.length).trim() : (chunk || '').trim();
                const isCorrect = verdictLine ? verdictLine.slice(':::VERDICT:::'.length).trim() === 'true' : false;
                const correctAnswer = answerLine ? answerLine.slice(':::ANSWER:::'.length).trim() : '';
                const logs = lines
                    .filter((l) =>
                        !l.startsWith(':::RESULT:::') &&
                        !l.startsWith(':::VERDICT:::') &&
                        !l.startsWith(':::ANSWER:::')
                    )
                    .filter((l) => l.trim().length > 0)
                    .join('\n');

                return {
                    ...(testCases[index] || {}),
                    output,
                    logs,
                    isCorrect,
                    correctAnswer,
                    error: null
                };
            } catch {
                return {
                    ...(testCases[index] || {}),
                    output: (chunk || '').trim(),
                    logs: '',
                    isCorrect: false,
                    correctAnswer: '',
                    error: null
                };
            }
        });

        return finalResponse;
    } else {
        // Standard flow: parse output and call marker separately
        const parsed = rawResults.map((chunk) => {
            try {
                const lines = (chunk || '').split('\n');
                const errorLine = lines.find((l) => l.startsWith(':::ERROR:::'));
                if (errorLine) {
                    const errMsg = errorLine.slice(':::ERROR:::'.length).trim();
                    return { output: errMsg, logs: errMsg, error: true };
                }
                const idx = lines.findIndex((l) => l.startsWith(':::RESULT:::'));
                if (idx === -1) {
                    return { output: (chunk || '').trim(), logs: '' };
                }
                // NOTE: the value may itself span multiple lines (e.g. strings
                // containing newlines), so everything from the RESULT line to
                // the end of the chunk belongs to the output. Harness output
                // (TIME/RESULT) is always printed last, so user logs can only
                // appear before it. Only the single trailing empty artifact
                // of the final newline is dropped - all other whitespace
                // (including leading/trailing spaces) is significant.
                const rawParts = [lines[idx].slice(':::RESULT:::'.length), ...lines.slice(idx + 1)];
                if (rawParts.length > 0 && rawParts[rawParts.length - 1] === '') rawParts.pop();
                const output = rawParts.join('\n');
                const logs = lines
                    .filter((_, i) => i < idx)
                    .filter((l) => l.trim().length > 0)
                    .join('\n');
                return { output, logs };
            } catch {
                return { output: (chunk || '').trim(), logs: '' };
            }
        });

        const onlyOutputs = parsed.map((p) => p.output);
        // For error cases, use the input adjList as placeholder output to get correctAnswer from marker
        const markerOutputs = onlyOutputs.map((o, i) => {
            if (parsed[i]?.error) {
                const tc = testCases[i];
                return tc.adjList || tc.input || '[]';
            }
            return o;
        });
        let markerResponses: any[];
        try {
            markerResponses = await getMarkerResponses(
                problemId,
                problemData.functionName,
                problemData.params,
                testCases,
                markerOutputs,
                problemData.outputType,
                preparedMarker
            );
        } catch (e: any) {
            // No grader at all is not a wrong answer: surface it as the run error.
            if (e?.message === GRADER_MISSING_MESSAGE) throw e;
            markerResponses = testCases.map(() => ({
                actualAnswer: '',
                correctAnswer: '',
                isCorrect: false
            }));
        }

        const finalResponse: RunSuccess = testCases.map((tc: any, index: number) => ({
            ...tc,
            output: parsed[index]?.output ?? 'No output',
            logs: parsed[index]?.logs ?? '',
            isCorrect: parsed[index]?.error ? false : (markerResponses[index]?.isCorrect ?? false),
            correctAnswer: markerResponses[index]?.correctAnswer ?? '',
            error: parsed[index]?.error ? 'invalid clone - same object' : null
        }));

        return finalResponse;
    }
}

async function executeRun(problemId: string, language: string, code: string, testCases: any[], job: RunJob) {
    let problemData: any = null;
    let preparedMarker: PreparedMarker | null = null;
    try {
        await ensureUserContentSeeded();
        const problemPath = await resolveProblemFile(problemId, 'metadata.json');
        const problemContent = await fs.readFile(problemPath, 'utf-8');
        problemData = JSON.parse(problemContent);
        if (problemData.mode === 'sql') {
            job.results = await judgeSql(problemId, language, code, testCases ?? []);
            job.status = 'completed';
            return;
        }

        if (isStdioProblem(problemData)) {
            await executeStdioRun(problemId, problemData, language, code, testCases, job);
            return;
        }

        let programRunner: ProgramRunner | null = null;
        if (language === 'java') {
            programRunner = new JavaRunner(problemId, testCases, code);
        } else if (language === 'python') {
            programRunner = new PythonRunner(problemId, testCases, code);
        } else if (language === 'cpp') {
            programRunner = new CppRunner(problemId, testCases, code);
        } else if (language === 'csharp') {
            programRunner = new CSharpRunner(problemId, testCases, code);
        } else if (language === 'rust') {
            programRunner = new RustRunner(problemId, testCases, code);
        } else if (language === 'go') {
            programRunner = new GoRunner(problemId, testCases, code);
        } else if (language === 'typescript') {
            programRunner = new TypeScriptRunner(problemId, testCases, code);
        } else if (language === 'php') {
            programRunner = new PhpRunner(problemId, testCases, code);
        }
        if (!programRunner) {
            throw new Error(`${language} is not supported yet`);
        }

        // Non-Java results are judged by the Java Marker in a separate
        // container; compile it while the user's program compiles and runs.
        if (!isJavaLanguage(language)) {
            preparedMarker = prepareMarker(problemId, problemData.functionName, problemData.params, testCases, problemData.outputType);
        }

        job.status = 'preparing';
        await programRunner.compile();
        job.status = 'running';
        const rawResults = await programRunner.run();
        if (programRunner.lastRunMetrics) {
            job.executionTimeMs = programRunner.lastRunMetrics.executionTimeMs;
            job.memoryKB = programRunner.lastRunMetrics.memoryKB;
        }

        job.status = 'judging';
        const marker = preparedMarker;
        preparedMarker = null;
        job.results = await judgeRawResults(rawResults, testCases, problemData, problemId, language, marker);
        job.status = 'completed';
    } catch (error: any) {
        // Not judged (compile error, TLE, crash): free the marker container.
        // The crash path below re-judges a test prefix with a fresh marker.
        preparedMarker?.dispose();
        preparedMarker = null;
        if (error && error.toString && error.toString().indexOf(TIMEOUT_MESSAGE) !== -1) {
            job.timeout = true;
            job.status = 'completed';
        } else {
            const message = annotateCrashSignal(error.message || String(error));
            const partial = ProgramRunner.crashStdout(error);
            // A crash kills the whole runner, but tests before it already
            // printed their `---`-delimited chunks (runners flush per test).
            // Judge those so passing tests still show PASS, and mark the
            // crashed test (plus everything after it) explicitly instead of
            // failing the entire run with one generic error.
            if (partial !== null && problemData && testCases.length > 0) {
                const crashIdx = Math.min(
                    Math.max(ProgramRunner.countCompletedChunks(partial), 0),
                    testCases.length - 1
                );
                const chunks = partial.split('---\n');
                let okResults: RunSuccess = [];
                try {
                    // Drop internal timing markers: runners strip them on the
                    // success path, but a crash throws before that happens.
                    const cleanChunks = chunks.slice(0, crashIdx).map((c) => c.replace(/^:::TIME:::\d+\n?/gm, ''));
                    okResults = await judgeRawResults(cleanChunks, testCases.slice(0, crashIdx), problemData, problemId, language);
                } catch {
                    okResults = [];
                }
                if (okResults.length === crashIdx) {
                    const tail = (chunks[crashIdx] ?? '').trim();
                    const tailLogs = tail.split('\n').filter((l) => l.trim().length > 0 && !l.startsWith(':::')).join('\n');
                    job.results = [
                        ...okResults,
                        {
                            ...testCases[crashIdx],
                            output: null,
                            logs: tailLogs,
                            isCorrect: false,
                            correctAnswer: '',
                            error: message,
                        },
                        ...testCases.slice(crashIdx + 1).map((tc: any) => ({
                            ...tc,
                            output: null,
                            logs: '',
                            isCorrect: false,
                            correctAnswer: '',
                            error: 'Skipped: an earlier test case crashed the runner',
                        })),
                    ];
                    job.crashedTestIndex = crashIdx;
                    job.status = 'completed';
                    return;
                }
            }
            job.error = `Execution failed: details: ${message}`;
            job.status = 'error';
        }
    }
}

async function executeStdioRun(problemId: string, problemData: any, language: string, code: string, testCases: any[], job: RunJob) {
    const inputs = (testCases || []).map((tc: any) => {
        const v = tc?.[STDIO_PARAM];
        return typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v);
    });
    job.status = 'running';
    // The reference solution (if any) runs while the user's code compiles;
    // judgeStdio awaits it lazily.
    const expectedPromise = expectedOutputsFor(problemId, problemData, inputs).catch(() => inputs.map(() => null));
    const results = await judgeStdio({
        language,
        code,
        inputs,
        expected: expectedPromise,
        timeLimitSec: timeLimitSeconds(problemData, language),
        compare: problemData.compare,
        checkerCode: await loadChecker(problemId),
    });
    const expected = await expectedPromise;
    job.results = results.map((r, i) => toPanelResult(inputs[i], r, expected[i], problemData.compare === 'checker'));
    job.executionTimeMs = Math.max(0, ...results.map((r) => r.timeMs));
    job.status = 'completed';
}

export const POST: RequestHandler = async ({ request }) => {
    const { problemId, language, code, testCases, debugLines, duel } = await request.json();
    const remote = guestRoom.getStore();
    if (remote && (duel?.id !== remote || !getDuel(remote).isGuest(duel.token)))
        error(403, 'Join this duel before running code.');
    if (duel) {
        if (!duelsEnabled()) error(403, 'Duels are disabled.');
        getDuel(duel.id).activeProblem(duel.token, problemId);
    }

    const selection = duel ? selectedEngine(getDuel(duel.id).engines, language) : undefined;
    if (duel && debugLines?.length) error(403, 'Debugging is disabled during contests.');
    if (debugLines && Array.isArray(debugLines) && debugLines.length > 0) {
        try {
            // stdio problems are whole programs: debug them like the
            // Playground (no function harness), feeding the first test
            // case's stdin. Clients send only the selected case for this.
            let stdioStdin: string | null = null;
            try {
                const problemData = JSON.parse(await fs.readFile(await resolveProblemFile(problemId, 'metadata.json'), 'utf-8'));
                if (isStdioProblem(problemData)) {
                    const first = Array.isArray(testCases) ? testCases[0] : null;
                    const v = first?.[STDIO_PARAM];
                    stdioStdin = typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v);
                }
            } catch {
                // Metadata unreadable: fall through so the problem session
                // surfaces its own error below.
            }
            const jobId = stdioStdin !== null
                ? await startDebugSession(language, code, debugLines.map(Number), stdioStdin)
                : await startProblemDebugSession(problemId, language, code, testCases, debugLines.map(Number));
            const state = await getDebugState(jobId);
            return json({ jobId, debug: true, state });
        } catch (e: any) {
            return json({ error: e.message || 'Failed to start debug session' }, { status: 400 });
        }
    }

    const id = remote ? remote + '_' + genId() : genId();
    const job: RunJob = { id, room: remote, status: 'pending', createdAt: Date.now() };
    jobs.set(id, job);
    const run = () => executeRun(problemId, language, code, testCases, job);
    if (selection) duelEngine.run(selection, run);
    else run();
    return json({ jobId: id });
};

export const GET: RequestHandler = async ({ url }) => {
    const jobId = url.searchParams.get('jobId') || '';
    const job = jobs.get(jobId);
    if (!job || job.room !== guestRoom.getStore()) {
        return json({ error: 'Job not found' }, { status: 404 });
    }
    if (job.status === 'pending' || job.status === 'running' || job.status === 'preparing' || job.status === 'judging') {
        return json({ ready: false, status: job.status });
    }
    if (job.timeout) {
        return json({ ready: true, timeout: true });
    }
    if (job.status === 'error') {
        const message = job.error || 'Execution failed';
        return json({ ready: true, error: job.room ? guestSafeError(message) : message }, { status: 400 });
    }
    return json({
        ready: true,
        results: job.results || [],
        crashedTestIndex: job.crashedTestIndex,
        executionTimeMs: job.executionTimeMs,
        memoryKB: job.memoryKB,
    });
};
