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
