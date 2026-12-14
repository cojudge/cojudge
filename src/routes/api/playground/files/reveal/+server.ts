import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isExamModeEnabled } from '$lib/server/examMode';
import {
	isPlaygroundServerStorageEnabled,
	PlaygroundStorageError,
	resolveEntryPath
} from '$lib/server/playgroundFiles';
import { revealInFileManager } from '$lib/server/revealInFileManager';

/** Open a playground file or folder in Finder / Explorer. Body: { fileId }. */
export const POST: RequestHandler = async ({ request }) => {
	if (!isPlaygroundServerStorageEnabled()) {
		return json({ disabled: true, error: 'Playground server storage is disabled on this server' }, { status: 403 });
	}
	if (isExamModeEnabled()) return json({ error: 'Disabled in exam mode' }, { status: 403 });
	try {
		const { fileId } = await request.json();
		const target = await resolveEntryPath(fileId);
		if (!target) return json({ error: 'Not saved to disk yet' }, { status: 404 });
		revealInFileManager(target.path, target.isFolder);
		return json({ success: true });
	} catch (err) {
		if (err instanceof PlaygroundStorageError) return json({ error: err.message }, { status: err.status });
		console.error('[playground-reveal]', err);
		return json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
	}
};
