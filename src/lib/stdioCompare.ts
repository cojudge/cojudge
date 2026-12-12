/**
 * Output comparison for stdio (competitive-programming) problems.
 * See docs/design/STDIO_PROBLEMS.md.
 *
 *   "tokens" (default)  whitespace-separated tokens must match exactly
 *   "exact"             lines must match, ignoring trailing whitespace per
 *                       line and trailing blank lines
 *   "float:<eps>"       tokens; numeric tokens may differ by eps (abs or rel)
 */
export function compareOutput(expected: string, actual: string, mode: string = 'tokens'): boolean {
    if (mode === 'exact') {
        const norm = (s: string) => s.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '');
        return norm(expected) === norm(actual);
    }
    const tokenize = (s: string) => s.split(/\s+/).filter((t) => t.length > 0);
    const a = tokenize(expected);
    const b = tokenize(actual);
    if (a.length !== b.length) return false;
    if (mode.startsWith('float:')) {
        const eps = Number(mode.slice('float:'.length));
        const tol = Number.isFinite(eps) && eps >= 0 ? eps : 1e-6;
        for (let i = 0; i < a.length; i++) {
            if (a[i] === b[i]) continue;
            const x = Number(a[i]);
            const y = Number(b[i]);
            if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
            const diff = Math.abs(x - y);
            if (diff > tol && diff > tol * Math.abs(x)) return false;
        }
        return true;
    }
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
}

/** Cap long text for display in API responses. */
export function truncateForDisplay(s: string, max = 4096): string {
    if (s.length <= max) return s;
    return s.slice(0, max) + `\n… (${s.length - max} more characters truncated)`;
}

/**
 * Remove a trailing truncation note added by `truncateForDisplay`, if present.
 * Defensive: display-only text must never be fed back as program input (e.g.
 * when a failed test case is copied into an editable case via "Use Test
 * Case"), so callers that reuse a displayed string as data strip the note
 * first. Strings that were never truncated are returned unchanged.
 */
export function stripTruncationNote(s: string): string {
    return s.replace(/\n… \(\d+ more characters truncated\)$/, '');
}
