import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDuel, getDuel } from './duel';

afterEach(() => { vi.useRealTimers(); });

function setup() {
    vi.useFakeTimers();
    const room = createDuel('Alex');
    room.countdown = 0;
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
    room.batch(host, 'a', 'python', 'code', 0).pass(1, 1);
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
    room.batch(guest, 'a', 'java', 'b', 0).pass(2, 3);
    expect(() => room.batch(guest, 'a', 'java', 'c', 2)).toThrow();
    expect(() => room.batch(guest, 'b', 'java', 'b', 2)).toThrow();
    room.batch(guest, 'a', 'java', 'b', 2).pass(1, 3);
    finish.pass(3, 3);
    expect(() => room.batch(host, 'a', 'java', 'a', 0)).toThrow();
    room.batch(host, 'b', 'cpp', 'code', 0).pass(2, 2);
    expect(room.state().players.map(p => p.score)).toEqual([150, 100]);
    // Every problem is claimed, so the duel ends right away.
    expect(room.state()).toMatchObject({ finished: true, remaining: 0, winner: room.host.id });
});

it('rejects late completions, expired rooms and stale attempts', () => {
    const { room, host } = setup();
    room.configure(host, 'start');
    const submit = () => room.batch(host, 'a', 'cpp', 'a', 0);
    const old = submit();
    submit().pass(0, 0);
    old.pass(2, 2);
    const late = submit();
    vi.advanceTimersByTime(60000);
    late.pass(2, 2);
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
    room.countdown = 0;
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
    room.batch(guest, 'secret-three', 'java', 'code', 0).pass(1, 1);
    expect(room.state().players[1].score).toBe(400);
    expect(() => room.addRandom(host, pick, catalog)).toThrow();
});

it('checks random pool edits, fixed exclusions and impossible overlaps before starting', () => {
    const room = createDuel();
    room.countdown = 0;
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
    room.countdown = 0;
    const easy = { ...pick, count: 1, points: { Easy: 75 } };
    expect(() => room.addRandom(room.host.token, easy, catalog)).toThrow();
    room.addRandom(room.host.token, { ...easy, ids: ['secret-one'] }, catalog);
    expect(room.state().randomPicks[0].points).toEqual({ Easy: 75 });
});

it('frees the guest seat and protects a cancelled lobby', () => {
    const room = createDuel();
    room.countdown = 0;
    const guest = room.join().token;
    room.exit(guest, 'leave');
    expect(() => room.seat(guest)).toThrow();
    room.join();
    room.exit(room.host.token, 'end');
    expect(room.state()).toMatchObject({ finished: true, winner: null });
    expect(() => room.configure(room.host.token, 'add', 'a')).toThrow();
    const empty = createDuel();
    empty.countdown = 0;
    empty.exit(empty.host.token, 'cancel');
    expect(() => empty.join()).toThrow();
});

it('ends on current scores and discards outstanding verdicts', () => {
    const { room, host, guest } = setup();
    room.configure(host, 'start');
    room.batch(guest, 'a', 'java', 'code', 0).pass(1, 1);
    const pending = room.batch(host, 'b', 'java', 'code', 0);
    expect(() => room.exit(guest, 'end')).toThrow();
    expect(() => room.exit(guest, 'leave')).toThrow();
    room.exit(host, 'end');
    pending.pass(1, 1);
    expect(room.state()).toMatchObject({ finished: true, winner: room.guests[0]?.id, remaining: 0 });
    expect(() => room.exit(guest, 'quit')).toThrow();
});

it('awards a forfeit to the opponent even when behind', () => {
    const { room, host, guest } = setup();
    room.configure(host, 'start');
    room.batch(guest, 'a', 'java', 'code', 0).pass(1, 1);
    room.exit(guest, 'quit');
    expect(room.state()).toMatchObject({ winner: room.host.id, forfeited: room.guests[0]?.id });
});

it('runs private timed practice with random picks and no opponent', () => {
    vi.useFakeTimers();
    const room = createDuel();
    room.countdown = 0;
    const host = room.host.token;
    room.setMode(host, 'solo');
    expect(() => room.join()).toThrow();
    expect(() => room.configure(host, 'start')).toThrow();
    room.addRandom(host, pick, catalog);
    room.configure(host, 'start');
    expect(() => room.setMode(host, 'duel')).toThrow();
    const first = room.state().problems[0];
    room.batch(host, first.slug, 'java', 'code', 0).pass(1, 1);
    vi.advanceTimersByTime(1801000);
    expect(room.state()).toMatchObject({ practice: true, winner: null, finished: true,
        elapsed: 1800, players: [{ score: first.points }] });
});

