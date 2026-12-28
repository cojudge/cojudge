import type Dockerode from "dockerode";

export type JobStatus = 'pending' | 'preparing' | 'running' | 'completed' | 'error' | 'judging';

export function getDifficultyClass(difficulty: string) {
    if (!difficulty) return '';
    return `difficulty-${difficulty.toLowerCase()}`;
}

export type Param = {
    name: string;
    type: string;
};

export type ProgrammingLanguage = 'java' | 'python' | 'cpp' | 'csharp' | 'rust' | 'go' | 'typescript' | 'php' | 'plaintext' | 'markdown' | 'sql';

export const DEBUG_SUPPORTED_LANGUAGES: ProgrammingLanguage[] = ['python', 'java', 'cpp', 'go', 'csharp', 'rust', 'typescript', 'php'];

/** Human-readable site name for a problem's external link (aria-label). */
export function externalSiteName(link: string | null | undefined): string {
    let host = '';
    try {
        host = new URL(String(link ?? '')).hostname.replace(/^www\./, '');
    } catch {
        return 'the original site';
    }
    const known: Record<string, string> = {
        'leetcode.com': 'LeetCode',
        'leetcode.cn': 'LeetCode',
        'cses.fi': 'CSES',
        'usaco.org': 'USACO',
        'usaco.guide': 'USACO Guide',
        'codeforces.com': 'Codeforces',
        'atcoder.jp': 'AtCoder',
    };
    return known[host] ?? host;
}

export function isDebugSupported(language: string): boolean {
    return DEBUG_SUPPORTED_LANGUAGES.includes(language as ProgrammingLanguage);
}

export const LINUX_TIMEOUT_CODE = 124;

export const EXECUTION_TIMEOUT_SECONDS = '30';

export const TIMEOUT_MESSAGE = 'TIMEOUT';

const CRASH_SIGNAL_NAMES: Record<string, string> = {
    '4': 'SIGILL',
    '6': 'SIGABRT',
    '7': 'SIGBUS',
    '8': 'SIGFPE',
    '11': 'SIGSEGV'
};

/** Turn "Command terminated by signal 11" into "... signal 11 (SIGSEGV)". */
export function annotateCrashSignal(message: any): string {
    const text = String(message ?? '');
    const m = /signal (\d+)/i.exec(text);
    if (m && CRASH_SIGNAL_NAMES[m[1]] && !text.includes(CRASH_SIGNAL_NAMES[m[1]])) {
        return `${text} (${CRASH_SIGNAL_NAMES[m[1]]})`;
    }
    return text;
}

export function extractOperations(testCases: any[], className: string): string[] {
    const opSet = new Set<string>();
    for (const tc of testCases) {
        const opsField = Object.keys(tc).find(k => k === 'operations' || k.endsWith('_operations'));
        if (!opsField) continue;
        try {
            const ops = JSON.parse(tc[opsField]);
            for (const op of ops) {
                if (op !== className) opSet.add(op);
            }
        } catch {}
    }
    return Array.from(opSet);
}

const availableImages = new Set<string>();
let executionShutdown = false;

export function beginExecutionShutdown() {
    executionShutdown = true;
}

function assertExecutionActive() {
    if (executionShutdown) throw new Error('Server is shutting down');
}

export function resetImageCache() {
    availableImages.clear();
}

export async function ensureImageAvailable(docker: Dockerode, image: string) {
    assertExecutionActive();
    if (availableImages.has(image)) return;
    try {
        await docker.getImage(image).inspect();
        assertExecutionActive();
        availableImages.add(image);
    } catch (err: any) {
        const notFound = err?.statusCode === 404 || /no such image/i.test(String(err?.message ?? ''));
        if (!notFound) throw err;
        await new Promise<void>((resolve, reject) => {
            docker.pull(image, (pullErr: any, stream: any) => {
                if (pullErr) return reject(pullErr);
                (docker as any).modem.followProgress(
                    stream,
                    (doneErr: any) => (doneErr ? reject(doneErr) : resolve()),
                    () => {}
                );
            });
        });
        assertExecutionActive();
        availableImages.add(image);
    }
}
