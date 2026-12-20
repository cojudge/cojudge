import { afterEach, expect, it, vi } from 'vitest';
import { createDuel } from './duel';
import { allowedRequest, guestRoom, shareRoom, sharedInvite, stopSharing } from './duelShare';
import { LocalWorkspace } from '../runners/LocalWorkspace';

vi.mock('./plugins', () => ({
    runtimePlugin: () => { throw new Error('Network jobs must not inspect local runtimes'); }
}));

afterEach(() => { delete globalThis.__cojudgeDuelHandler; });

it('only serves the invited room, immutable assets and the duel judge routes', () => {
    expect(allowedRequest('GET', '/duel/abc', 'abc')).toBe(true);
    expect(allowedRequest('GET', '/_app/immutable/chunks/editor.js', 'abc')).toBe(true);
    expect(allowedRequest('POST', '/api/duel', 'abc')).toBe(true);
    expect(allowedRequest('POST', '/api/submit', 'abc')).toBe(true);
    for (const endpoint of ['/api/run', '/api/debug']) {
        expect(allowedRequest('POST', endpoint, 'abc')).toBe(true);
        expect(allowedRequest('GET', endpoint + '?jobId=123', 'abc')).toBe(true);
        expect(allowedRequest('GET', endpoint, 'abc')).toBe(false);
    }
    for (const path of ['/', '/duel/other', '/api/image/pull', '/api/plugins', '/api/export', '/__cojudge_bootstrap']) {
        expect(allowedRequest('GET', path, 'abc')).toBe(false);
        expect(allowedRequest('POST', path, 'abc')).toBe(false);
    }
});

it('keeps network execution isolated across async work and revokes access', async () => {
    const room = createDuel();
    globalThis.__cojudgeDuelHandler = async (req, res) => {
        const ws = await LocalWorkspace.forLanguage('python');
        res.end(JSON.stringify({ id: guestRoom.getStore(), local: !!ws, cookies: req.headers.cookie }));
    };
    await shareRoom(room, '127.0.0.1');
    const invite = sharedInvite(room.id)!;
    try {
        const response = await fetch(invite, { headers: { cookie: 'private' } });
        expect(await response.json()).toEqual({ id: room.id, local: false });
        expect(guestRoom.getStore()).toBeUndefined();
        expect((await fetch(invite, { headers: { origin: 'https://example.invalid' } })).status).toBe(403);
        expect((await fetch(new URL('/api/plugins', invite))).status).toBe(403);
    } finally {
        stopSharing(room.id);
    }
    expect(sharedInvite(room.id)).toBeUndefined();
    await expect(fetch(invite)).rejects.toThrow();
});
