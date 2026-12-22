import { createServer, type RequestListener } from 'node:http';
import { networkInterfaces } from 'node:os';
import { AsyncLocalStorage } from 'node:async_hooks';
import { error } from '@sveltejs/kit';
import type { Duel } from './duel';

declare global {
    // Installed only by the authenticated desktop sidecar, never by Vite.
    var __cojudgeDuelHandler: RequestListener | undefined;
}

export const guestRoom = new AsyncLocalStorage<string>();
const shares = new Map<string, { invite: string; close: () => void }>();

export function addresses() {
    return ['127.0.0.1', ...Object.values(networkInterfaces()).flatMap(list =>
        (list ?? []).filter(i => i.family === 'IPv4' && !i.internal &&
            /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(i.address))
            .map(i => i.address))];
}

/**
 * The server's network addresses that accept connections on `port`. A dev server
 * started without `--host 0.0.0.0` listens on loopback only, so its LAN addresses
 * refuse connections and must not be offered as invite links.
 */
const probes = new Map<number, { at: number; result: Promise<{ all: string[]; open: string[] }> }>();

export function reachable(port: number) {
    // Cached briefly: the host's lobby polls every second.
    const cached = probes.get(port);
    if (cached && Date.now() - cached.at < 10_000) return cached.result;
    const result = probeAddresses(port);
    probes.set(port, { at: Date.now(), result });
    return result;
}

async function probeAddresses(port: number) {
    const { connect } = await import('node:net');
    const ips = addresses().filter(ip => ip !== '127.0.0.1');
    const open = await Promise.all(ips.map(ip => new Promise<boolean>(resolve => {
        const socket = connect({ host: ip, port, timeout: 400 });
        const done = (ok: boolean) => { socket.destroy(); resolve(ok); };
        socket.once('connect', () => done(true));
        socket.once('error', () => done(false));
        socket.once('timeout', () => done(false));
    })));
    return { all: ips, open: ips.filter((_, i) => open[i]) };
}

/**
 * Error text for invite-link guests: never reveal the host's paths, user name or
 * Docker setup. A missing Docker engine gets an explanation the guest can relay.
 */
export function guestSafeError(message: string) {
    if (/docker|\.sock|ENOENT|ECONNREFUSED|EACCES/i.test(message))
        return 'The host can’t judge guest code right now: Docker isn’t running on the host’s computer. Ask the host to start Docker (or OrbStack) and try again.';
    return message
        .replace(/(?:[A-Za-z]:\\|\/)(?:Users|home|root|private|var\/folders)[^\s'"`)]*/g, '<host path>')
        .replace(/[A-Za-z]:\\[^\s'"`)]+/g, '<host path>');
}

export function sharedInvite(id: string) {
    return shares.get(id)?.invite;
}

export function stopSharing(id: string) {
    shares.get(id)?.close();
}

export function allowedRequest(method: string, path: string, id: string) {
    if (method === 'POST') return ['/api/duel', '/api/submit', '/api/run', '/api/debug'].includes(path);
    if (method !== 'GET') return false;
    return path === '/duel/' + id || /^\/api\/(?:submit|run|debug)\?jobId=[\w-]+$/.test(path) ||
        (/^\/_app\/immutable\/[a-zA-Z0-9_./-]+$/.test(path) && !path.includes('..'));
}

export async function shareRoom(room: Duel, address: string) {
    const handler = globalThis.__cojudgeDuelHandler;
    if (!handler || !addresses().includes(address)) error(400, 'Choose a local interface.');
    if (shares.has(room.id)) error(409, 'Stop the current invite first.');
    let origin = '';
    const server = createServer({ requestTimeout: 15000 }, (req, res) => {
        const path = req.url ?? '';
        if (!origin || 'http://' + req.headers.host !== origin ||
            (req.headers.origin && req.headers.origin !== origin) ||
            !allowedRequest(req.method ?? '', path, room.id)) {
            res.writeHead(403).end('Duel access only');
            return;
        }
        if (req.method === 'POST' && (req.headers['content-type'] !== 'application/json' ||
            !req.headers['content-length'] || Number(req.headers['content-length']) > 1024 * 1024)) {
            res.writeHead(413).end('Expected JSON up to 1 MiB');
            return;
        }
        // No desktop cookies, method overrides, forwarded headers or route hints.
        req.headers = { host: req.headers.host, accept: path.startsWith('/api/') ? 'application/json' : '*/*', ...(req.method === 'POST' ? {
            'content-type': 'application/json', 'content-length': req.headers['content-length']
        } : {}) };
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('X-Frame-Options', 'DENY');
        guestRoom.run(room.id, () => {
            Promise.resolve().then(() => handler(req, res)).catch(() => res.destroy());
        });
    });
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, address, () => resolve());
    });
    const bound = server.address();
    if (!bound || typeof bound === 'string' || shares.has(room.id)) {
        server.close();
        error(409, 'Could not open this invite.');
    }
    origin = 'http://' + address + ':' + bound.port;
    const timer = setInterval(() => {
        const end = room.started || room.endedAt ? room.deadline + 60000 : room.expires;
        if (Date.now() >= end) stopSharing(room.id);
    }, 5000);
    timer.unref();
    shares.set(room.id, {
        invite: origin + '/duel/' + room.id,
        close() {
            clearInterval(timer);
            shares.delete(room.id);
            server.close();
            server.closeAllConnections();
        }
    });
}
