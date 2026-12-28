import { duelEngine, selectedEngine } from '$lib/server/duelEngine';
import { guestRoom, guestSafeError } from '$lib/server/duelShare';
import { getDuel } from '$lib/server/duel';
import { duelsEnabled } from '$lib/server/duelsEnabled';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import fs from 'fs/promises';
import vm from 'vm';
import { ensureUserContentSeeded, resolveProblemFile } from '$lib/server/contentPaths';
import { GRADER_MISSING_MESSAGE } from '$lib/server/grader';
import { getMarkerResponses, prepareMarker, type PreparedMarker } from '../../../lib/markerRunner';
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
import { TIMEOUT_MESSAGE, annotateCrashSignal, type JobStatus } from '$lib/utils/util';
import { isStdioProblem, judgeStdio, loadChecker, loadOfficialTests, timeLimitSeconds, toPanelResult } from '$lib/server/stdioProblem';

type SubmitResult = {
    accepted?: boolean;
    allAccepted?: boolean;
    totalTc?: number;
    passedTc?: number;
    results?: any[];
};
type SubmitJob = {
    room?: string;
    id: string;
    status: JobStatus;
    createdAt: number;
    result?: SubmitResult;
    timeout?: boolean;
    timeoutTestCase?: any;
    runtimeError?: boolean;
    error?: string;
    errorTestCase?: any;
    /** Absolute 0-based index (across all official tests) of the test that crashed. */
    errorTestIndex?: number;
    executionTimeMs?: number;
    memoryKB?: number;
};

const jobs: Map<string, SubmitJob> = new Map();

