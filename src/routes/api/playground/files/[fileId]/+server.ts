import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	applyChanges,
	deleteFileId,
	listEntries,
	patchEntry,
	PlaygroundStorageError
} from '$lib/server/playgroundFiles';

function fail(err: unknown) {
	if (err instanceof PlaygroundStorageError) return json({ error: err.message }, { status: err.status });
	console.error('[playground-files]', err);
	return json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
}

/** Read one file: every language variant of the fileId (or ?language=). */
export const GET: RequestHandler = async ({ params, url }) => {
	try {
		const language = url.searchParams.get('language');
		const entries = (await listEntries()).entries.filter(
			(e) => e.fileId === params.fileId && (language == null || e.language === language)
		);
		if (!entries.length) return json({ error: 'Not found' }, { status: 404 });
		return json({ entries });
	} catch (err) {
		return fail(err);
	}
};

/** Write one entry (create or replace). Body: FileEntry. */
export const PUT: RequestHandler = async ({ params, request }) => {
	try {
		const entry = await request.json();
		if (entry?.fileId !== params.fileId) throw new PlaygroundStorageError('fileId mismatch');
		return json(await applyChanges({ upserts: [entry] }));
	} catch (err) {
		return fail(err);
	}
};

/** Rename / move. Body: { fileName?, parentId?, order? }. */
export const PATCH: RequestHandler = async ({ params, request }) => {
	try {
		const patch = await request.json();
		return json({ updated: await patchEntry(params.fileId, patch ?? {}) });
	} catch (err) {
		return fail(err);
	}
};

/** Delete (moved to .cojudge/trash). Optional ?language=. */
export const DELETE: RequestHandler = async ({ params, url }) => {
	try {
		return json({ deleted: await deleteFileId(params.fileId, url.searchParams.get('language')) });
	} catch (err) {
		return fail(err);
	}
};
