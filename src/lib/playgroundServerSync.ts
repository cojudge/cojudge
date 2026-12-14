/**
 * Playground files live on the local server (one real file per entry under
 * <contentRoot>/playground, see src/lib/server/playgroundFiles.ts). The
 * `files` localStorage blob keeps a copy of the playground slug as a cache /
 * offline fallback, and so cloud sync and /recovery keep working unchanged.
 *
 * Startup (reconcilePlaygroundWithServer):
 *   - server unreachable           → keep using the localStorage cache
 *   - server empty, local has data → one-time migration (idempotent import,
 *                                    read back + verify, flag set). The
 *                                    `files` blob is never deleted.
 *   - local cache unchanged since our last successful sync → server wins
 *     (picks up edits made on disk)
 *   - a cloud restore happened since the last sync → local wins wholesale
 *   - otherwise (offline edits, /recovery, quota failure…) → merge: union of
 *     both, newer lastUpdated wins per entry, nothing is deleted.
 *
 * Runtime (PlaygroundServerSync): diffs the playground slug after every store
 * change and sends only the changed entries, debounced.
 */
import type { FileEntry } from './stores/fileStore';
import { CLOUD_RESTORE_COMPLETE_KEY } from './progressBackup';
import { splitLanguageVariants, type SplitReport } from './playgroundFileModel';

/** Untouched copy of the `files` blob taken before legacy rows are split. */
export const LEGACY_BACKUP_KEY = 'cojudge-playground-server-legacy-backup';

export const PLAYGROUND_SLUG = 'playground';
export const FILES_STORAGE_KEY = 'files';
export const MIGRATED_FLAG_KEY = 'cojudge-playground-server-migrated';
export const SYNC_STATE_KEY = 'cojudge-playground-server-sync';
export const API_URL = '/api/playground/files';
/** Keep request bodies well under adapter-node's default 512 KB limit. */
export const MAX_BATCH_BYTES = 400 * 1024;

export type SyncStorage = Pick<Storage, 'getItem' | 'setItem'>;
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
export type SyncDeps = { fetch: FetchLike; storage: SyncStorage };

type SyncState = { hash: string; restoreEpoch: string };

/** One file = one language: entries are keyed by fileId alone. */
export function entryKey(e: { fileId: string }): string {
	return e.fileId;
}

export function hashString(s: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return `${(h >>> 0).toString(16)}:${s.length}`;
}

export function readLocalPlayground(storage: SyncStorage): { raw: string | null; entries: FileEntry[] } {
	const raw = storage.getItem(FILES_STORAGE_KEY);
	try {
		const all = JSON.parse(raw || 'null') as Record<string, string> | null;
		const str = all?.[PLAYGROUND_SLUG];
		const entries = str ? (JSON.parse(str) as FileEntry[]) : [];
		return { raw, entries: Array.isArray(entries) ? entries.filter((e) => e && e.fileId) : [] };
	} catch {
		return { raw, entries: [] };
	}
}

/** Entries that changed (by serialized value) or vanished between two snapshots. */
export function diffEntries(prev: Map<string, string>, next: FileEntry[]) {
	const upserts: FileEntry[] = [];
	const seen = new Set<string>();
	for (const e of next) {
		const key = entryKey(e);
		seen.add(key);
		if (prev.get(key) !== JSON.stringify(e)) upserts.push(e);
	}
	const deletes = [...prev.keys()].filter((k) => !seen.has(k));
	return { upserts, deletes };
}

export function snapshotOf(entries: FileEntry[]): Map<string, string> {
	return new Map(entries.map((e) => [entryKey(e), JSON.stringify(e)]));
}