it('freezes elapsed time on early solo finishes and protects occupied duels', () => {
    vi.useFakeTimers();
    for (const action of ['end', 'quit'] as const) {
        const room = createDuel();
        room.countdown = 0;
        const host = room.host.token;
        room.setMode(host, 'solo');
        room.configure(host, 'add', 'a');
        room.configure(host, 'start');
        vi.advanceTimersByTime(42000);
        room.exit(host, action);
        vi.advanceTimersByTime(5000);
        expect(room.state()).toMatchObject({ winner: null, finished: true, elapsed: 42, forfeited: undefined });
    }
    const { room, host } = setup();
    expect(() => room.setMode(host, 'solo')).toThrow();
});

it('finishes practice at the last accepted solution and freezes the elapsed time', () => {
    vi.useFakeTimers();
    const room = createDuel();
    room.countdown = 0;
    const host = room.host.token;
    room.setMode(host, 'solo');
    room.configure(host, 'add', 'a');
    room.configure(host, 'add', 'b');
    room.configure(host, 'start');
    room.batch(host, 'a', 'java', 'code', 0).pass(1, 1);
    expect(room.state().finished).toBe(false);
    vi.advanceTimersByTime(12000);
    room.batch(host, 'b', 'java', 'code', 0).pass(1, 1);
    vi.advanceTimersByTime(5000);
    expect(room.state()).toMatchObject({ finished: true, elapsed: 12, players: [{ score: 200 }] });
});

