import fs from 'fs/promises';
import path from 'path';
import { gunzipSync } from 'zlib';
import { resolveProblemDir } from '$lib/server/contentPaths';
import { createPlaygroundRunner, type PlaygroundRunner } from '$lib/runners/PlaygroundRunners';
import { compareOutput, truncateForDisplay } from '$lib/stdioCompare';

/**
 * stdio ("mode": "stdio") problems: whole programs reading stdin and writing
 * stdout, judged against stored outputs. See docs/design/STDIO_PROBLEMS.md.
 */

export type StdioCase = { input: string; output: string };

/** Per-language multiplier applied to metadata.timeLimitMs. */
const TIME_MULTIPLIER: Record<string, number> = {
    cpp: 1, rust: 1, go: 2, java: 2, csharp: 2, python: 3, typescript: 3, php: 3,
};
const DEFAULT_TIME_LIMIT_MS = 2000;

export const STDIO_PARAM = 'stdin';

export const STDIO_STARTER_CODE: Record<string, string> = {
    java: `import java.util.*;
import java.io.*;

public class Main {
    public static void main(String[] args) throws IOException {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        PrintWriter out = new PrintWriter(new BufferedWriter(new OutputStreamWriter(System.out)));
        // your code goes here
        out.flush();
    }
}`,
    python: `import sys
input = sys.stdin.readline

def main():
    # your code goes here
    pass

main()
`,
    cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    // your code goes here
    return 0;
}`,
    csharp: `using System;
using System.IO;

class Program
{
    static void Main()
    {
        var reader = new StreamReader(Console.OpenStandardInput());
        var writer = new StreamWriter(Console.OpenStandardOutput());
        // your code goes here
        writer.Flush();
    }
}`,
    rust: `use std::io::{self, Read, Write};

fn main() {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input).unwrap();
    let mut it = input.split_ascii_whitespace();
    let stdout = io::stdout();
    let mut out = io::BufWriter::new(stdout.lock());
    // your code goes here
    out.flush().unwrap();
}`,
    go: `package main

import (
    "bufio"
    "fmt"
    "os"
)

func main() {
    reader := bufio.NewReader(os.Stdin)
    writer := bufio.NewWriter(os.Stdout)
    defer writer.Flush()
    _ = reader
    fmt.Fprintln(writer)
}`,
    typescript: `import * as fs from "fs";

const data = fs.readFileSync(0, "utf8").split(/\\s+/).filter(Boolean);
let pos = 0;
const next = () => data[pos++];
// your code goes here
`,
    php: `<?php
