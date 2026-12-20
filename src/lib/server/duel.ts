import { randomUUID, createHash } from 'node:crypto';
import { error } from '@sveltejs/kit';

type Attempt = { fingerprint: string; next: number };
type Problem = { slug: string; title: string; points: number; solvedBy?: string };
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
    readonly problems = new Map<string, Problem>();
    duration = 1800;
    started = 0;
    expires = Date.now() + retention;

    constructor(name = 'Host') { this.host = player(name); }

    join(name = 'Guest') {
        if (this.guest) error(409, 'Both seats are taken.');
        return this.guest = player(name);
    }

    seat(token: string) {
        if (token === this.host.token) return this.host;
        if (this.guest && token === this.guest.token) return this.guest;
        error(403, 'Invalid participant credentials.');
    }

    configure(token: string, action: string, slug = '', value = 0, title = '') {
        if (this.seat(token) !== this.host) error(403, 'Only the host can configure the duel.');
        if (this.started) error(409, 'The duel has already started.');
        const problem = this.problems.get(slug);
        switch (action) {
            case 'add':
                if (!slug || problem || this.problems.size >= 100) error(400, 'Choose a new problem (maximum 100).');
                this.problems.set(slug, { slug, title, points: 100 });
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
            case 'start':
                if (!this.guest || !this.problems.size) error(409, 'Add a problem and wait for a guest.');
                this.started = Date.now();
                this.expires = this.deadline + retention;
                break;
            default: error(400, 'Unknown duel action.');
        }
    }

    get deadline() { return this.started + this.duration * 1000; }

    state(token?: string) {
        const problems = [...this.problems.values()];
        const players = [this.host, ...(this.guest ? [this.guest] : [])].map(({ id, name }) => ({
            id, name, score: problems.reduce((sum, p) => sum + (p.solvedBy === id ? p.points : 0), 0)
        }));
        const remaining = this.started ? Math.max(0, Math.ceil((this.deadline - Date.now()) / 1000)) : this.duration;
        const finished = remaining === 0;
        const winner = finished && players[0].score !== players[1].score
            ? players[players[0].score > players[1].score ? 0 : 1].id : null;
        return { id: this.id, you: token ? this.seat(token).id : undefined, players, problems,
            duration: this.duration, started: this.started, remaining, finished, winner };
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
            if (attempt.next === total) problem.solvedBy = seat.id;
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
