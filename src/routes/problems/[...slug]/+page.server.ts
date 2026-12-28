import fs from 'fs/promises';
import path from 'path';
import { error } from '@sveltejs/kit';
import { ensureUserContentSeeded, getProblemSource, resolveProblemDir, resolveProblemFile } from '$lib/server/contentPaths';
import { isExamModeEnabled } from '$lib/server/examMode';
import type { PageServerLoad } from './$types';
import { STDIO_PARAM, STDIO_STARTER_CODE, isStdioProblem, loadSamples } from '$lib/server/stdioProblem';

export const load: PageServerLoad = async ({ params }) => {
    try {
        await ensureUserContentSeeded();
        // Reads from ~/cojudge/problems/<slug> first, bundled copy as fallback.
        const baseDir = await resolveProblemDir(params.slug);
        const problemPath = path.join(baseDir, 'metadata.json');
        const content = await fs.readFile(problemPath, 'utf-8');
        const problem = JSON.parse(content);
        // Plugin-owned problems are addressed by `<plugin>/<slug>` whatever
        // their metadata id says, so packs with the same slug never collide.
        if (params.slug.includes('/')) problem.id = params.slug;

        // stdio (competitive-programming) problems: expose one synthetic
        // `stdin` param so the existing test-case UI edits raw input, and
        // derive examples/test cases from samples/.
        if (isStdioProblem(problem)) {
            const samples = await loadSamples(params.slug);
            problem.params = [{ name: STDIO_PARAM, type: 'string' }];
            problem.testCases = samples.map((s) => ({ [STDIO_PARAM]: s.input }));
            if (!Array.isArray(problem.examples) || problem.examples.length === 0) {
                problem.examples = samples.map((s) => ({ input: s.input, output: s.output }));
            }
            problem.starterCode = { ...STDIO_STARTER_CODE, ...(problem.starterCode || {}) };
        }

        // Column names let the test case editor show its JSON rows as tables.
        // Send only those: the same file holds the reference query.
        if (problem.mode === 'sql') {
            try {
                const { schema } = JSON.parse(await fs.readFile(await resolveProblemFile(params.slug, 'official-tests.json'), 'utf-8'));
                problem.tableColumns = Object.fromEntries(
                    Object.entries(schema as Record<string, object>).map(([name, columns]) => [name, Object.keys(columns)])
                );
            } catch {
                // The editor still works without the table view.
            }
        }

        // Load statement.md if present and attach as problem.statement
        const statementPath = path.join(baseDir, 'statement.md');
        try {
            const statementMd = await fs.readFile(statementPath, 'utf-8');
            // Preserve compatibility with the Svelte page expecting problem.statement
            problem.statement = statementMd;
        } catch {
            // If missing, default to empty string
            problem.statement = '';
        }

        // Load solution.md if present and attach as problem.solution
        const solutionPath = path.join(baseDir, 'solution.md');
        try {
            const solutionMd = await fs.readFile(solutionPath, 'utf-8');
            problem.solution = solutionMd;
        } catch {
            problem.solution = null;
        }

        // Normalize hints to an array of strings to ensure UI always works consistently
        if (Array.isArray(problem.hints)) {
            problem.hints = problem.hints.map((h: unknown) => String(h));
        } else if (typeof problem.hints === 'string' && problem.hints.trim().length > 0) {
            problem.hints = [problem.hints.trim()];
        } else {
            problem.hints = [];
        }

        // Exam mode (discussion #185): strip hints and reference solutions
        // server-side so they never reach `__data.json`. A client-side hide
        // alone would still leak via view-source / network.
        if (isExamModeEnabled()) {
            problem.hints = [];
            problem.solution = null;
        }

        problem.examples = Array.isArray(problem.examples)
            ? problem.examples
                .filter((example: unknown) => example !== null && typeof example === 'object')
                .map((example: Record<string, unknown>) => ({
                    input: String(example.input ?? ''),
                    output: String(example.output ?? ''),
                    explanation: typeof example.explanation === 'string'
                        ? example.explanation.trim()
                        : ''
                }))
            : [];

        // Label user content so the UI can badge custom/modified problems.
        // In exam mode the stripped content would all read "modified" —
        // mask it so no badges show.
        try {
            problem.source = isExamModeEnabled() ? 'bundled' : await getProblemSource(params.slug);
        } catch {
            problem.source = 'bundled';
        }

        return { problem };
    } catch (e) {
        throw error(404, 'Problem not found');
    }
};