$input = stream_get_contents(STDIN);
$tokens = preg_split('/\\s+/', trim($input));
// your code goes here
`,
};

export function isStdioProblem(meta: any): boolean {
    return meta?.mode === 'stdio';
}

/** Read a test file, transparently gunzipping `<name>.gz` when the plain file is absent. */
async function readTestFile(dir: string, name: string): Promise<string> {
    try {
        return await fs.readFile(path.join(dir, name), 'utf-8');
    } catch (e: any) {
        if (e?.code !== 'ENOENT') throw e;
        return gunzipSync(await fs.readFile(path.join(dir, name + '.gz'))).toString('utf-8');
    }
}

/**
 * Read `<dir>/<sub>/NN.in` + `NN.out` pairs, sorted by name. Either file may
 * be stored gzipped (`NN.in.gz`, `NN.out.gz`) to keep large packs small.
 */
async function readCaseDir(problemDir: string, sub: string): Promise<StdioCase[]> {
    const dir = path.join(problemDir, sub);
    let names: string[];
    try {
        names = await fs.readdir(dir);
    } catch {
        return [];
    }
    const bases = [...new Set(names
        .filter((n) => n.endsWith('.in') || n.endsWith('.in.gz'))
        .map((n) => n.replace(/\.in(\.gz)?$/, '')))].sort();
    const cases: StdioCase[] = [];
    for (const base of bases) {
        const input = await readTestFile(dir, base + '.in');
        const output = await readTestFile(dir, base + '.out');
        cases.push({ input, output });
    }
    return cases;
}

export async function loadSamples(problemId: string): Promise<StdioCase[]> {
    return readCaseDir(await resolveProblemDir(problemId), 'samples');
}

export async function loadOfficialTests(problemId: string): Promise<StdioCase[]> {
    return readCaseDir(await resolveProblemDir(problemId), 'tests');
}

export function timeLimitSeconds(meta: any, language: string): number {
    const base = Number(meta?.timeLimitMs) > 0 ? Number(meta.timeLimitMs) : DEFAULT_TIME_LIMIT_MS;
    return (base * (TIME_MULTIPLIER[language] ?? 2)) / 1000;
}

export type StdioVerdict = 'AC' | 'WA' | 'TLE' | 'RE' | 'SKIPPED';

export type StdioCaseResult = {
    verdict: StdioVerdict;
    output: string;
    logs: string;
    timeMs: number;
    error: string | null;
};

/** Checker.java (class Main) for `"compare": "checker"` problems, or null. */
export async function loadChecker(problemId: string): Promise<string | null> {
    try {
        return await fs.readFile(path.join(await resolveProblemDir(problemId), 'Checker.java'), 'utf-8');
    } catch {
        return null;
    }
}

const CHECKER_TIME_LIMIT_SEC = 10;

/**
 * Checker contract: a Java program (public class Main) run in /app with
 * input.txt (test input), output.txt (contestant stdout) and answer.txt
 * (reference output, may be empty). Exit 0 = accepted; anything printed is
 * shown to the user as the checker's message.
 */
async function runChecker(checker: PlaygroundRunner, input: string, output: string, answer: string | null): Promise<{ ok: boolean; message: string }> {
    await checker.stageFiles({ 'input.txt': input, 'output.txt': output, 'answer.txt': answer ?? '' });
    const res = await checker.runCase('', CHECKER_TIME_LIMIT_SEC);
    if (res.timedOut) throw new Error('Checker timed out');
    return { ok: res.exitCode === 0, message: (res.output + res.logs).trim() };
}

/**
 * Compile `code` once and run it on each input. `expected[i] === null` means
 * "no reference available" (never marked correct unless a checker accepts).
 * `expected` may be a promise; it is awaited only once the first case ran,
 * so a reference solution can run while the user's code compiles.
 * Compilation errors are thrown (message starts with "Compilation failed").
 */
export async function judgeStdio(opts: {
    language: string;
    code: string;
    inputs: string[];
    expected: (string | null)[] | Promise<(string | null)[]>;
    timeLimitSec: number;
    compare?: string;
    /** Checker.java source; required when compare === "checker". */
    checkerCode?: string | null;
    stopOnFailure?: boolean;
    onProgress?: (done: number) => void;
}): Promise<StdioCaseResult[]> {
    const runner = createPlaygroundRunner(opts.language, opts.code);
    if (!runner) throw new Error(`${opts.language} is not supported yet`);
    const useChecker = opts.compare === 'checker';
    if (useChecker && !opts.checkerCode) throw new Error('Problem is misconfigured: compare is "checker" but Checker.java is missing');
    const checker = useChecker ? createPlaygroundRunner('java', opts.checkerCode!) : null;
    const results: StdioCaseResult[] = [];
    let alive = true;
    let expected: (string | null)[] | null = null;
    try {
        // Compile the checker alongside the user's program.
        await Promise.all([runner.compile(), checker?.compile()]);
        for (let i = 0; i < opts.inputs.length; i++) {
            if (!alive) {
                results.push({ verdict: 'SKIPPED', output: '', logs: '', timeMs: 0, error: 'Skipped: an earlier test case timed out' });
                continue;
            }
            const res = await runner.runCase(opts.inputs[i], opts.timeLimitSec);
            let verdict: StdioVerdict;
            let error: string | null = null;
            let logs = res.logs;
            if (res.timedOut) {
                verdict = 'TLE';
                error = 'Time Limit Exceeded';
                alive = false; // runner discarded its container
            } else if (res.exitCode !== 0) {
                verdict = 'RE';
                error = `Runtime Error (exit code ${res.exitCode})${res.logs.trim() ? `\n${res.logs.trim()}` : ''}`;
            } else {
                expected ??= await opts.expected;
                const exp = expected[i] ?? null;
                if (checker) {
                    const verdictInfo = await runChecker(checker, opts.inputs[i], res.output, exp);
                    verdict = verdictInfo.ok ? 'AC' : 'WA';
                    if (verdictInfo.message) logs = `${logs}${logs ? '\n' : ''}Checker: ${verdictInfo.message}`;
                } else {
                    verdict = exp !== null && compareOutput(exp, res.output, opts.compare) ? 'AC' : 'WA';
                }
            }
            results.push({ verdict, output: res.output, logs, timeMs: res.timeMs, error });
            opts.onProgress?.(i + 1);
            if (opts.stopOnFailure && verdict !== 'AC') break;
        }
        if (alive) await runner.finish();
        await checker?.finish();
    } catch (e) {
        await runner.dispose();
        await checker?.dispose();
        throw e;
    }
    return results;
}

/**
 * Expected outputs for ad-hoc inputs: sample outputs when the input matches a
 * sample, otherwise the output of the problem's reference `Solution.java`
 * (public class Main). Returns null entries when no reference exists.
 */
export async function expectedOutputsFor(problemId: string, meta: any, inputs: string[]): Promise<(string | null)[]> {
    const samples = await loadSamples(problemId);
    const norm = (s: string) => s.replace(/\r\n?/g, '\n').trim();
    const fromSamples = inputs.map((inp) => samples.find((s) => norm(s.input) === norm(inp))?.output ?? null);
    const missing = fromSamples.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
    if (missing.length === 0) return fromSamples;

    let refCode: string;
    try {
        refCode = await fs.readFile(path.join(await resolveProblemDir(problemId), 'Solution.java'), 'utf-8');
    } catch {
        return fromSamples;
    }
    const ref = await judgeStdio({
        language: 'java',
        code: refCode,
        inputs: missing.map((i) => inputs[i]),
        expected: missing.map(() => null),
        timeLimitSec: timeLimitSeconds(meta, 'java') * 2,
        compare: 'tokens',
    });
    missing.forEach((idx, k) => {
        const r = ref[k];
        // A crashing/slow reference usually means the custom input is invalid.
        fromSamples[idx] = r && r.verdict !== 'TLE' && r.verdict !== 'RE' ? r.output : null;
    });
    return fromSamples;
}

/**
 * Shape a case for the existing ExecutionPanel result contract.
 *
 * The input param is returned verbatim, NOT truncated for display: the panel
 * reuses result objects as editable test cases (Test Case textarea, persisted
 * store, next Run payload, and "Use Test Case" after a failed submit), so a
 * truncated input would bake the "… (N more characters truncated)" note into
 * real stdin data. Read-only display truncation happens client-side.
 * Output/logs/correctAnswer are display-only, so they stay truncated here.
 */
export function toPanelResult(input: string, r: StdioCaseResult, expected: string | null, usesChecker = false) {
    return {
        [STDIO_PARAM]: input,
        output: r.error ? null : truncateForDisplay(r.output),
        logs: truncateForDisplay(r.logs),
        isCorrect: r.verdict === 'AC',
        correctAnswer: expected === null
            ? (r.error ? '' : '(no reference output for this input)')
            : truncateForDisplay(expected) + (usesChecker ? '\n(one valid answer; any valid answer is accepted)' : ''),
        error: r.error,
        verdict: r.verdict,
        timeMs: r.timeMs,
    };
}
