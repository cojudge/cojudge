import fs from 'node:fs';
import path from 'node:path';
import { getContentRoot } from './contentPaths';
import { onFinished, type ContestRecord } from './duel';

/**
 * Finished duels, contests and mock contests are saved on the host's machine as
 * `<content root>/contests/<finish time>-<id>.json`: standings, solve times and
 * wrong attempts only, never submitted code. Nothing leaves the machine.
 */
export function historyDir() {
    return path.join(getContentRoot(), 'contests');
}

export function saveContest(record: ContestRecord) {
    const dir = historyDir();
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date(record.finishedAt).toISOString().replace(/[:.]/g, '-');
    fs.writeFileSync(path.join(dir, `${stamp}-${record.id.slice(0, 8)}.json`), JSON.stringify(record, null, 2) + '\n');
}

function readAll(): ContestRecord[] {
    let files: string[];
    try { files = fs.readdirSync(historyDir()).filter(f => f.endsWith('.json')); }
    catch { return []; }
    return files.flatMap(file => {
        try { return [JSON.parse(fs.readFileSync(path.join(historyDir(), file), 'utf8')) as ContestRecord]; }
        catch { return []; }
    }).sort((a, b) => b.finishedAt - a.finishedAt);
}

/** Newest first, without per-player detail. */
export function listContests() {
    return readAll().map(({ id, mode, host, startedAt, finishedAt, duration, winner, problems, players }) => ({
        id, mode, host, startedAt, finishedAt, duration, winner, problems: problems.length, players: players.length,
        top: players[0] ? { name: players[0].name, score: players[0].score } : null
    }));
}

export function getContest(id: string) {
    return readAll().find(record => record.id === id);
}

onFinished(saveContest);
