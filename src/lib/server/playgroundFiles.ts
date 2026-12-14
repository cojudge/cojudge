import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { getContentRoot } from './contentPaths';

/**
 * Per-file storage for Playground entries under <contentRoot>/playground/.
 *
 * Layout:
 *   playground/<folder>/<sub>/<name>.<ext>   one real file per editor entry
 *                                            (one file = one language)
 *   playground/.cojudge/manifest.json        metadata for every entry
 *   playground/.cojudge/data/<key>.txt       content of non-editor entries
 *                                            (preview / whiteboard)
 *   playground/.cojudge/trash/...            deleted files are moved here,
 *                                            never unlinked
 *   playground/.cojudge/backups/...          raw localStorage blob saved by
 *                                            the one-time migration
 *
 * Folder entries are real directories. Every write goes through a temp file
 * + rename, and every mutation is serialised through one in-process queue.
 */

/** Entry metadata (everything but the content). Extra FileEntry fields pass through. */
export type PlaygroundMeta = {
	fileId: string;
	fileName: string;
	language: string;
	type?: 'editor' | 'preview' | 'folder' | 'whiteboard';
	parentId?: string | null;
	order?: number;
	lastUpdated?: number;
	[key: string]: unknown;
};

export type PlaygroundEntry = PlaygroundMeta & { content: string };

type ManifestEntry = PlaygroundMeta & {
	/** Path relative to the playground dir ('' for entries without a file). */
	path: string;
	/** mtime recorded right after we wrote the file; detects external edits. */
	mtimeMs?: number;
};

type Manifest = { version: 1; migratedAt?: number; entries: ManifestEntry[] };

