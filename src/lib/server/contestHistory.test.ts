import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dir: string;
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cojudge-history-'));
    process.env.COJUDGE_CONTENT_DIR = dir;
    vi.resetModules();
});
afterEach(() => {
    vi.useRealTimers();
    delete process.env.COJUDGE_CONTENT_DIR;
    fs.rmSync(dir, { recursive: true, force: true });
});

async function finishedContest() {
    const { createDuel } = await import('./duel');
    const history = await import('./contestHistory');
    vi.useFakeTimers();
    const room = createDuel('Org');
    room.countdown = 0;
    const host = room.host.token;
    room.setMode(host, 'contest');
    room.configure(host, 'add', 'a', 0, 'Alpha');
    const riley = room.join('Riley').token;
    room.join('Sam');
    room.configure(host, 'start');
    vi.advanceTimersByTime(60000);
    room.batch(riley, 'a', 'java', 'x', 0).fail();
    room.batch(riley, 'a', 'java', 'y', 0).pass(1, 1);
    return { room, host, history };
}

it('saves final standings once when a contest finishes, without code', async () => {
    const { room, host, history } = await finishedContest();
    expect(history.listContests()).toEqual([]);          // nothing until it finishes
    room.exit(host, 'end');
    room.state();
    room.state();                                          // repeated polls don't duplicate
    const list = history.listContests();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: room.id, mode: 'contest', winner: 'Riley', players: 2, problems: 1, top: { name: 'Riley', score: 100 } });
    const record = history.getContest(room.id)!;
    expect(record.players[0]).toMatchObject({ name: 'Riley', rank: 1, penalty: 21, wrong: { a: 1 } });
    expect(record.problems[0]).toMatchObject({ slug: 'a', title: 'Alpha', solvers: 1 });
    const raw = fs.readFileSync(path.join(dir, 'contests', fs.readdirSync(path.join(dir, 'contests'))[0]), 'utf8');
    expect(raw).not.toMatch(/token|"code"/);
});

it('saves timed-out contests and skips lobbies that never started', async () => {
    const { room, history } = await finishedContest();
    const { createDuel } = await import('./duel');
    const cancelled = createDuel();
    cancelled.configure(cancelled.host.token, 'add', 'a');
    cancelled.exit(cancelled.host.token, 'cancel');
    cancelled.state();
    vi.advanceTimersByTime(1800000);
    room.state();
    expect(history.listContests().map(c => c.id)).toEqual([room.id]);
    expect(history.getContest('missing')).toBeUndefined();
});