/** Union of both sides; the newer lastUpdated wins, ties go to local. */
export function mergeEntries(local: FileEntry[], server: FileEntry[]): FileEntry[] {
	const out = new Map<string, FileEntry>();
	for (const s of server) out.set(entryKey(s), s);
	for (const l of local) {
		const s = out.get(entryKey(l));
		if (!s || (l.lastUpdated ?? 0) >= (s.lastUpdated ?? 0)) out.set(entryKey(l), l);
	}
	// Keep the local order first, then server-only entries.
	const order = [...local.map(entryKey), ...server.map(entryKey)];
	const seen = new Set<string>();
	const result: FileEntry[] = [];
	for (const k of order) {
		if (seen.has(k)) continue;
		seen.add(k);
		result.push(out.get(k)!);
	}
	return result;
}

/** Split upserts into request-sized batches. */
export function chunkEntries(entries: FileEntry[], maxBytes = MAX_BATCH_BYTES): FileEntry[][] {
	const chunks: FileEntry[][] = [];
	let cur: FileEntry[] = [];
	let size = 0;
	for (const e of entries) {
		const n = JSON.stringify(e).length;
		if (cur.length && size + n > maxBytes) {
			chunks.push(cur);
			cur = [];
			size = 0;
		}
		cur.push(e);
		size += n;
	}
	if (cur.length) chunks.push(cur);
	return chunks;
}

class ServerStorageDisabled extends Error {}

async function getServer(deps: SyncDeps): Promise<{ entries: FileEntry[]; migratedAt?: number }> {
	const res = await deps.fetch(API_URL, { headers: { accept: 'application/json' } });
	if (res.status === 403) {
		const body = await res.json().catch(() => null);
		if (body?.disabled) throw new ServerStorageDisabled('playground server storage disabled');
	}
	if (!res.ok) throw new Error(`GET ${API_URL} → ${res.status}`);
	return res.json();
}

type PostBody = {
	upserts?: FileEntry[];
	deletes?: string[];
	order?: string[];
	mode?: 'merge' | 'import';
	backup?: string;
	markMigrated?: boolean;
};

async function post(deps: SyncDeps, body: PostBody, keepalive = false): Promise<void> {
	const res = await deps.fetch(API_URL, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
		keepalive
	});
	if (!res.ok) throw new Error(`POST ${API_URL} → ${res.status}: ${await res.text().catch(() => '')}`);
}

/** Send upserts in size-bounded batches; deletes + order ride on the last one. */
export async function pushChanges(
	deps: SyncDeps,
	changes: { upserts: FileEntry[]; deletes: string[]; order?: string[] },
	extra: Omit<PostBody, 'upserts' | 'deletes' | 'order'> = {}
): Promise<void> {
	const chunks = chunkEntries(changes.upserts);
	if (!chunks.length) chunks.push([]);
	for (let i = 0; i < chunks.length; i++) {
		const last = i === chunks.length - 1;
		await post(deps, {
			...extra,
			// The backup blob only needs to go once.
			backup: i === 0 ? extra.backup : undefined,
			markMigrated: last ? extra.markMigrated : undefined,
			upserts: chunks[i],
			...(last ? { deletes: changes.deletes, order: changes.order } : {})
		});
	}
}

export type MigrationResult =
	| { status: 'nothing-to-migrate' }
	| { status: 'server-not-empty' }
	| { status: 'migrated'; count: number }
	| { status: 'failed'; error: string };

/**
 * One-time migration of the localStorage playground into server storage.
 * Never modifies the `files` key. Safe to run twice / from two tabs: the
 * server import only adds keys that don't exist yet.
 */
