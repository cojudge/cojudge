import { afterEach, expect, it, vi } from 'vitest';
import { createDuel, getDuel } from './duel';

afterEach(() => { vi.useRealTimers(); });

function setup() {
    vi.useFakeTimers();
    const room = createDuel('Alex');
    const host = room.host.token;
    const guest = room.join('Riley').token;
    room.configure(host, 'add', 'a');
    room.configure(host, 'add', 'b');
    room.configure(host, 'set', 'b', 150);
    room.configure(host, 'set-timelimit', '', 60);
    return { room, host, guest };
}

it('allows unscored runs only for participants on open problems during play', () => {
    const { room, host, guest } = setup();
    expect(() => room.activeProblem(guest, 'a')).toThrow();
    room.configure(host, 'start');
    expect(() => room.activeProblem('unknown', 'a')).toThrow();
    expect(() => room.activeProblem(guest, 'missing')).toThrow();
    room.activeProblem(guest, 'a');
    expect(room.state().players.map(p => p.score)).toEqual([0, 0]);
    room.batch(host, 'a', 'python', 'code', 0)(1, 1);
    expect(() => room.activeProblem(guest, 'a')).toThrow();
    vi.advanceTimersByTime(60000);
    expect(() => room.activeProblem(guest, 'b')).toThrow();
});

it('locks configuration at start and never publishes credentials', () => {
    const { room, host, guest } = setup();
    expect(() => room.join()).toThrow();
    expect(() => room.configure(guest, 'start')).toThrow();
    expect(() => room.configure(host, 'set', 'a', -1)).toThrow();
    expect(() => room.configure(host, 'set-timelimit', '', 0)).toThrow();
    expect(() => room.batch(guest, 'a', 'java', 'a', 0)).toThrow();
    room.configure(host, 'remove', 'a');
    room.configure(host, 'start');
    expect(() => room.configure(host, 'remove', 'b')).toThrow();
    expect(() => room.batch(host, 'a', 'java', 'a', 0)).toThrow();
    expect(JSON.stringify(room.state())).not.toContain(guest);
    expect(JSON.stringify(room.state(guest))).not.toContain(host);
});

it('requires consecutive passes and awards each problem once across simultaneous attempts', () => {
    const { room, host, guest } = setup();
    room.configure(host, 'start');
    const finish = room.batch(host, 'a', 'java', 'a', 0);
    expect(() => room.batch(guest, 'a', 'java', 'b', 3)).toThrow();
    room.batch(guest, 'a', 'java', 'b', 0)(2, 3);
    expect(() => room.batch(guest, 'a', 'java', 'c', 2)).toThrow();
    expect(() => room.batch(guest, 'b', 'java', 'b', 2)).toThrow();
    room.batch(guest, 'a', 'java', 'b', 2)(1, 3);
    finish(3, 3);
    expect(() => room.batch(host, 'a', 'java', 'a', 0)).toThrow();
    room.batch(host, 'b', 'cpp', 'code', 0)(2, 2);
    expect(room.state().players.map(p => p.score)).toEqual([150, 100]);
    expect(room.state().winner).toBeNull();
    vi.advanceTimersByTime(60000);
    expect(room.state()).toMatchObject({ finished: true, remaining: 0, winner: room.host.id });
});

it('rejects late completions, expired rooms and stale attempts', () => {
    const { room, host } = setup();
    room.configure(host, 'start');
    const submit = () => room.batch(host, 'a', 'cpp', 'a', 0);
    const old = submit();
    submit()(0, 0);
    old(2, 2);
    const late = submit();
    vi.advanceTimersByTime(60000);
    late(2, 2);
    expect(() => submit()).toThrow();
    expect(room.state()).toMatchObject({ finished: true, winner: null });
    vi.advanceTimersByTime(7200000);
    expect(() => getDuel(room.id)).toThrow();
});

const catalog = [
    { id: 'secret-one', title: 'First hidden title', difficulty: 'Easy' },
    { id: 'secret-two', title: 'Second hidden title', difficulty: 'Medium' },
    { id: 'secret-three', title: 'Third hidden title', difficulty: 'Hard' }
];
const pick = { ids: catalog.map(p => p.id), label: 'Arrays', count: 2, points: { Easy: 50, Medium: 125, Hard: 400 } };

it('keeps picks out of lobby state until start and scores by the actual difficulty', () => {
    const room = createDuel();
    const host = room.host.token;
    const guest = room.join().token;
    room.addRandom(host, pick, catalog);
    room.addRandom(host, { ...pick, count: 1, ids: ['secret-one'] }, catalog);
    for (const token of [host, guest, undefined]) {
        const state = room.state(token);
        expect(state.problems).toEqual([]);
        expect(state.randomPicks).toHaveLength(2);
        expect(JSON.stringify(state)).not.toMatch(/secret-|hidden title/);
    }
    expect(room.problems.size).toBe(0);
    room.configure(host, 'start');
    expect(room.state().randomPicks).toEqual([]);
    expect(room.state().problems.map(p => p.points).sort((a, b) => a - b)).toEqual([50, 125, 400]);
    expect(room.state(host).problems).toEqual(room.state(guest).problems);
    room.batch(guest, 'secret-three', 'java', 'code', 0)(1, 1);
    expect(room.state().players[1].score).toBe(400);
    expect(() => room.addRandom(host, pick, catalog)).toThrow();
});

