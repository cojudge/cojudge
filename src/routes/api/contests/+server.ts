import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getContest, listContests } from '$lib/server/contestHistory';
import { guestRoom } from '$lib/server/duelShare';

/** The host's own contest history. Never reachable through a duel invite link. */
export const GET: RequestHandler = ({ url }) => {
    if (guestRoom.getStore()) error(403, 'Contest history is only available to the host.');
    const id = url.searchParams.get('id');
    if (!id) return json(listContests(), { headers: { 'Cache-Control': 'no-store' } });
    const record = getContest(id);
    if (!record) error(404, 'Contest not found in your history.');
    return json(record, { headers: { 'Cache-Control': 'no-store' } });
};