export async function migrateLocalPlayground(
	deps: SyncDeps,
	opts: { force?: boolean; entries?: FileEntry[] } = {}
): Promise<MigrationResult> {
	try {
		const local = readLocalPlayground(deps.storage);
		const raw = local.raw;
		const entries = opts.entries ?? splitLanguageVariants(local.entries).entries;
		if (!entries.length) return { status: 'nothing-to-migrate' };
		const before = await getServer(deps);
		if (before.entries.length && !opts.force) return { status: 'server-not-empty' };

		await pushChanges(
			deps,
			{ upserts: entries, deletes: [], order: entries.map(entryKey) },
			{ mode: 'import', backup: raw ?? undefined, markMigrated: true }
		);

		// Read back: every local entry must exist; entries this import wrote
		// must match byte for byte.
		const after = await getServer(deps);
		const preexisting = new Set(before.entries.map(entryKey));
		const server = new Map(after.entries.map((e) => [entryKey(e), e]));
		for (const e of entries) {
			const s = server.get(entryKey(e));
			if (!s) throw new Error(`verification failed: ${e.fileName} (${e.language}) missing on server`);
			if (!preexisting.has(entryKey(e)) && e.type !== 'folder' && s.content !== e.content) {
				throw new Error(`verification failed: ${e.fileName} (${e.language}) content differs`);
			}
		}
		deps.storage.setItem(MIGRATED_FLAG_KEY, String(Date.now()));
		return { status: 'migrated', count: entries.length };
	} catch (err) {
		return { status: 'failed', error: err instanceof Error ? err.message : String(err) };
	}
}

function readState(storage: SyncStorage): SyncState | null {
	try {
		return JSON.parse(storage.getItem(SYNC_STATE_KEY) || 'null');
	} catch {
		return null;
	}
}

export function recordSynced(storage: SyncStorage, entries: FileEntry[]): void {
	try {
		storage.setItem(
			SYNC_STATE_KEY,
			JSON.stringify({
				hash: hashString(JSON.stringify(entries)),
				restoreEpoch: storage.getItem(CLOUD_RESTORE_COMPLETE_KEY) || ''
			} satisfies SyncState)
		);
	} catch {
		// Quota: next startup simply merges instead of trusting the server.
	}
}

export type ReconcileResult = {
	source: 'disabled' | 'local-offline' | 'migrated' | 'server' | 'local-restore' | 'merged' | 'empty';
	entries: FileEntry[];
	migration?: MigrationResult;
	/** Set when legacy multi-language rows were split into separate files. */
	split?: SplitReport;
	error?: string;
};

/** Keep an untouched copy of the legacy blob in localStorage (best effort). */
function backupLegacyBlob(storage: SyncStorage, raw: string | null): boolean {
	if (raw == null) return false;
	try {
		if (storage.getItem(LEGACY_BACKUP_KEY) == null) storage.setItem(LEGACY_BACKUP_KEY, raw);
		return true;
	} catch {
		return false; // quota: the server-side backup has to do
	}
}

