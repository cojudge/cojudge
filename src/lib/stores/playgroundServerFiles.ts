import { browser } from '$app/environment';
import { get } from 'svelte/store';
import fileStore, { fileSyncVersion, type FileEntry } from './fileStore';
import { isApplyingCrossTabSync } from './crossTabSync';
import {
	PLAYGROUND_SLUG,
	PlaygroundServerSync,
	reconcilePlaygroundWithServer,
	type ReconcileResult
} from '$lib/playgroundServerSync';

let started: Promise<ReconcileResult | null> | null = null;
let activeSync: PlaygroundServerSync | null = null;

/**
 * Push pending edits now. Resolves true when files are on the server (so
 * they exist on disk), false when server storage is off or unreachable.
 */
export async function flushPlaygroundServerFiles(): Promise<boolean> {
	if (!started) return false;
	const result = await started;
	if (!result || result.source === 'disabled' || !activeSync) return false;
	await activeSync.flush();
	return true;
}

function parseSlug(value: Record<string, string>): FileEntry[] {
	try {
		return JSON.parse(value[PLAYGROUND_SLUG] || '[]') as FileEntry[];
	} catch {
		return [];
	}
}

/**
 * Load playground files from the local server (migrating the localStorage
 * copy on first run) and keep pushing per-file changes. Idempotent; resolves
 * quickly to the localStorage cache when the server is unreachable.
 */
export function initPlaygroundServerFiles(): Promise<ReconcileResult | null> {
	if (!browser) return Promise.resolve(null);
	if (started) return started;
	started = (async () => {
		const deps = { fetch: window.fetch.bind(window), storage: window.localStorage };
		const result = await reconcilePlaygroundWithServer(deps);
		if (result.error) console.warn('[playground] server storage:', result.source, result.error);
		else if (result.migration?.status === 'migrated') {
			console.info(`[playground] migrated ${result.migration.count} entries to server storage`);
		}

		const current = get(fileStore);
		const serialized = JSON.stringify(result.entries);
		if (result.entries.length && current[PLAYGROUND_SLUG] !== serialized) {
			fileStore.update((s) => ({ ...s, [PLAYGROUND_SLUG]: serialized }));
			fileSyncVersion.update((v) => v + 1);
		}

		// Server storage disabled (public demo site): stay localStorage-only.
		if (result.source === 'disabled') return result;

		// Offline: treat the cache as the baseline so only entries edited from
		// now on are pushed (never clobbering newer server copies); the next
		// page load merges everything else.
		const sync = new PlaygroundServerSync(deps, result.entries);

		activeSync = sync;
		let lastSlug = get(fileStore)[PLAYGROUND_SLUG];
		fileStore.subscribe((value) => {
			const slug = value[PLAYGROUND_SLUG];
			if (slug === lastSlug) return;
			lastSlug = slug;
			// Another tab already pushed what it broadcast.
			if (isApplyingCrossTabSync('files')) sync.adopt(parseSlug(value));
			else sync.update(parseSlug(value));
		});
		window.addEventListener('pagehide', () => void sync.flush(true));
		return result;
	})();
	return started;
}