describe('contests', () => {
    /** SvelteKit's error() keeps the text in `body.message`, not `message`. */
    function rejects(fn: () => unknown, text: RegExp) {
        try { fn(); } catch (e: any) { expect(e.body?.message).toMatch(text); return; }
        throw new Error('Expected a rejection matching ' + text);
    }

    function contest(players = 3) {
        vi.useFakeTimers();
        const room = createDuel('Host');
        room.countdown = 0;
        const host = room.host.token;
        room.setMode(host, 'contest');
        room.configure(host, 'add', 'a');
        room.configure(host, 'add', 'b');
        const tokens = Array.from({ length: players }, (_, i) => room.join('P' + i).token);
        return { room, host, tokens };
    }

    it('lets every player score each problem and ranks ties by penalty time', () => {
        const { room, host, tokens: [p0, p1, p2] } = contest();
        room.configure(host, 'start');
        vi.advanceTimersByTime(5 * 60000);
        room.batch(p0, 'a', 'java', 'x', 0).fail();
        room.batch(p0, 'a', 'java', 'y', 0).pass(1, 1);   // 5 min + 20 penalty
        vi.advanceTimersByTime(5 * 60000);
        room.batch(p1, 'a', 'java', 'z', 0).pass(1, 1);   // 10 min, same problem still open
        rejects(() => room.activeProblem(p1, 'a'), /already solved/);
        room.activeProblem(p2, 'a');
        room.exit(host, 'end');
        const state = room.state();
        const byId = Object.fromEntries(state.players.map(p => [p.id, p]));
        const [id0, id1, id2] = room.guests.map(p => p.id);
        expect(byId[id0]).toMatchObject({ score: 100, penalty: 25, rank: 2, wrong: { a: 1 } });
        expect(byId[id1]).toMatchObject({ score: 100, penalty: 10, rank: 1 });
        expect(byId[id2]).toMatchObject({ score: 0, rank: 3 });
        expect(byId[room.host.id]).toBeUndefined(); // the host organizes by default
        expect(state).toMatchObject({ winner: id1, exclusive: false });
        expect(state.problems.find(p => p.slug === 'a')).toMatchObject({ solvers: 2, solvedBy: id0 });
    });

    it('allows late joins until locked and caps capacity', () => {
        const { room, host, tokens } = contest(2);
        room.configure(host, 'start');
        const late = room.join('Late').token;
        room.activeProblem(late, 'a');
        room.lock(host, true);
        rejects(() => room.join('Blocked'), /locked/);
        room.lock(host, false);
        while (room.guests.length < 50) room.join();
        rejects(() => room.join(), /full/);
        expect(() => room.lock(tokens[0], true)).toThrow();
    });

    it('kicks players for good, even mid-contest', () => {
        const { room, host, tokens: [p0, p1] } = contest(2);
        room.configure(host, 'start');
        const id0 = room.guests[0].id;
        expect(() => room.kick(p1, id0)).toThrow();
        expect(() => room.kick(host, room.host.id)).toThrow();
        room.kick(host, id0);
        rejects(() => room.seat(p0), /removed/);
        expect(room.isGuest(p0)).toBe(false);
        expect(room.state().players.map(p => p.id)).not.toContain(id0);
        room.activeProblem(p1, 'a');
    });

    it('keeps quitters in the standings without ending the contest', () => {
        const { room, host, tokens: [p0, p1] } = contest(2);
        room.configure(host, 'start');
        room.batch(p0, 'a', 'java', 'x', 0).pass(1, 1);
        room.exit(p0, 'quit');
        rejects(() => room.activeProblem(p0, 'b'), /left/);
        expect(() => room.exit(host, 'quit')).toThrow();
        expect(room.state()).toMatchObject({ finished: false });
        expect(room.state().players.find(p => p.left)).toMatchObject({ score: 100 });
        room.activeProblem(p1, 'a');
    });

    it('shows the frozen duration and host ending to both sides, excluding countdown', () => {
        const { room, host, tokens: [guest] } = contest(1);
        room.countdown = 10;
        room.configure(host, 'set-timelimit', '', 1800);
        room.configure(host, 'start');
        vi.advanceTimersByTime(52000);
        room.exit(host, 'end');
        vi.advanceTimersByTime(2000000);
        for (const token of [host, guest]) {
            expect(room.state(token)).toMatchObject({ endedByHost: true, elapsed: 42, duration: 1800 });
        }
    });

    it('does not attribute a timeout to the host', () => {
        const { room, host } = contest(1);
        room.configure(host, 'start');
        vi.advanceTimersByTime(room.duration * 1000);
        expect(room.state()).toMatchObject({ finished: true, endedByHost: false, elapsed: room.duration });
    });

    it('ends once every active player has solved everything', () => {
        const { room, host, tokens: [p0] } = contest(1);
        room.configure(host, 'start');
        for (const slug of ['a', 'b']) room.batch(p0, slug, 'java', 'x', 0).pass(1, 1);
        expect(room.state()).toMatchObject({ finished: true, endedByHost: false });
    });

    it('only allows mode changes that fit the players and keeps duel kicks to the lobby', () => {
        const { room, host } = contest(2);
        rejects(() => room.setMode(host, 'duel'), /Too many/);
        expect(() => room.setMode(host, 'bogus')).toThrow();
        const duel = createDuel();
        duel.countdown = 0;
        const g = duel.join('G');
        duel.configure(duel.host.token, 'add', 'a');
        duel.configure(duel.host.token, 'start');
        expect(() => duel.kick(duel.host.token, duel.guests[0].id)).toThrow();
        expect(() => duel.join()).toThrow();
        expect(g.token).toBeTruthy();
    });

    it('keeps an organizing host out of the standings unless they opt in', () => {
        const { room, host, tokens: [p0] } = contest(1);
        expect(room.state()).toMatchObject({ host: room.host.id, hostCompetes: false });
        room.configure(host, 'compete', '', 1);
        expect(room.state().players.map(p => p.id)).toContain(room.host.id);
        room.configure(host, 'compete', '', 0);
        room.configure(host, 'start');
        rejects(() => room.activeProblem(host, 'a'), /Organizers/);
        room.activeProblem(p0, 'a');
        expect(() => room.configure(host, 'compete', '', 1)).toThrow(); // lobby only
        const duel = createDuel();
        duel.countdown = 0;
        expect(() => duel.configure(duel.host.token, 'compete', '', 1)).toThrow();
    });

    it('runs a start countdown during which players can still join or leave', () => {
        vi.useFakeTimers();
        const room = createDuel();
        const host = room.host.token;
        room.setMode(host, 'contest');
        room.configure(host, 'add', 'a');
        expect(room.countdown).toBe(60);
        expect(() => room.configure(host, 'set-countdown', '', -1)).toThrow();
        room.configure(host, 'set-countdown', '', 30);
        const p0 = room.join('P0').token;
        room.configure(host, 'start');
        expect(room.state()).toMatchObject({ started: 0, startsIn: 30, remaining: 1800, finished: false });
        rejects(() => room.activeProblem(p0, 'a'), /hasn’t started/);
        expect(() => room.configure(host, 'add', 'b')).toThrow(); // settings are frozen
        const p1 = room.join('P1').token;
        room.exit(p1, 'leave');                                   // leaving is free before the clock
        expect(room.players.length).toBe(2);
        vi.advanceTimersByTime(30000);
        expect(room.state()).toMatchObject({ startsIn: 0, remaining: 1800 });
        expect(room.state().started).toBeGreaterThan(0);
        room.activeProblem(p0, 'a');
        vi.advanceTimersByTime(1800000);
        expect(room.state()).toMatchObject({ finished: true, remaining: 0 });
    });

    it('cancels cleanly during the countdown and never counts down solo practice', () => {
        vi.useFakeTimers();
        const room = createDuel();
        const host = room.host.token;
        room.configure(host, 'add', 'a');
        room.join('G');
        room.configure(host, 'start');
        room.exit(host, 'cancel');
        expect(room.state()).toMatchObject({ finished: true, started: 0, winner: null, startsIn: 0 });
        const solo = createDuel();
        solo.setMode(solo.host.token, 'solo');
        solo.configure(solo.host.token, 'add', 'a');
        solo.configure(solo.host.token, 'start');
        expect(solo.state().startsIn).toBe(0);
        solo.activeProblem(solo.host.token, 'a');
    });

    it('hides drawn problems and statements from everyone during the countdown', () => {
        vi.useFakeTimers();
        const room = createDuel();
        const host = room.host.token;
        room.setMode(host, 'contest');
        room.configure(host, 'set-countdown', '', 30);
        room.addRandom(host, pick, catalog);
        const p0 = room.join('P0').token;
        room.configure(host, 'start');
        for (const token of [host, p0, undefined]) {
            expect(room.state(token)).toMatchObject({ problems: [], hiddenProblems: room.problems.size, randomPicks: [] });
        }
        const slug = [...room.problems.keys()][0];
        rejects(() => room.readableProblem(p0, slug), /hasn’t started/);
        rejects(() => room.readableProblem(host, slug), /hasn’t started/);
        rejects(() => room.readableProblem(p0, 'not-drawn'), /hasn’t started/); // no membership oracle
        vi.advanceTimersByTime(30000);
        expect(room.state(p0)).toMatchObject({ hiddenProblems: 0 });
        expect(room.state(p0).problems.map(p => p.slug)).toContain(slug);
        room.readableProblem(p0, slug);
    });

    it('lets only the host allow unsandboxed guest code', () => {
        const { room, host, tokens: [p0] } = contest(1);
        expect(room.state().guestsUnsandboxed).toBe(false);
        expect(() => room.allowUnsandboxedGuests(p0, true)).toThrow();
        room.allowUnsandboxedGuests(host, true);
        expect(room.state().guestsUnsandboxed).toBe(true);
    });

    it('names the only scoring competitor of a contest as the winner', () => {
        const { room, host, tokens: [p0] } = contest(1);
        room.configure(host, 'start');
        room.batch(p0, 'a', 'java', 'x', 0).pass(1, 1);
        room.exit(host, 'end');
        expect(room.state().winner).toBe(room.guests[0].id);
    });

    it('ends a duel as soon as every problem is claimed', () => {
        vi.useFakeTimers();
        const room = createDuel();
        room.countdown = 0;
        const host = room.host.token;
        room.configure(host, 'add', 'a');
        room.configure(host, 'add', 'b');
        const g = room.join('G').token;
        room.configure(host, 'start');
        room.batch(g, 'a', 'java', 'x', 0).pass(1, 1);
        expect(room.state().finished).toBe(false);
        room.batch(g, 'b', 'java', 'x', 0).pass(1, 1);
        expect(room.state()).toMatchObject({ finished: true, winner: room.guests[0].id });
    });

    it('ends a duel early once the trailing player cannot catch up', () => {
        vi.useFakeTimers();
        const room = createDuel();
        room.countdown = 0;
        const host = room.host.token;
        for (const slug of ['a', 'b', 'c']) room.configure(host, 'add', slug);
        room.configure(host, 'set', 'a', 300);          // a = 300, b = c = 100
        const g = room.join('G').token;
        room.configure(host, 'start');
        room.batch(g, 'b', 'java', 'x', 0).pass(1, 1);   // 100 vs 0, 400 still open
        expect(room.state().finished).toBe(false);
        room.batch(g, 'c', 'java', 'x', 0).pass(1, 1);   // 200 vs 0, 300 open: still catchable
        expect(room.state().finished).toBe(false);
        room.batch(g, 'a', 'java', 'x', 0).pass(1, 1);   // all claimed
        expect(room.state()).toMatchObject({ finished: true, winner: room.guests[0].id });

        const tie = createDuel();
        tie.countdown = 0;
        tie.configure(tie.host.token, 'add', 'a');
        tie.configure(tie.host.token, 'add', 'b');
        tie.configure(tie.host.token, 'add', 'c');
        tie.configure(tie.host.token, 'set', 'c', 200); // a = b = 100, c = 200
        const t = tie.join('T').token;
        tie.configure(tie.host.token, 'start');
        tie.batch(t, 'a', 'java', 'x', 0).pass(1, 1);
        tie.batch(t, 'b', 'java', 'x', 0).pass(1, 1);  // 200 vs 0 with exactly 200 open: a tie is still possible
        expect(tie.state().finished).toBe(false);

        const lead = createDuel();
        lead.countdown = 0;
        lead.configure(lead.host.token, 'add', 'a');
        lead.configure(lead.host.token, 'add', 'b');
        lead.configure(lead.host.token, 'set', 'a', 300); // a = 300, b = 100
        const l = lead.join('L').token;
        lead.configure(lead.host.token, 'start');
        lead.batch(l, 'a', 'java', 'x', 0).pass(1, 1);  // 300 vs 0 with 100 open: decided
        expect(lead.state()).toMatchObject({ finished: true, winner: lead.guests[0].id });
    });
});