export async function reconcilePlaygroundWithServer(deps: SyncDeps): Promise<ReconcileResult> {
	const localRaw = readLocalPlayground(deps.storage);
	const { entries: local, report } = splitLanguageVariants(localRaw.entries);
	const converted = report.split.length > 0;
	const localBackupOk = converted ? backupLegacyBlob(deps.storage, localRaw.raw) : true;
	// Never hand split rows back without at least one backup of the original.
	const legacyFallback = (extra: Partial<ReconcileResult>): ReconcileResult => ({
		source: 'local-offline',
		entries: converted && !localBackupOk ? localRaw.entries : local,
		split: converted && localBackupOk ? report : undefined,
		...extra
	});
	let server: FileEntry[];
	try {
		server = (await getServer(deps)).entries;
	} catch (err) {
		// Shared server (e.g. the public demo site): localStorage only.
		if (err instanceof ServerStorageDisabled) return legacyFallback({ source: 'disabled' });
		return legacyFallback({ error: String(err) });
	}

	if (!server.length) {
		if (!local.length) return { source: 'empty', entries: [] };
		const migration = await migrateLocalPlayground(deps, { force: true, entries: local });
		if (migration.status === 'failed') return legacyFallback({ migration, error: migration.error });
		recordSynced(deps.storage, local);
		return { source: 'migrated', entries: local, migration, split: converted ? report : undefined };
	}
	if (converted) {
		// Server already has data but this browser still holds legacy rows
		// (e.g. a cloud restore of an old snapshot): back the blob up there too.
		try {
			await pushChanges(deps, { upserts: [], deletes: [] }, { backup: localRaw.raw ?? undefined });
		} catch (err) {
			if (!localBackupOk) return legacyFallback({ error: String(err) });
		}
	}

	const state = readState(deps.storage);
	const localHash = hashString(JSON.stringify(local));
	const restoreEpoch = deps.storage.getItem(CLOUD_RESTORE_COMPLETE_KEY) || '';

	try {
		// A cloud restore / sign-out replaced localStorage, or "Clear progress"
		// removed the `files` key: that local state (even empty) is the user's
		// choice. Server-only entries go to .cojudge/trash, not oblivion.
		if (state && (state.restoreEpoch !== restoreEpoch || localRaw.raw === null)) {
			const prev = snapshotOf(server);
			await pushChanges(deps, { ...diffEntries(prev, local), order: local.map(entryKey) });
			recordSynced(deps.storage, local);
			return { source: 'local-restore', entries: local, split: converted ? report : undefined };
		}
		if (state && state.hash === localHash && !converted) {
			recordSynced(deps.storage, server);
			return { source: 'server', entries: server };
		}
		const merged = mergeEntries(local, server);
		const { upserts } = diffEntries(snapshotOf(server), merged);
		if (upserts.length) await pushChanges(deps, { upserts, deletes: [], order: merged.map(entryKey) });
		recordSynced(deps.storage, merged);
		return { source: 'merged', entries: merged, split: converted ? report : undefined };
	} catch (err) {
		return legacyFallback({ error: String(err) });
	}
}

/**
 * Pushes per-entry changes of the playground slug to the server. Feed it
 * every new entries array via `update`; it debounces and retries.
 */
export class PlaygroundServerSync {
	private synced: Map<string, string>;
	private latest: FileEntry[] | null = null;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private inflight: Promise<void> | null = null;
	private failures = 0;
	onStatus: (s: 'saving' | 'saved' | 'offline') => void = () => {};

	constructor(
		private deps: SyncDeps,
		initial: FileEntry[],
		private delayMs = 600
	) {
		this.synced = snapshotOf(initial);
	}

	/** Mark entries as already on the server (e.g. applied from another tab). */
	adopt(entries: FileEntry[]): void {
		this.synced = snapshotOf(entries);
		this.latest = null;
	}

	update(entries: FileEntry[]): void {
		this.latest = entries;
		this.schedule(this.delayMs);
	}

	private schedule(ms: number) {
		if (this.timer) clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.flush(), ms);
	}

	async flush(keepalive = false): Promise<void> {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		if (this.inflight) {
			await this.inflight;
			if (!this.latest) return;
		}
		const entries = this.latest;
		if (!entries) return;
		this.latest = null;
		const changes = diffEntries(this.synced, entries);
		if (!changes.upserts.length && !changes.deletes.length) return;
		this.onStatus('saving');
		this.inflight = (async () => {
			try {
				if (keepalive) {
					await post(this.deps, { ...changes, order: entries.map(entryKey) }, true);
				} else {
					await pushChanges(this.deps, { ...changes, order: entries.map(entryKey) });
				}
				this.synced = snapshotOf(entries);
				this.failures = 0;
				if (!this.latest) recordSynced(this.deps.storage, entries);
				this.onStatus('saved');
			} catch (err) {
				// Server unreachable: localStorage still holds the data. Retry
				// with backoff; the next reconcile merges if the tab closes.
				if (!this.latest) this.latest = entries;
				this.failures++;
				this.onStatus('offline');
				console.warn('[playground] server save failed, will retry', err);
				this.schedule(Math.min(30_000, 1000 * 2 ** this.failures));
			} finally {
				this.inflight = null;
			}
		})();
		await this.inflight;
	}
}