export const META_DIR = '.cojudge';
const FILE_ID_RE = /^[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,127}$/;
const LANGUAGE_RE = /^[A-Za-z0-9_+#.-]{0,32}$/;

const EXTENSIONS: Record<string, string> = {
	java: '.java',
	cpp: '.cpp',
	python: '.py',
	typescript: '.ts',
	javascript: '.js',
	php: '.php',
	csharp: '.cs',
	rust: '.rs',
	go: '.go',
	plaintext: '.txt',
	markdown: '.md'
};

export class PlaygroundStorageError extends Error {
	constructor(
		message: string,
		readonly status = 400
	) {
		super(message);
	}
}

export function getPlaygroundDir(): string {
	return path.join(getContentRoot(), 'playground');
}

/** One file = one language: entries are keyed by fileId alone. */
export function entryKey(e: { fileId: string }): string {
	return e.fileId;
}

export function isValidFileId(id: unknown): id is string {
	return typeof id === 'string' && FILE_ID_RE.test(id) && !id.includes('..');
}

function validateEntry(raw: unknown): PlaygroundEntry {
	if (!raw || typeof raw !== 'object') throw new PlaygroundStorageError('Entry must be an object');
	const e = raw as PlaygroundEntry;
	if (!isValidFileId(e.fileId)) throw new PlaygroundStorageError(`Invalid fileId: ${String(e.fileId)}`);
	if (typeof e.language !== 'string' || !LANGUAGE_RE.test(e.language)) {
		throw new PlaygroundStorageError(`Invalid language for ${e.fileId}`);
	}
	if (typeof e.fileName !== 'string') throw new PlaygroundStorageError(`Invalid fileName for ${e.fileId}`);
	if (typeof e.content !== 'string') throw new PlaygroundStorageError(`Invalid content for ${e.fileId}`);
	if (e.parentId != null && !isValidFileId(e.parentId)) {
		throw new PlaygroundStorageError(`Invalid parentId for ${e.fileId}`);
	}
	return e;
}

/** Turn a user-chosen name into one safe path segment. */
export function sanitizeSegment(name: string): string {
	let s = String(name ?? '')
		.replace(/[\u0000-\u001f/\\:*?"<>|]/g, '_')
		.trim();
	if (!s || s === '.' || s === '..') s = 'untitled';
	if (s === META_DIR) s = '_cojudge';
	return s.slice(0, 200);
}

/** Resolve a relative path inside the playground dir, rejecting traversal. */
export function resolveInside(root: string, rel: string): string {
	const abs = path.resolve(root, rel);
	const rootAbs = path.resolve(root);
	if (abs !== rootAbs && !abs.startsWith(rootAbs + path.sep)) {
		throw new PlaygroundStorageError(`Path escapes playground dir: ${rel}`);
	}
	return abs;
}

function isEditor(e: { type?: string }): boolean {
	return !e.type || e.type === 'editor';
}

function dataPath(e: { fileId: string }): string {
	return path.posix.join(META_DIR, 'data', `${e.fileId}.txt`);
}

async function atomicWrite(abs: string, content: string): Promise<void> {
	await fs.mkdir(path.dirname(abs), { recursive: true });
	const tmp = `${abs}.${randomUUID()}.tmp`;
	try {
		await fs.writeFile(tmp, content, 'utf8');
		await fs.rename(tmp, abs);
	} catch (err) {
		await fs.rm(tmp, { force: true }).catch(() => {});
		throw err;
	}
}

async function exists(abs: string): Promise<boolean> {
	return fs.access(abs).then(
		() => true,
		() => false
	);
}

// ---- serialised mutation queue ---------------------------------------------

let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
	const run = queue.then(fn, fn);
	queue = run.catch(() => {});
	return run;
}

// ---- manifest --------------------------------------------------------------

function manifestPath(root: string): string {
	return path.join(root, META_DIR, 'manifest.json');
}

async function readManifest(root: string): Promise<Manifest> {
	try {
		const parsed = JSON.parse(await fs.readFile(manifestPath(root), 'utf8'));
		if (parsed && Array.isArray(parsed.entries)) return parsed as Manifest;
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
	}
	return { version: 1, entries: [] };
}

async function writeManifest(root: string, manifest: Manifest): Promise<void> {
	await atomicWrite(manifestPath(root), JSON.stringify(manifest, null, '\t'));
}

/** Compute the desired relative path for every entry (folders → dirs). */
export function layoutPaths(entries: Array<PlaygroundMeta>): Map<string, string> {
	const folders = new Map(entries.filter((e) => e.type === 'folder').map((e) => [e.fileId, e]));
	const folderPath = new Map<string, string>();
	const taken = new Set<string>([META_DIR.toLowerCase()]);

	const claim = (dir: string, base: string, ext: string): string => {
		for (let n = 1; ; n++) {
			const name = n === 1 ? `${base}${ext}` : `${base} (${n})${ext}`;
			const rel = dir ? path.posix.join(dir, name) : name;
			if (!taken.has(rel.toLowerCase())) {
				taken.add(rel.toLowerCase());
				return rel;
			}
		}
	};

	const resolveFolder = (id: string | null | undefined, seen = new Set<string>()): string => {
		if (!id || !folders.has(id) || seen.has(id)) return '';
		if (folderPath.has(id)) return folderPath.get(id)!;
		seen.add(id);
		const f = folders.get(id)!;
		const parent = resolveFolder(f.parentId, seen);
		const rel = claim(parent, sanitizeSegment(f.fileName), '');
		folderPath.set(id, rel);
		return rel;
	};

	const out = new Map<string, string>();
	for (const e of entries) if (e.type === 'folder') out.set(entryKey(e), resolveFolder(e.fileId));
	for (const e of entries) {
		if (e.type === 'folder') continue;
		if (!isEditor(e)) {
			out.set(entryKey(e), dataPath(e));
			continue;
		}
		const dir = resolveFolder(e.parentId);
		const name = sanitizeSegment(e.fileName);
		const ext = EXTENSIONS[e.language] ?? '';
		const hasExt = ext && name.toLowerCase().endsWith(ext);
		out.set(entryKey(e), claim(dir, hasExt ? name.slice(0, -ext.length) : name, ext));
	}
	return out;
}

// ---- public API ------------------------------------------------------------

export async function listEntries(): Promise<{ entries: PlaygroundEntry[]; migratedAt?: number }> {
	const root = getPlaygroundDir();
	const manifest = await readManifest(root);
	const entries: PlaygroundEntry[] = [];
	for (const m of manifest.entries) {
		const { path: rel, mtimeMs, ...meta } = m;
		if (m.type === 'folder') {
			entries.push({ ...meta, content: '' } as PlaygroundEntry);
			continue;
		}
		const abs = resolveInside(root, rel);
		let content: string;
		let stat;
		try {
			[content, stat] = await Promise.all([fs.readFile(abs, 'utf8'), fs.stat(abs)]);
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue; // removed on disk
			throw err;
		}
		const entry = { ...meta, content } as PlaygroundEntry;
		// Edited outside Cojudge since our last write: surface the disk time.
		if (mtimeMs !== undefined && Math.abs(stat.mtimeMs - mtimeMs) > 1) {
			entry.lastUpdated = Math.max(entry.lastUpdated ?? 0, Math.floor(stat.mtimeMs));
		}
		entries.push(entry);
	}
	return { entries, migratedAt: manifest.migratedAt };
}

export type ApplyRequest = {
	upserts?: unknown[];
	deletes?: string[];
	/** Full client-side key order; reorders the manifest to match. */
	order?: string[];
	/** 'import' only adds keys that don't exist yet (idempotent migration). */
	mode?: 'merge' | 'import';
	/** Raw localStorage blob to keep as a server-side backup (migration). */
	backup?: string;
	markMigrated?: boolean;
};

export async function applyChanges(req: ApplyRequest): Promise<{ written: number; deleted: number; skipped: number }> {
	const upserts = (req.upserts ?? []).map(validateEntry);
	const deletes = (req.deletes ?? []).filter((k) => typeof k === 'string');
	return serialize(async () => {
		const root = getPlaygroundDir();
		await fs.mkdir(path.join(root, META_DIR), { recursive: true });
		const manifest = await readManifest(root);

		if (req.backup) {
			const stamp = new Date().toISOString().replace(/[:.]/g, '-');
			await atomicWrite(path.join(root, META_DIR, 'backups', `localStorage-files-${stamp}.json`), req.backup);
		}

		const oldFolderDirs = manifest.entries.filter((e) => e.type === 'folder' && e.path).map((e) => e.path);
		const byKey = new Map(manifest.entries.map((e) => [entryKey(e), { ...e }]));
		const contents = new Map<string, string>();
		let skipped = 0;
		for (const u of upserts) {
			const key = entryKey(u);
			if (req.mode === 'import' && byKey.has(key)) {
				skipped++;
				continue;
			}
			const { content, ...meta } = u;
			const prev = byKey.get(key);
			byKey.set(key, { ...meta, path: prev?.path ?? '', mtimeMs: prev?.mtimeMs });
			contents.set(key, content);
		}
		const removed: ManifestEntry[] = [];
		for (const k of deletes) {
			const prev = byKey.get(k);
			if (prev) {
				removed.push(prev);
				byKey.delete(k);
			}
		}

		let ordered = [...byKey.values()];
		if (req.order?.length) {
			const rank = new Map(req.order.map((k, i) => [k, i]));
			ordered = ordered
				.map((e, i) => ({ e, i }))
				.sort((a, b) => (rank.get(entryKey(a.e)) ?? 1e9 + a.i) - (rank.get(entryKey(b.e)) ?? 1e9 + b.i))
				.map((x) => x.e);
		}

		// 1. Deleted entries: move their files to trash (never unlink).
		const trashDir = path.join(META_DIR, 'trash', `${Date.now()}`);
		for (const r of removed) {
			if (r.type === 'folder' || !r.path) continue;
			const src = resolveInside(root, r.path);
			if (await exists(src)) {
				const dst = resolveInside(root, path.posix.join(trashDir, r.path));
				await fs.mkdir(path.dirname(dst), { recursive: true });
				await fs.rename(src, dst);
			}
		}

		// 2. Re-layout: move entries whose path changed through a staging area
		//    (handles swaps and folder renames), then write changed contents.
		const desired = layoutPaths(ordered);
		const staging = path.join(META_DIR, 'staging', randomUUID());
		const moves: Array<{ e: ManifestEntry; staged: string; to: string }> = [];
		for (const e of ordered) {
			if (e.type === 'folder') continue;
			const to = desired.get(entryKey(e))!;
			if (e.path && e.path !== to) {
				const from = resolveInside(root, e.path);
				if (await exists(from)) {
					const staged = resolveInside(root, path.posix.join(staging, `${moves.length}`));
					await fs.mkdir(path.dirname(staged), { recursive: true });
					await fs.rename(from, staged);
					moves.push({ e, staged, to });
				}
			}
		}
		for (const e of ordered) {
			if (e.type === 'folder') await fs.mkdir(resolveInside(root, desired.get(entryKey(e))!), { recursive: true });
		}
		for (const m of moves) {
			const dst = resolveInside(root, m.to);
			await fs.mkdir(path.dirname(dst), { recursive: true });
			await fs.rename(m.staged, dst);
			m.e.mtimeMs = (await fs.stat(dst)).mtimeMs;
		}
		await fs.rm(resolveInside(root, staging), { recursive: true, force: true });

		for (const e of ordered) {
			const key = entryKey(e);
			const to = desired.get(key)!;
			if (e.type !== 'folder' && contents.has(key)) {
				const abs = resolveInside(root, to);
				await atomicWrite(abs, contents.get(key)!);
				e.mtimeMs = (await fs.stat(abs)).mtimeMs;
			}
			e.path = to;
		}

		// 3. Remove directories of folders that moved/vanished, only if empty.
		const liveDirs = new Set(ordered.filter((e) => e.type === 'folder').map((e) => e.path));
		const staleDirs = oldFolderDirs.filter((d) => !liveDirs.has(d)).sort((a, b) => b.length - a.length);
		for (const d of staleDirs) {
			if (!d) continue;
			await fs.rmdir(resolveInside(root, d)).catch(() => {}); // non-empty → keep
		}

		manifest.entries = ordered;
		if (req.markMigrated && !manifest.migratedAt) manifest.migratedAt = Date.now();
		await writeManifest(root, manifest);
		return { written: contents.size, deleted: removed.length, skipped };
	});
}

/** Rename and/or move every language variant of one fileId. */
export async function patchEntry(
	fileId: string,
	patch: { fileName?: string; parentId?: string | null; order?: number }
): Promise<number> {
	if (!isValidFileId(fileId)) throw new PlaygroundStorageError('Invalid fileId');
	if (patch.parentId != null && !isValidFileId(patch.parentId)) throw new PlaygroundStorageError('Invalid parentId');
	const { entries } = await listEntries();
	const targets = entries.filter((e) => e.fileId === fileId);
	if (!targets.length) throw new PlaygroundStorageError('Not found', 404);
	const upserts = targets.map((e) => ({
		...e,
		...(patch.fileName !== undefined ? { fileName: patch.fileName } : {}),
		...(patch.parentId !== undefined ? { parentId: patch.parentId } : {}),
		...(patch.order !== undefined ? { order: patch.order } : {}),
		lastUpdated: Date.now()
	}));
	await applyChanges({ upserts });
	return upserts.length;
}

export async function deleteFileId(fileId: string, language?: string | null): Promise<number> {
	if (!isValidFileId(fileId)) throw new PlaygroundStorageError('Invalid fileId');
	const { entries } = await listEntries();
	const keys = entries
		.filter((e) => e.fileId === fileId && (language == null || e.language === language))
		.map(entryKey);
	const res = await applyChanges({ deletes: keys });
	return res.deleted;
}
