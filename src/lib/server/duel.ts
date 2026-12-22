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
    return { id: randomUUID().slice(0, 8), token: randomUUID(), name,
        attempts: new Map<string, Attempt>() };
}
type Player = ReturnType<typeof player>;
const retention = 2 * 60 * 60 * 1000;

export class Duel {
    readonly id = randomUUID();
    readonly host: Player;
    guest?: Player;
    practice = false;
    readonly problems = new Map<string, Problem>();
    private pools: Pool[] = [];
    duration = 1800;
    started = 0;
    endedAt?: number;
    private forfeited?: string;
    expires = Date.now() + retention;

    constructor(name = 'Host') { this.host = player(name); }

    join(name = 'Guest') {
        if (this.endedAt) error(409, 'Lobby cancelled.');
        if (this.practice) error(409, 'Practice sessions are solo.');
        if (this.guest) error(409, 'Both seats are taken.');
        return this.guest = player(name);
    }

    seat(token: string) {
        if (token === this.host.token) return this.host;
        if (this.guest && token === this.guest.token) return this.guest;
        error(403, 'Invalid participant credentials.');
    }

    private checkHost(token: string) {
        if (this.seat(token) !== this.host) error(403, 'Only the host can configure the duel.');
        if (this.endedAt) error(409, 'Duel closed.');
        if (this.started) error(409, 'The duel has already started.');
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
            case 'set-timelimit':
                if (!Number.isInteger(value) || value < 1 || value > 86400) error(400, 'Choose 1 second to 24 hours.');
                this.duration = value;
                break;
            case 'practice':
                if (this.guest) error(409, 'A guest has already joined.');
                this.practice = value === 1;
                break;
            case 'start':
                if (this.practice && !this.size) error(409, 'Add a problem before starting practice.');
                if (!this.practice && (!this.guest || !this.size)) error(409, 'Add a problem and wait for a guest.');
                for (const p of matchPools(this.pools, this.problems, true)) this.problems.set(p.slug, p);
                this.pools = [];
                this.started = Date.now();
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
        if (this.started && (action === 'leave' || action === 'cancel')) error(409, 'The duel has already started.');
        if (!this.started && seat === this.guest) {
            this.guest = undefined;
            return;
        }
        if (!this.practice && this.started && action === 'quit') this.forfeited = seat.id;
        this.endedAt = Date.now();
        this.expires = this.endedAt + retention;
    }

    get deadline() { return this.endedAt ?? this.started + this.duration * 1000; }

    state(token?: string) {
        const problems = [...this.problems.values()];
        const players = [this.host, ...(this.guest ? [this.guest] : [])].map(({ id, name }) => ({
            id, name, score: problems.reduce((sum, p) => sum + (p.solvedBy === id ? p.points : 0), 0)
        }));
        const remaining = this.endedAt ? 0 : this.started ? Math.max(0, Math.ceil((this.deadline - Date.now()) / 1000)) : this.duration;
        const finished = remaining === 0;
        const winner = this.forfeited ? players.find(p => p.id !== this.forfeited)!.id
            : finished && this.started && this.guest && players[0].score !== players[1].score
            ? players[players[0].score > players[1].score ? 0 : 1].id : null;
        const elapsed = this.started ? Math.floor((Math.min(Date.now(), this.deadline) - this.started) / 1000) : 0;
        return { id: this.id, practice: this.practice, elapsed, you: token ? this.seat(token).id : undefined, players, problems,
            randomPicks: this.pools.map(({ id, label, count, points }) => ({ id, label, count, points })),
            forfeited: this.forfeited, duration: this.duration, started: this.started, remaining, finished, winner };
    }

    activeProblem(token: string, slug: string) {
        const seat = this.seat(token);
        const problem = this.problems.get(slug);
        if (!problem) error(404, 'Problem is not in this duel.');
        if (!this.started || Date.now() >= this.deadline) error(409, 'Duel is not running.');
        if (problem.solvedBy) error(409, 'Problem already claimed.');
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
        return (passed: number, total: number) => {
            if (seat.attempts.get(slug) !== attempt || problem.solvedBy || Date.now() >= this.deadline || passed <= 0) return;
            attempt.next = offset + passed;
            if (attempt.next === total) {
                problem.solvedBy = seat.id;
                if (this.practice && [...this.problems.values()].every(p => p.solvedBy)) {
                    this.endedAt = Date.now();
                    this.expires = this.endedAt + retention;
                }
            }
        };
    }
}

const rooms = new Map<string, Duel>();
export function createDuel(name?: string) {
    for (const [id, room] of rooms) if (Date.now() >= room.expires) rooms.delete(id);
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
