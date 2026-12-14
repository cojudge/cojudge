import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	applyChanges,
	isPlaygroundServerStorageEnabled,
	listEntries,
	PlaygroundStorageError,
	type ApplyRequest
} from '$lib/server/playgroundFiles';

const disabled = () =>
	json({ disabled: true, entries: [], error: 'Playground server storage is disabled on this server' }, { status: 403 });

function fail(err: unknown) {
	if (err instanceof PlaygroundStorageError) return json({ error: err.message }, { status: err.status });
	console.error('[playground-files]', err);
	return json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
}

/** List every playground entry (metadata + content). */
export const GET: RequestHandler = async () => {
	if (!isPlaygroundServerStorageEnabled()) return disabled();
	try {
		return json(await listEntries());
	} catch (err) {
		return fail(err);
	}
};

/** Batch upsert/delete; used by the client sync and the one-time migration. */
export const POST: RequestHandler = async ({ request }) => {
	if (!isPlaygroundServerStorageEnabled()) return disabled();
	try {
		const body = (await request.json()) as ApplyRequest;
		return json(await applyChanges(body));
	} catch (err) {
		return fail(err);
	}
};
