import { expect, it } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { restrictDuelNetwork } from './duelAccess';
import { guestRoom } from './duelShare';

const id = '39d85e7d-6e90-4172-8f2f-03eac31d9a74';

async function visit(path: string, body?: object, peer = '192.168.1.2', host = '192.168.1.1') {
    const url = new URL('http://' + host + path);
    const json = JSON.stringify(body);
    const request = new Request(url, body ? { method: 'POST', body: json,
        headers: { 'content-type': 'application/json', 'content-length': String(json.length) } } : {});
    const lobby = path === '/duel/' + id;
    const event = { url, request, getClientAddress: () => peer, params: lobby ? { id } : {},
        route: { id: lobby ? '/duel/[[id]]' : url.pathname } } as RequestEvent;
    return restrictDuelNetwork({ event, resolve: async () => {
        if (body) expect(await request.json()).toEqual(body);
        return new Response(guestRoom.getStore() ?? 'host');
    } });
}

it('keeps the full app on local host connections only', async () => {
    expect(await (await visit('/', undefined, '127.0.0.1', 'localhost')).text()).toBe('host');
    expect((await visit('/', undefined, '192.168.1.2', 'localhost')).status).toBe(403);
    expect((await visit('/', undefined, '127.0.0.1')).status).toBe(403);
    for (const path of ['/', '/playground', '/recovery', '/api/contests', '/api/plugins', '/api/debug?jobId=xyz', '/api/run?jobId=host']) {
        expect((await visit(path)).status).toBe(403);
        expect((await visit(path, { id })).status).toBe(403);
    }
});

it('keeps a local browser invite separate from the host even on direct navigation', async () => {
    const localGuest = (path: string) => visit(path, undefined, '127.0.0.1', 'guest.localhost');
    expect(await (await localGuest('/duel/' + id)).text()).toBe(id);
    for (const path of ['/', '/playground', '/recovery', '/api/contests', '/api/plugins']) {
        expect((await localGuest(path)).status).toBe(403);
    }
});

it('scopes web guest requests to the room without granting standalone execution', async () => {
    expect(await (await visit('/duel/' + id)).text()).toBe(id);
    expect(await (await visit('/api/duel', { action: 'join', id })).text()).toBe(id);
    for (const route of ['/api/submit', '/api/run']) {
        expect((await visit(route, { language: 'java' })).status).toBe(403);
        expect(await (await visit(route, { duel: { id } })).text()).toBe(id);
        expect(await (await visit(route + '?jobId=' + id + '_abc')).text()).toBe(id);
    }
    expect(guestRoom.getStore()).toBeUndefined();
});
