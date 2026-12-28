import { execFile } from 'node:child_process';
import path from 'node:path';
import { runtimeBinDir } from './plugins';
import { readFile } from 'node:fs/promises';
import { resolveProblemFile } from './contentPaths';
import worker from './sqlWorker.py?raw';
import { promisify } from 'node:util';

function sqlExecutable() {
    const bin = runtimeBinDir('sql') ?? runtimeBinDir('python');
    const executable = process.platform === 'win32' ? 'python.exe' : 'python3';
    return bin ? path.join(bin, executable) : executable;
}

export async function sqliteAvailable() {
    try {
        await promisify(execFile)(sqlExecutable(), ['-I', '-S', '-c',
            "import sqlite3; sqlite3.connect(':memory:').setlimit(sqlite3.SQLITE_LIMIT_ATTACHED, 0)"],
            { timeout: 4000, windowsHide: true });
        return true;
    } catch {
        return false;
    }
}

export type SqlTable = { columns: string[]; rows: (string | null)[][] };

type SqlResult = {
    tables: string;
    output: string | null;
    correctAnswer: string;
    outputTable: SqlTable | null;
    correctTable: SqlTable | null;
    /** Null when custom input does not fit the schema. */
    inputTables: (SqlTable & { name: string })[] | null;
    error: string | null;
    logs: string;
    isCorrect: boolean;
};

export async function judgeSql(problemId: string, language: string, code: string, cases?: unknown[]): Promise<SqlResult[]> {
    if (language !== 'sql') throw new Error('This problem requires SQLite.');
    const spec = JSON.parse(await readFile(await resolveProblemFile(problemId, 'official-tests.json'), 'utf8'));
    const tests = cases ?? spec.tests;
    if (!Array.isArray(tests) || !tests.length || tests.length > 100) throw new Error('Expected 1–100 SQL cases.');
    const payload = JSON.stringify({ ...spec, tests, code, custom: cases !== undefined });
    if (Buffer.byteLength(payload) > 2_000_000) throw new Error('SQL input too large.');
    return new Promise((resolve, reject) => {
        const child = execFile(sqlExecutable(), ['-I', '-S', '-c', worker],
            { timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 2_000_000 }, (error, stdout, stderr) => {
                if (error) return reject(new Error(error.killed ? 'SQL execution limit exceeded' : stderr || 'Install SQLite with cojudge plugin install cojudge/runtime-sqlite.'));
                try { resolve(JSON.parse(stdout)); } catch { reject(new Error('Invalid SQLite response')); }
            });
        child.stdin?.on('error', reject);
        child.stdin?.end(payload);
    });
}
