import { beforeAll, describe, expect, it, vi } from 'vitest';

// stdioProblem pulls in the Docker playground runners and content-path
// resolution, neither of which `toPanelResult` (the pure shaping function
// under test) uses. Mock them so the $lib specifiers never load for real;
// re-export the real stdioCompare helpers via their relative path.
vi.mock('$lib/server/contentPaths', () => ({ resolveProblemDir: async () => '/nonexistent' }));
vi.mock('$lib/runners/PlaygroundRunners', () => ({ createPlaygroundRunner: () => null }));
vi.mock('$lib/stdioCompare', async () => await import('../stdioCompare'));

const longText = '123456789 '.repeat(1000); // 10_000 chars, well past the 4096 display cap

let toPanelResult: typeof import('./stdioProblem').toPanelResult;
let result: (overrides?: Partial<import('./stdioProblem').StdioCaseResult>) => import('./stdioProblem').StdioCaseResult;

beforeAll(async () => {
    ({ toPanelResult } = await import('./stdioProblem'));
    result = (overrides = {}) => ({ verdict: 'WA', output: longText, logs: '', timeMs: 3, error: null, ...overrides });
});

describe('toPanelResult', () => {
    it('returns the test input verbatim so it can be reused as a real test case', () => {
        // Regression: the panel reuses this object as editable/persisted test
        // cases ("Use Test Case", next Run), so truncating stdin for display
        // baked the "… (N more characters truncated)" note into real input.
        const panel = toPanelResult(longText, result(), '42');
        expect(panel.stdin).toBe(longText);
        expect(panel.stdin).not.toContain('more characters truncated');
    });

    it('still truncates display-only output', () => {
        const panel = toPanelResult('1 2 3', result(), '42');
        expect(panel.output).toContain('more characters truncated');
        expect(panel.stdin).toBe('1 2 3');
    });
});
