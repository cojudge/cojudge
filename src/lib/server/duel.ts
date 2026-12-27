import type { Engine } from '../duelRuntimes';
import { levelOf, levels, type PickRequest, type DuelCatalog } from '../duelPicks';
import { randomInt, randomUUID, createHash } from 'node:crypto';
import { error } from '@sveltejs/kit';

type Attempt = { fingerprint: string; next: number };
type Problem = { slug: string; title: string; points: number; solvedBy?: string };
type Pool = Omit<PickRequest, 'ids'> & { id: string; candidates: Problem[] };

// Match slots to distinct problems. A broad filter can give up a match to a
// narrower filter, so overlapping pools never fail just due to unlucky draws.
function matchPools(pools: Pool[], fixed: Map<string, Problem>, draw: boolean) {
    const slots = pools.flatMap(pool => {
        const candidates = pool.candidates.filter(p => !fixed.has(p.slug));
        if (draw) {
            for (let i = candidates.length - 1; i > 0; i--) {
                const j = randomInt(i + 1);
                [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
            }
        }
        return Array<Problem[]>(pool.count).fill(candidates);
    });
    const owners = new Map<string, number>();
    const chosen: Problem[] = [];
    function assign(slot: number, seen: Set<number>): boolean {
        if (seen.has(slot)) return false;
        seen.add(slot);
        for (const p of slots[slot]) {
            const owner = owners.get(p.slug);
            if (owner !== undefined && !assign(owner, seen)) continue;
            owners.set(p.slug, slot);
            chosen[slot] = p;
            return true;
        }
        return false;
    }
    for (let i = 0; i < slots.length; i++) {
        if (!assign(i, new Set())) error(400, 'Not enough distinct problems. Broaden the filters or reduce the count.');
    }
    return chosen;
}

function player(name: string) {
    return { id: randomUUID().slice(0, 8), token: randomUUID(), name, left: false,
        attempts: new Map<string, Attempt>(),
        // Accepted time (ms since start) and wrong submissions per problem.
        solved: new Map<string, number>(), wrong: new Map<string, number>() };
}
type Player = ReturnType<typeof player>;
const retention = 2 * 60 * 60 * 1000;

export type DuelMode = 'solo' | 'duel' | 'contest';

/** What gets saved to the host's contest history when a session finishes (no code). */
export type ContestRecord = {
    id: string; mode: DuelMode; host: string; hostCompetes: boolean;
    startedAt: number; finishedAt: number; duration: number; penaltyMinutes: number;
    winner: string | null; forfeited: string | null;
    problems: { slug: string; title: string; points: number; solvers: number }[];
    players: { name: string; rank: number; score: number; penalty: number;
        solved: Record<string, number>; wrong: Record<string, number>; left: boolean }[];
};
let archiver: ((record: ContestRecord) => void) | undefined;
/** Register where finished sessions are saved (see contestHistory.ts). */
export function onFinished(save: (record: ContestRecord) => void) { archiver = save; }
export const modes: DuelMode[] = ['solo', 'duel', 'contest'];
const capacity: Record<DuelMode, number> = { solo: 1, duel: 2, contest: 50 };
/** ICPC-style penalty per wrong submission on a problem that is later solved. */
export const penaltyMinutes = 20;

export class Duel {
    readonly id = randomUUID();
    readonly host: Player;
    /** Host first; kicked players are removed, players who quit stay with `left`. */
    players: Player[];
    mode: DuelMode = 'duel';
    /** Contest only: refuse new joins. */
    locked = false;
    /**
     * Invite-link guests normally run code only in Docker. A host who trusts everyone
     * in the room may let guest code use local runtimes, which run unsandboxed as the host.
     */
    guestsUnsandboxed = false;
    readonly runtimeChoices = new Map<string, Engine | null>();
    readonly engines = new Map<string, Engine>();
    /** Contest only: whether the host also competes or just organizes (default). */
    hostCompetes = false;
    private banned = new Set<string>();
    readonly problems = new Map<string, Problem>();
    private pools: Pool[] = [];
    duration = 1800;
    /** When the clock starts; in the future while the start countdown runs. */
    started = 0;
    /** Seconds between Start and the clock starting (multi-player only). */
    countdown = 60;
    endedAt?: number;
    private endedByHost = false;
    private forfeited?: string;
    expires = Date.now() + retention;
    private archived = false;

    constructor(name = 'Host') {
        this.host = player(name);
        this.players = [this.host];
    }

    get practice() { return this.mode === 'solo'; }
    /** The contest clock is running (or has run); false during the start countdown. */
    get begun() { return !!this.started && Date.now() >= this.started; }
    /** Duel: the first accepted solution claims a problem for everyone. */
    get exclusive() { return this.mode === 'duel'; }
    get guests() { return this.players.slice(1); }
    /** Guest seats: the capacity, minus one when the host also plays. */
    private guestSeats(mode: DuelMode) {
        return capacity[mode] - (mode === 'contest' && !this.hostCompetes ? 0 : 1);
    }

    /** Players who appear in the standings and can submit. */
    get competitors() {
        return this.mode === 'contest' && !this.hostCompetes ? this.guests : this.players;
    }

    join(name = 'Guest') {
        if (this.endedAt || this.state().finished) error(409, 'This session has ended.');
        if (this.mode === 'solo') error(409, 'Practice sessions are solo.');
        if (this.mode === 'duel' && this.started) error(409, 'The duel has already started.');
        if (this.locked) error(409, 'The host has locked this contest.');
        if (this.guests.length >= this.guestSeats(this.mode)) error(409, this.mode === 'duel' ? 'Both seats are taken.' : 'This contest is full.');
        const seat = player(name);
        this.players.push(seat);
        return seat;
    }

    seat(token: string) {
        if (this.banned.has(token)) error(403, 'The host removed you from this session.');
        const seat = this.players.find(p => p.token === token);
        if (!seat) error(403, 'Invalid participant credentials.');
        return seat;
    }

    /** A participant other than the host (the only role invite links may use). */
    isGuest(token: string) {
        return !this.banned.has(token) && this.guests.some(p => p.token === token);
    }

    kick(token: string, id: string) {
        if (this.seat(token) !== this.host) error(403, 'Only the host can remove players.');
        if (this.state().finished) error(409, 'This session has ended.');
        if (this.mode === 'duel' && this.started) error(409, 'Players cannot be removed during a duel.');
        const target = this.guests.find(p => p.id === id);
        if (!target) error(404, 'Player not found.');
        this.banned.add(target.token);
        this.players = this.players.filter(p => p !== target);
    }

    private duelDecided() {
        const problems = [...this.problems.values()];
        const open = problems.filter(p => !p.solvedBy).reduce((sum, p) => sum + p.points, 0);
        if (open === 0) return true;
        const scores = this.players.map(p => problems.reduce((sum, q) => sum + (q.solvedBy === p.id ? q.points : 0), 0));
        return scores.length === 2 && Math.abs(scores[0] - scores[1]) > open;
    }

    allowUnsandboxedGuests(token: string, allow: boolean) {
        if (this.seat(token) !== this.host) error(403, 'Only the host can change how guest code runs.');
        if (this.state().finished) error(409, 'This session has ended.');
        this.guestsUnsandboxed = allow;
    }

    lock(token: string, locked: boolean) {
        if (this.seat(token) !== this.host) error(403, 'Only the host can lock the contest.');
        if (this.mode !== 'contest') error(409, 'Only contests can be locked.');
        if (this.state().finished) error(409, 'This session has ended.');
        this.locked = locked;
    }

    setMode(token: string, mode: string) {
        this.checkHost(token);
        if (!modes.includes(mode as DuelMode)) error(400, 'Unknown mode.');
        if (this.guests.length > this.guestSeats(mode as DuelMode)) error(409, 'Too many players have joined for that mode.');
        this.mode = mode as DuelMode;
        if (this.mode !== 'contest') this.locked = false;
    }

    private checkHost(token: string) {
        if (this.seat(token) !== this.host) error(403, 'Only the host can configure the duel.');
        if (this.endedAt) error(409, 'Duel closed.');
        if (this.started) error(409, 'The duel has already started.');
    }

    setup(includeEngines = false) {
        return {
            ...(includeEngines ? { engines: Object.fromEntries(this.runtimeChoices) } : {}),
            hostName: this.host.name, duration: this.duration, countdown: this.countdown,
            hostCompetes: this.hostCompetes, locked: this.locked, guestsUnsandboxed: this.guestsUnsandboxed,
            problems: Array.from(this.problems.values(), ({ slug, points }) => ({ slug, points })),
            picks: this.pools.map(({ label, count, points, candidates }) => ({
                label, count, points, ids: candidates.map(problem => problem.slug)
            }))
        };
    }

    private get size() {
        return this.pools.reduce((n, pool) => n + pool.count, this.problems.size);
    }

    addRandom(token: string, request: PickRequest, catalog: DuelCatalog['problems']) {
        this.checkHost(token);
        const { ids, label, count, points } = request;
        if (!Array.isArray(ids) || !Number.isInteger(count) || count < 1 || count + this.size > 100 ||
            typeof label !== 'string' || !label.trim() || label.length > 512)
            error(400, 'Choose a problem set and a count between 1 and 100 total.');
        if (!points || Object.entries(points).some(([key, value]) =>
            !levels.some(level => level === key) || !Number.isInteger(value) || value < 1 || value > 1000000))
            error(400, 'Choose 1–1,000,000 whole points per difficulty.');
        const allowed = new Set(ids);
        const candidates = catalog.flatMap(({ id, title, difficulty }) => {
            const level = levelOf(difficulty);
            if (!allowed.has(id) || !level) return [];
            const score = points[level];
            if (score === undefined) error(400, 'Missing points for ' + level + '.');
            return [{ slug: id, title, points: score }];
        });
        const pools = [...this.pools, { id: randomUUID(), label, count, points, candidates }];
        matchPools(pools, this.problems, false);
        this.pools = pools;
    }

    configure(token: string, action: string, slug = '', value = 0, title = '') {
        this.checkHost(token);
        const problem = this.problems.get(slug);
        switch (action) {
            case 'add': {
                if (!slug || problem || this.size >= 100) error(400, 'Choose a new problem (maximum 100).');
                const fixed = { slug, title, points: 100 };
                matchPools(this.pools, new Map(this.problems).set(slug, fixed), false);
                this.problems.set(slug, fixed);
                break;
            }
            case 'remove-random':
                if (!this.pools.some(pool => pool.id === slug)) error(404, 'Random pick not found.');
                this.pools = this.pools.filter(pool => pool.id !== slug);
                break;
            case 'remove':
                if (!this.problems.delete(slug)) error(404, 'Problem is not in this duel.');
                break;
            case 'set':
                if (!problem) error(404, 'Problem is not in this duel.');
                if (!Number.isInteger(value) || value < 1 || value > 1000000) error(400, 'Choose 1–1,000,000 whole points.');
                problem.points = value;
                break;
            case 'set-countdown':
                if (!Number.isInteger(value) || value < 0 || value > 3600) error(400, 'Choose a countdown of 0 seconds to 60 minutes.');
                this.countdown = value;
                break;
            case 'set-timelimit':
                if (!Number.isInteger(value) || value < 1 || value > 86400) error(400, 'Choose 1 second to 24 hours.');
                this.duration = value;
                break;
            case 'compete':
                if (this.mode !== 'contest') error(409, 'Only contest hosts can choose whether to compete.');
                if (value === 1 && this.guests.length >= capacity.contest) error(409, 'The contest is full, so you can’t take a seat.');
                this.hostCompetes = value === 1;
                break;
            case 'start':
                if (!this.size) error(409, 'Add a problem before starting.');
                if (this.mode !== 'solo' && this.guests.length < 1) error(409, 'Wait for another player to join.');
                for (const p of matchPools(this.pools, this.problems, true)) this.problems.set(p.slug, p);
                this.pools = [];
                this.started = Date.now() + (this.mode === 'solo' ? 0 : this.countdown * 1000);
                this.expires = this.deadline + retention;
                break;
            default: error(400, 'Unknown duel action.');
        }
    }

    exit(token: string, action: 'end' | 'quit' | 'leave' | 'cancel') {
        const seat = this.seat(token);
        if (this.state().finished) error(409, 'Duel already closed.');
        if ((action === 'end' || action === 'cancel') && seat !== this.host) error(403, 'Only the host can end a duel.');
        if (action === 'leave' && seat === this.host) error(403, 'Use cancel to close the lobby.');
        if (this.begun && (action === 'leave' || action === 'cancel')) error(409, 'The duel has already started.');
        // Before the clock runs (including the start countdown) players can still leave freely.
        if (!this.begun && seat !== this.host) {
            this.players = this.players.filter(p => p !== seat);
            return;
        }
        if (this.mode === 'contest' && action === 'quit') {
            // The contest carries on; the player keeps their standing but can't submit.
            if (seat === this.host) error(403, 'Use end to finish the contest.');
            seat.left = true;
            return;
        }
        if (this.mode === 'duel' && this.begun && action === 'quit') this.forfeited = seat.id;
        this.endedByHost = action === 'end' && this.begun;
        this.endedAt = Date.now();
        this.expires = this.endedAt + retention;
    }

    get deadline() { return this.endedAt ?? this.started + this.duration * 1000; }

    state(token?: string) {
        const problems = [...this.problems.values()].map(p => ({
            ...p, solvers: this.competitors.filter(player => player.solved.has(p.slug)).length
        }));
        const players = this.competitors.map(p => {
            let score = 0, penalty = 0;
            const solved: Record<string, number> = {};
            for (const [slug, at] of p.solved) {
                score += this.problems.get(slug)?.points ?? 0;
                solved[slug] = Math.floor(at / 1000);
                penalty += Math.floor(at / 60000) + penaltyMinutes * (p.wrong.get(slug) ?? 0);
            }
            return { id: p.id, name: p.name, score, penalty, solved, wrong: Object.fromEntries(p.wrong), left: p.left, rank: 0 };
        });
        // Higher score first, then lower penalty; equal results share a rank.
        const order = [...players].sort((a, b) => b.score - a.score || a.penalty - b.penalty);
        order.forEach((p, i) => {
            const prev = order[i - 1];
            p.rank = prev && prev.score === p.score && prev.penalty === p.penalty ? prev.rank : i + 1;
        });
        const remaining = this.endedAt ? 0 : this.started
            ? Math.min(this.duration, Math.max(0, Math.ceil((this.deadline - Date.now()) / 1000))) : this.duration;
        const startsIn = this.started && !this.endedAt ? Math.max(0, Math.ceil((this.started - Date.now()) / 1000)) : 0;
        const finished = remaining === 0;
        let winner: string | null = null;
        if (this.forfeited) winner = players.find(p => p.id !== this.forfeited)?.id ?? null;
        else if (finished && this.begun && this.mode !== 'solo' && players.length >= (this.mode === 'duel' ? 2 : 1)) {
            // Duels are decided on points alone; contests break ties with penalty time.
            // A contest's only competitor still wins if they scored.
            const [first, second] = this.mode === 'duel' ? [...players].sort((a, b) => b.score - a.score) : order;
            const tied = !second ? false : this.mode === 'duel' ? first.score === second.score : first.rank === second.rank;
            if (!tied && (first.score > 0 || this.mode === 'duel')) winner = first.id;
        }
        if (finished && this.begun && !this.archived && archiver) {
            this.archived = true;
            const name = (id: string | null | undefined) => this.players.find(p => p.id === id)?.name ?? null;
            try {
                archiver({
                    id: this.id, mode: this.mode, host: this.host.name, hostCompetes: this.competitors.includes(this.host),
                    startedAt: this.started, finishedAt: Math.min(Date.now(), this.deadline), duration: this.duration, penaltyMinutes,
                    winner: name(winner), forfeited: name(this.forfeited),
                    problems: problems.map(({ slug, title, points, solvers }) => ({ slug, title, points, solvers })),
                    players: [...players].sort((a, b) => a.rank - b.rank)
                        .map(({ name, rank, score, penalty, solved, wrong, left }) => ({ name, rank, score, penalty, solved, wrong, left }))
                });
            } catch (e) { console.error('[duel] could not save contest history', e); }
        }
        const elapsed = this.begun ? Math.max(0, Math.floor((Math.min(Date.now(), this.deadline) - this.started) / 1000)) : 0;
        // During the start countdown nobody (host included) may see which problems were drawn.
        const hidden = this.started && !this.begun && !this.endedAt;
        return { id: this.id, mode: this.mode, practice: this.practice, exclusive: this.exclusive, locked: this.locked,
            host: this.host.id, hostCompetes: this.competitors.includes(this.host), hostName: this.host.name,
            guestsUnsandboxed: this.guestsUnsandboxed,
            capacity: capacity[this.mode], penaltyMinutes,
            elapsed, endedByHost: this.endedByHost, you: token ? this.seat(token).id : undefined, players, problems: hidden ? [] : problems,
            hiddenProblems: hidden ? problems.length : 0,
            randomPicks: this.pools.map(({ id, label, count, points }) => ({ id, label, count, points })),
            forfeited: this.forfeited, duration: this.duration, countdown: this.countdown, startsIn,
            // Clients treat `started` as "the clock is running", so hide it during the countdown.
            started: this.begun ? this.started : 0, remaining, finished, winner };
    }

    /** Statements are only served once the clock runs (never during the start countdown). */
    readableProblem(token: string, slug: string) {
        this.seat(token);
        // Checked first so guessing slugs can't reveal which problems were drawn.
        if (this.started && !this.begun && !this.endedAt) error(409, 'The contest hasn’t started yet.');
        if (!this.problems.has(slug)) error(404, 'Problem is not in this duel.');
    }

    activeProblem(token: string, slug: string) {
        const seat = this.seat(token);
        if (!this.begun || Date.now() >= this.deadline) error(409, this.started && !this.begun ? 'The contest hasn’t started yet.' : 'Duel is not running.');
        const problem = this.problems.get(slug);
        if (!problem) error(404, 'Problem is not in this duel.');
        if (seat.left) error(409, 'You left this contest.');
        if (!this.competitors.includes(seat)) error(403, 'Organizers don’t compete in this contest.');
        if (this.exclusive && problem.solvedBy) error(409, 'Problem already claimed.');
        if (seat.solved.has(slug)) error(409, 'You already solved this problem.');
        return { seat, problem };
    }

    batch(token: string, slug: string, language: string, code: string, offset: number) {
        const { seat, problem } = this.activeProblem(token, slug);
        const fingerprint = createHash('sha256').update(JSON.stringify([language, code])).digest('hex');
        if (offset === 0) seat.attempts.set(slug, { fingerprint, next: 0 });
        const attempt = seat.attempts.get(slug);
        if (!attempt || attempt.fingerprint !== fingerprint || attempt.next !== offset || offset < 0)
            error(409, 'Please submit again from the beginning.');
        attempt.next = -1;
        const live = () => seat.attempts.get(slug) === attempt && !seat.solved.has(slug) &&
            !(this.exclusive && problem.solvedBy) && Date.now() < this.deadline && !seat.left;
        return {
            /** Tests `offset..offset+passed` were accepted. */
            pass: (passed: number, total: number) => {
                if (!live() || passed <= 0) return;
                attempt.next = offset + passed;
                if (attempt.next !== total) return;
                seat.solved.set(slug, Date.now() - this.started);
                problem.solvedBy ??= seat.id;
                const active = this.competitors.filter(p => !p.left);
                // A duel is decided once nothing is left to claim, or once the leader is ahead by
                // more than the unclaimed points (the trailing player can't even tie).
                // Contests end once every remaining player has solved everything.
                const done = this.mode === 'duel' ? this.duelDecided() : active.every(p => this.problems.size === p.solved.size);
                if (done) {
                    this.endedAt = Date.now();
                    this.expires = this.endedAt + retention;
                }
            },
            /** The submission was judged and rejected (wrong answer, error or timeout). */
            fail: () => {
                if (!live()) return;
                seat.attempts.delete(slug);
                seat.wrong.set(slug, (seat.wrong.get(slug) ?? 0) + 1);
            }
        };
    }
}

const rooms = new Map<string, Duel>();
export function createDuel(name?: string) {
    for (const [id, room] of rooms) if (Date.now() >= room.expires) {
        room.state(); // saves the result if a timed-out contest was never polled again
        rooms.delete(id);
    }
    if (rooms.size >= 500) error(503, 'Room limit reached.');
    const room = new Duel(name);
    rooms.set(room.id, room);
    return room;
}

export function getDuel(id: string) {
    const room = rooms.get(id);
    if (!room || Date.now() >= room.expires) error(404, 'Room unavailable or expired.');
    return room;
}
