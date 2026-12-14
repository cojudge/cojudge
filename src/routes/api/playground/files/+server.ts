import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { applyChanges, listEntries, PlaygroundStorageError, type ApplyRequest } from '$lib/server/playgroundFiles';

function fail(err: unknown) {
	if (err instanceof PlaygroundStorageError) return json({ error: err.message }, { status: err.status });
	console.error('[playground-files]', err);
	return json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
}

/** List every playground entry (metadata + content). */
export const GET: RequestHandler = async () => {
	try {
		return json(await listEntries());
	} catch (err) {
		return fail(err);
	}
};

/** Batch upsert/delete; used by the client sync and the one-time migration. */
export const POST: RequestHandler = async ({ request }) => {
	try {
		const body = (await request.json()) as ApplyRequest;
		return json(await applyChanges(body));
	} catch (err) {
		return fail(err);
	}
};