it('checks random pool edits, fixed exclusions and impossible overlaps before starting', () => {
    const room = createDuel();
    const host = room.host.token;
    const guest = room.join().token;
    expect(() => room.addRandom(guest, pick, catalog)).toThrow();
    expect(() => room.addRandom(host, { ...pick, count: 0 }, catalog)).toThrow();
    expect(() => room.addRandom(host, { ...pick, points: { ...pick.points, Easy: -1 } }, catalog)).toThrow();
    room.addRandom(host, pick, catalog);
    room.configure(host, 'remove-random', room.state().randomPicks[0].id);
    expect(room.state().randomPicks).toEqual([]);
    room.configure(host, 'add', 'secret-two');
    room.addRandom(host, pick, catalog);
    expect(() => room.addRandom(host, pick, catalog)).toThrow();
    expect(() => room.configure(host, 'add', 'secret-one')).toThrow();
    room.configure(host, 'start');
    expect(room.state().problems).toHaveLength(3);
    expect(room.problems.get('secret-two')?.points).toBe(100);
});

it('shows only the configured score for a single difficulty and requires a score for every candidate', () => {
    const room = createDuel();
    const easy = { ...pick, count: 1, points: { Easy: 75 } };
    expect(() => room.addRandom(room.host.token, easy, catalog)).toThrow();
    room.addRandom(room.host.token, { ...easy, ids: ['secret-one'] }, catalog);
    expect(room.state().randomPicks[0].points).toEqual({ Easy: 75 });
});

it('frees the guest seat and protects a cancelled lobby', () => {
    const room = createDuel();
    const guest = room.join().token;
    room.exit(guest, 'leave');
    expect(() => room.seat(guest)).toThrow();
    room.join();
    room.exit(room.host.token, 'end');
    expect(room.state()).toMatchObject({ finished: true, winner: null });
    expect(() => room.configure(room.host.token, 'add', 'a')).toThrow();
    const empty = createDuel();
    empty.exit(empty.host.token, 'cancel');
    expect(() => empty.join()).toThrow();
});

it('ends on current scores and discards outstanding verdicts', () => {
    const { room, host, guest } = setup();
    room.configure(host, 'start');
    room.batch(guest, 'a', 'java', 'code', 0)(1, 1);
    const pending = room.batch(host, 'b', 'java', 'code', 0);
    expect(() => room.exit(guest, 'end')).toThrow();
    expect(() => room.exit(guest, 'leave')).toThrow();
    room.exit(host, 'end');
    pending(1, 1);
    expect(room.state()).toMatchObject({ finished: true, winner: room.guest?.id, remaining: 0 });
    expect(() => room.exit(guest, 'quit')).toThrow();
});

it('awards a forfeit to the opponent even when behind', () => {
    const { room, host, guest } = setup();
    room.configure(host, 'start');
    room.batch(guest, 'a', 'java', 'code', 0)(1, 1);
    room.exit(guest, 'quit');
    expect(room.state()).toMatchObject({ winner: room.host.id, forfeited: room.guest?.id });
});

it('runs private timed practice with random picks and no opponent', () => {
    vi.useFakeTimers();
    const room = createDuel();
    const host = room.host.token;
    room.configure(host, 'practice', '', 1);
    expect(() => room.join()).toThrow();
    expect(() => room.configure(host, 'start')).toThrow();
    room.addRandom(host, pick, catalog);
    room.configure(host, 'start');
    expect(() => room.configure(host, 'practice', '', 0)).toThrow();
    const first = room.state().problems[0];
    room.batch(host, first.slug, 'java', 'code', 0)(1, 1);
    vi.advanceTimersByTime(1801000);
    expect(room.state()).toMatchObject({ practice: true, winner: null, finished: true,
        elapsed: 1800, players: [{ score: first.points }] });
});

it('freezes elapsed time on early solo finishes and protects occupied duels', () => {
    vi.useFakeTimers();
    for (const action of ['end', 'quit'] as const) {
        const room = createDuel();
        const host = room.host.token;
        room.configure(host, 'practice', '', 1);
        room.configure(host, 'add', 'a');
        room.configure(host, 'start');
        vi.advanceTimersByTime(42000);
        room.exit(host, action);
        vi.advanceTimersByTime(5000);
        expect(room.state()).toMatchObject({ winner: null, finished: true, elapsed: 42, forfeited: undefined });
    }
    const { room, host } = setup();
    expect(() => room.configure(host, 'practice', '', 1)).toThrow();
});

it('finishes practice at the last accepted solution and freezes the elapsed time', () => {
    vi.useFakeTimers();
    const room = createDuel();
    const host = room.host.token;
    room.configure(host, 'practice', '', 1);
    room.configure(host, 'add', 'a');
    room.configure(host, 'add', 'b');
    room.configure(host, 'start');
    room.batch(host, 'a', 'java', 'code', 0)(1, 1);
    expect(room.state().finished).toBe(false);
    vi.advanceTimersByTime(12000);
    room.batch(host, 'b', 'java', 'code', 0)(1, 1);
    vi.advanceTimersByTime(5000);
    expect(room.state()).toMatchObject({ finished: true, elapsed: 12, players: [{ score: 200 }] });
});