function genId() {
    const g: any = globalThis as any;
    if (g.crypto && typeof g.crypto.randomUUID === 'function') return g.crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isJavaLanguage(language: string): boolean {
    return language === 'java';
}

async function executeSubmit(problemId: string, language: string, code: string, startTcNo: number, job: SubmitJob) {
    let timeoutTestcase: any = null;
    let batchTestCases: any[] = [];
    let preparedMarker: PreparedMarker | null = null;
    try {
        job.status = 'running';
        await ensureUserContentSeeded();

        const problemPath = await resolveProblemFile(problemId, 'metadata.json');
        const problemContent = await fs.readFile(problemPath, 'utf-8');
        const problemData = JSON.parse(problemContent);
        if (problemData.mode === 'sql') {
            const results = await judgeSql(problemId, language, code);
            const failed = results.findIndex(result => !result.isCorrect);
            const accepted = failed === -1;
            job.result = { accepted, allAccepted: accepted, totalTc: results.length,
                passedTc: accepted ? results.length : failed, results: accepted ? [] : results.slice(0, failed + 1) };
            job.status = 'completed';
            return;
        }

        if (isStdioProblem(problemData)) {
            await executeStdioSubmit(problemId, problemData, language, code, job);
            return;
        }

        let officialTestsPath = await resolveProblemFile(problemId, 'official-tests.json');
        let testCases: any[] = [];
        let totalTc = 0;
        let passedTc = 0;
        try {
            const officialContent = await fs.readFile(officialTestsPath, 'utf-8');
            testCases = JSON.parse(officialContent);
            totalTc = testCases.length;
            if (startTcNo >= totalTc) {
                job.result = { allAccepted: true, totalTc, passedTc: totalTc, results: [] };
                job.status = 'completed';
                return;
            }
            let tcNo = startTcNo;
            const newTestCases = [testCases[tcNo]];
            timeoutTestcase = newTestCases[0];
            while (!testCases[tcNo]._isLargeTest && tcNo + 1 < testCases.length && !testCases[tcNo + 1]._isLargeTest) {
                newTestCases.push(testCases[tcNo + 1]);
                tcNo++;
            }
            testCases = newTestCases;
            passedTc = newTestCases.length;
            batchTestCases = newTestCases;
            const JAVASCRIPT_PREFIX = '@javascript:';
            for (let i = 0; i < testCases.length; i++) {
                const tc = testCases[i];
                if (tc && typeof tc === 'object') {
                    for (const k of Object.keys(tc)) {
                        const v = tc[k];
                        if (typeof v === 'string' && v.startsWith(JAVASCRIPT_PREFIX)) {
                            const expr = v.slice(JAVASCRIPT_PREFIX.length);
                            try {
                                const evaluated = vm.runInNewContext(expr, {}, { timeout: 2000 });
                                if (typeof evaluated === 'string') {
                                    tc[k] = evaluated;
                                } else if (typeof evaluated === 'object') {
                                    tc[k] = JSON.stringify(evaluated);
                                } else {
                                    tc[k] = String(evaluated);
                                }
                            } catch (e) {
                                try { tc[k] = v.replace(JAVASCRIPT_PREFIX, ''); } catch {}
                            }
                        }
                    }
                }
            }
        } catch (err) {
            testCases = problemData.testCases || [];
            totalTc = testCases.length;
            passedTc = testCases.length;
            if (startTcNo >= totalTc) {
                job.result = { allAccepted: true, totalTc, passedTc: 0, results: [] };
                job.status = 'completed';
                return;
            }
        }
        if (batchTestCases.length === 0) batchTestCases = testCases;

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
        await programRunner.compile();
        const rawResults = await programRunner.run();
        if (programRunner.lastRunMetrics) {
            job.executionTimeMs = programRunner.lastRunMetrics.executionTimeMs;
            job.memoryKB = programRunner.lastRunMetrics.memoryKB;
        }

        const hasMergedMarker = isJavaLanguage(language) &&
            rawResults.length > 0 &&
            rawResults[0].includes(':::VERDICT:::');

        let markerResponses: any[];
        const parsed: any[] = [];
        if (hasMergedMarker) {
            markerResponses = rawResults.map((chunk) => {
                const lines = (chunk || '').split('\n');
                const errorLine = lines.find((l) => l.startsWith(':::ERROR:::'));
                if (errorLine) {
                    const errMsg = errorLine.slice(':::ERROR:::'.length).trim();
                    parsed.push({ output: errMsg, error: true });
                    return {
                        actualAnswer: errMsg,
                        isCorrect: false,
                        correctAnswer: '',
                        logs: errMsg
                    };
                }
                const resultLine = lines.find((l) => l.startsWith(':::RESULT:::'));
                const verdictLine = lines.find((l) => l.startsWith(':::VERDICT:::'));
                const answerLine = lines.find((l) => l.startsWith(':::ANSWER:::'));
                parsed.push({ output: resultLine?.slice(':::RESULT:::'.length).trim() ?? '', error: false });
                return {
                    actualAnswer: resultLine ? resultLine.slice(':::RESULT:::'.length).trim() : '',
                    isCorrect: verdictLine ? verdictLine.slice(':::VERDICT:::'.length).trim() === 'true' : false,
                    correctAnswer: answerLine ? answerLine.slice(':::ANSWER:::'.length).trim() : '',
                    logs: lines
                        .filter((l) =>
                            !l.startsWith(':::RESULT:::') &&
                            !l.startsWith(':::VERDICT:::') &&
                            !l.startsWith(':::ANSWER:::') &&
                            !l.startsWith(':::ERROR:::')
                        )
                        .filter((l) => l.trim().length > 0)
                        .join('\n')
                };
            });
        } else {
            const parsedResults = rawResults.map((chunk) => {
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
                    // NOTE: multiline-safe (see api/run): the value may span lines.
                    // Only the trailing empty artifact is dropped; all other
                    // whitespace is significant (e.g. whitespace-only strings).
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
            parsed.push(...parsedResults);
            const onlyOutputs = parsed.map((p) => p.output);
            const markerOutputs = onlyOutputs.map((o, i) => {
                if (parsed[i]?.error) {
                    const tc = testCases[i];
                    return tc.adjList || tc.input || '[]';
                }
                return o;
            });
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
                preparedMarker = null;
            } catch (e: any) {
                // No grader at all is not a wrong answer: surface it as the run error.
                if (e?.message === GRADER_MISSING_MESSAGE) throw e;
                markerResponses = testCases.map((_, i) => ({
                    actualAnswer: parsed[i]?.output ?? '',
                    correctAnswer: parsed[i]?.output ?? '',
                    isCorrect: false,
                    logs: String(e?.message || e)
                }));
            }
            markerResponses = markerResponses.map((mr, i) => ({
                ...mr,
                isCorrect: parsed[i]?.error ? false : mr.isCorrect,
                logs: parsed[i]?.logs ?? ''
            }));
        }

        const finalResponse = testCases.map((tc, index) => ({
            ...tc,
            output: parsed[index]?.error ? parsed[index].output : ((markerResponses[index] as any)?.actualAnswer ?? markerResponses[index]?.output ?? 'No output'),
            logs: markerResponses[index]?.logs ?? '',
            isCorrect: markerResponses[index]?.isCorrect ?? false,
            correctAnswer: markerResponses[index]?.correctAnswer ?? '',
            error: null
        }));
        const accepted = markerResponses.length === testCases.length && markerResponses.every((m: any) => m.isCorrect);
        job.result = { accepted, totalTc, passedTc: (job.result?.passedTc ? job.result?.passedTc : 0) + testCases.length, results: finalResponse };
        job.status = 'completed';
    } catch (error: any) {
        // Not judged (compile error, TLE, crash): free the marker container.
        preparedMarker?.dispose();
        preparedMarker = null;
        if (error && error.toString() && error.toString().indexOf(TIMEOUT_MESSAGE) !== -1) {
            job.timeout = true;
            job.timeoutTestCase = timeoutTestcase;
            job.status = 'completed';
        } else {
            // A crash (e.g. SIGSEGV) kills the whole batch container, but the
            // tests before the crash already printed their `---`-delimited
            // chunks (runners flush per test). Count them to blame the test
            // that actually crashed instead of the batch start.
            const partial = ProgramRunner.crashStdout(error);
            // Only a program that actually ran can crash; compile and engine errors can't.
            job.runtimeError = partial !== null;
            let crashIndex = 0;
            if (partial !== null && batchTestCases.length > 0) {
                crashIndex = Math.min(
                    Math.max(ProgramRunner.countCompletedChunks(partial), 0),
                    batchTestCases.length - 1
                );
            }
            job.error = `Submission failed: details: ${annotateCrashSignal(error.message || error)}`;
            job.errorTestCase = batchTestCases[crashIndex];
            job.errorTestIndex = startTcNo + crashIndex;
            job.status = 'error';
        }
    }
}

/**
 * stdio problems run every official test in one job (one compile), stopping
 * at the first failure. A TLE is reported as a failed result rather than via
 * `timeout`, so the UI shows the right test number.
 */
async function executeStdioSubmit(problemId: string, problemData: any, language: string, code: string, job: SubmitJob) {
    const tests = await loadOfficialTests(problemId);
    const totalTc = tests.length;
    job.result = { totalTc, passedTc: 0 };
    const results = await judgeStdio({
        language,
        code,
        inputs: tests.map((t) => t.input),
        expected: tests.map((t) => t.output),
        timeLimitSec: timeLimitSeconds(problemData, language),
        compare: problemData.compare,
        checkerCode: await loadChecker(problemId),
        stopOnFailure: true,
        onProgress: (done) => { job.result = { totalTc, passedTc: done }; },
    });
    job.executionTimeMs = Math.max(0, ...results.map((r) => r.timeMs));
    const passedTc = results.filter((r) => r.verdict === 'AC').length;
    if (passedTc === totalTc) {
        job.result = { accepted: true, allAccepted: true, totalTc, passedTc, results: [] };
    } else {
        job.result = {
            accepted: false,
            totalTc,
            passedTc,
            results: results.map((r, i) => toPanelResult(tests[i].input, r, tests[i].output, problemData.compare === 'checker')),
        };
    }
    job.status = 'completed';
}

export const POST: RequestHandler = async ({ request }) => {
    const { problemId, language, code, startTcNo, duel } = await request.json();
    const remote = guestRoom.getStore();
    if (remote && (duel?.id !== remote || !getDuel(remote).isGuest(duel.token)))
        error(403, 'Join this duel before submitting.');
    const offset = Number(startTcNo) || 0;
    if (duel && !duelsEnabled()) error(403, 'Duels are disabled.');
    const selection = duel ? selectedEngine(getDuel(duel.id).engines, language) : undefined;
    const score = duel && getDuel(duel.id).batch(duel.token, problemId, language, code, offset);
    const id = remote ? remote + '_' + genId() : genId();
    const job: SubmitJob = { id, room: remote, status: 'pending', createdAt: Date.now() };
    jobs.set(id, job);
    const submit = () => executeSubmit(problemId, language, code, offset, job);
    (selection ? duelEngine.run(selection, submit) : submit()).then(() => {
        const result = job.result;
        if (!score) return;
        if (job.status === 'completed' && result?.accepted && result.totalTc && result.passedTc) {
            score.pass(result.passedTc, result.totalTc);
            // Avoid a redundant empty batch after the winning test.
            if (offset + result.passedTc === result.totalTc) result.allAccepted = true;
        } else if (job.status === 'completed' || job.runtimeError) {
            // Wrong answer, time limit or runtime error. Compile and engine errors cost nothing.
            score.fail();
        }
    });
    return json({ jobId: id });
};

export const GET: RequestHandler = async ({ url }) => {
    const jobId = url.searchParams.get('jobId') || '';
    const job = jobs.get(jobId);
    if (!job || job.room !== guestRoom.getStore()) return json({ error: 'Job not found' }, { status: 404 });
    if (job.status === 'pending' || job.status === 'running') {
        return json({ ready: false, status: job.status, passedTc: job.result?.passedTc });
    }
    if (job.timeout) {
        return json({ ready: true, timeout: true, timeoutTestCase: job.timeoutTestCase });
    }
    if (job.status === 'error') {
        const message = job.error || 'Submission failed';
        return json({ ready: true, error: job.room ? guestSafeError(message) : message, errorTestCase: job.errorTestCase, errorTestIndex: job.errorTestIndex }, { status: 400 });
    }
    return json({
        ready: true,
        ...(job.result || {}),
        executionTimeMs: job.executionTimeMs,
        memoryKB: job.memoryKB,
    });
};
