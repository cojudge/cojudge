import type { Handle } from '@sveltejs/kit';
import { allowedRequest, guestRoom } from './duelShare';

const roomId = /^[a-f0-9-]{36}$/;

function loopback(address: string) {
    return address === '::1' || address === '[::1]' || address === 'localhost' ||
        /^(?:::ffff:)?127(?:\.\d{1,3}){3}$/.test(address);
}

// A standalone server has one port. Only a local connection to the local
// origin gets the full app. Desktop invites already have a dedicated listener.
export const restrictDuelNetwork: Handle = async ({ event, resolve }) => {
    const { url, request, route } = event;
    if (guestRoom.getStore() || (loopback(event.getClientAddress()) && loopback(url.hostname)))
        return resolve(event);

    const denied = () => new Response('Duel access only', { status: 403 });
    const path = url.pathname + url.search;
    if (request.method === 'GET' && route.id === '/duel/[[id]]' && roomId.test(event.params.id ?? '') &&
        allowedRequest('GET', path, event.params.id!)) {
        return guestRoom.run(event.params.id!, () => resolve(event));
    }
    if (route.id !== url.pathname || !allowedRequest(request.method, path, '')) return denied();
    let id: unknown;
    if (request.method === 'POST') {
        const length = Number(request.headers.get('content-length'));
        if (request.headers.get('content-type') !== 'application/json' ||
            !(length > 0 && length <= 1024 * 1024)) return denied();
        const body = await request.clone().json().catch(() => null);
        id = route.id === '/api/duel' ? body?.id : body?.duel?.id;
    } else {
        // The existing job lookup also requires the stored room to match.
        id = url.searchParams.get('jobId')?.split('_')[0];
    }
    if (typeof id !== 'string' || !roomId.test(id)) return denied();
    return guestRoom.run(id, () => resolve(event));
};
