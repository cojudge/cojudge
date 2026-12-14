import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileEntry } from './stores/fileStore';

type Sync = typeof import('./playgroundServerSync');
type Server = typeof import('./server/playgroundFiles');

class MemStorage {
	map = new Map<string, string>();
	getItem(k: string) {
		return this.map.has(k) ? this.map.get(k)! : null;
	}
	setItem(k: string, v: string) {
		this.map.set(k, String(v));
	}
}

const fe = (over: Partial<FileEntry> & { fileId: string }): FileEntry => ({
	fileName: over.fileId,
	content: `content of ${over.fileId}`,
	language: 'markdown',
	isActive: false,
	lastUpdated: 1000,
	...over
});

function setLocal(storage: MemStorage, playground: FileEntry[], other: Record<string, string> = {}) {
	storage.setItem('files', JSON.stringify({ ...other, playground: JSON.stringify(playground) }));
}

describe('playground server sync / migration', () => {
	let tmp: string;
	let originalEnv: NodeJS.ProcessEnv;
	let sync: Sync;
	let server: Server;
	let storage: MemStorage;
	let failPosts: number; // fail the next N POSTs
	let offline: boolean;
	let fetchFn: (url: string, init?: RequestInit) => Promise<Response>;

	beforeEach(async () => {
		tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'cojudge-pgsync-'));
		originalEnv = { ...process.env };
		process.env.COJUDGE_CONTENT_DIR = tmp;
		vi.resetModules();
		sync = await import('./playgroundServerSync');
		server = await import('./server/playgroundFiles');
		storage = new MemStorage();
		failPosts = 0;
		offline = false;
		// Fake fetch backed by the real server module and a temp content dir.
		fetchFn = async (url, init) => {
			if (offline) throw new TypeError('fetch failed');
			expect(url).toBe('/api/playground/files');
			if (!init?.method || init.method === 'GET') {
				return new Response(JSON.stringify(await server.listEntries()), { status: 200 });
			}
			if (failPosts > 0) {
				failPosts--;
				return new Response('boom', { status: 500 });
			}
			return new Response(JSON.stringify(await server.applyChanges(JSON.parse(String(init.body)))), {
				status: 200
			});
		};
	});

	afterEach(async () => {
		process.env = originalEnv;
		await fs.rm(tmp, { recursive: true, force: true });
	});

	const deps = () => ({ fetch: fetchFn, storage });
	const strip = (e: FileEntry[]) => e.map(({ lastUpdated, ...rest }) => rest);

	it('empty store: nothing to migrate, nothing written', async () => {
		expect(await sync.migrateLocalPlayground(deps())).toEqual({ status: 'nothing-to-migrate' });
		storage.setItem('files', JSON.stringify({ 'two-sum': '[]' }));
		const res = await sync.reconcilePlaygroundWithServer(deps());
		expect(res).toMatchObject({ source: 'empty', entries: [] });
		expect(storage.getItem(sync.MIGRATED_FLAG_KEY)).toBeNull();
		await expect(fs.access(path.join(tmp, 'playground'))).rejects.toThrow();
	});

	it('migrates nested folders, whiteboard and preview entries and keeps the localStorage blob', async () => {
		const local = [
			fe({ fileId: 'root', type: 'folder', fileName: 'Notes', language: '' , content: '' }),
			fe({ fileId: 'sub', type: 'folder', fileName: 'Graphs', parentId: 'root', language: '', content: '' }),
			fe({ fileId: 'n1', fileName: 'dijkstra', parentId: 'sub', content: '# Dijkstra\n![img](cojudge://image/abc)' }),
			fe({ fileId: 'n2', fileName: 'Solve.java', language: 'java', parentId: 'root', content: 'class S {}' }),
			fe({ fileId: 'wb', type: 'whiteboard', fileName: 'Board', language: 'plaintext', content: '{"shapes":[]}' }),
			fe({ fileId: 'pv', type: 'preview', fileName: 'Preview', sourceFileId: 'n1', content: '' })
		];
		setLocal(storage, local, { 'two-sum': '[{"fileId":"p"}]' });
		const blobBefore = storage.getItem('files');

		const res = await sync.reconcilePlaygroundWithServer(deps());
		expect(res.source).toBe('migrated');
		expect(res.migration).toEqual({ status: 'migrated', count: 6 });
		expect(storage.getItem(sync.MIGRATED_FLAG_KEY)).not.toBeNull();
		expect(storage.getItem('files')).toBe(blobBefore); // untouched backup

		const pg = path.join(tmp, 'playground');
		// Image links stay as-is (images remain in IndexedDB).
		expect(await fs.readFile(path.join(pg, 'Notes/Graphs/dijkstra.md'), 'utf8')).toContain('cojudge://image/abc');
		expect(await fs.readFile(path.join(pg, 'Notes/Solve.java'), 'utf8')).toBe('class S {}');
		const backups = await fs.readdir(path.join(pg, '.cojudge', 'backups'));
		expect(await fs.readFile(path.join(pg, '.cojudge', 'backups', backups[0]), 'utf8')).toBe(blobBefore);

		const { entries, migratedAt } = await server.listEntries();
		expect(migratedAt).toBeTypeOf('number');
		expect(entries).toEqual(local);
	});

	it('re-running the migration is a no-op (sequential and concurrent)', async () => {
		const local = [fe({ fileId: 'a' }), fe({ fileId: 'b' })];
		setLocal(storage, local);
		const [r1, r2] = await Promise.all([
			sync.migrateLocalPlayground(deps(), { force: true }),
			sync.migrateLocalPlayground(deps(), { force: true })
		]);
		expect(r1.status).toBe('migrated');
		expect(r2.status).toBe('migrated');
		const manifest = await fs.readFile(path.join(tmp, 'playground/.cojudge/manifest.json'), 'utf8');

		expect(await sync.migrateLocalPlayground(deps())).toEqual({ status: 'server-not-empty' });
		// Second page load: local cache matches → server wins, nothing rewritten.
		sync.recordSynced(storage, local);
		const res = await sync.reconcilePlaygroundWithServer(deps());
		expect(res.source).toBe('server');
		expect(strip(res.entries)).toEqual(strip(local));
		expect(await fs.readFile(path.join(tmp, 'playground/.cojudge/manifest.json'), 'utf8')).toBe(manifest);
		expect((await server.listEntries()).entries).toHaveLength(2);
	});

	it('partial failure leaves localStorage intact and retries next time', async () => {
		const big = 'x'.repeat(300 * 1024);
		const local = [fe({ fileId: 'a', content: big }), fe({ fileId: 'b', content: big }), fe({ fileId: 'c' })];
		setLocal(storage, local);
		const blobBefore = storage.getItem('files');

		// Let the first chunk succeed, fail the second.
		let posts = 0;
		const flaky = async (url: string, init?: RequestInit) => {
			if (init?.method === 'POST' && ++posts === 2) return new Response('disk full', { status: 500 });
			return fetchFn(url, init);
		};
		const res = await sync.reconcilePlaygroundWithServer({ fetch: flaky, storage });
		expect(res.source).toBe('local-offline');
		expect(res.migration?.status).toBe('failed');
		expect(strip(res.entries)).toEqual(strip(local));
		expect(storage.getItem('files')).toBe(blobBefore);
		expect(storage.getItem(sync.MIGRATED_FLAG_KEY)).toBeNull();

		// Next load: server is partially filled; the merge completes it.
		const res2 = await sync.reconcilePlaygroundWithServer(deps());
		expect(res2.source).toBe('merged');
		const { entries } = await server.listEntries();
		expect(entries.map((e) => e.fileId).sort()).toEqual(['a', 'b', 'c']);
		expect(entries.find((e) => e.fileId === 'b')!.content).toBe(big);
		expect(storage.getItem('files')).toBe(blobBefore);
	});

	it('legacy multi-language rows become separate real files; blob kept; re-run is a no-op', async () => {
		const legacy = [
			fe({ fileId: 'f', fileName: 'notes', language: 'markdown', content: '# md\n', lastLanguage: 'markdown', isOpen: true }),
			fe({ fileId: 'f', fileName: 'notes', language: 'python', content: 'print(1)', lastLanguage: 'markdown' }),
			fe({ fileId: 'f', fileName: 'notes', language: 'java', content: 'class A {}', lastLanguage: 'markdown' }),
			fe({ fileId: 'f', fileName: 'notes', language: 'go', content: '', lastLanguage: 'markdown' }),
			fe({ fileId: 'pv', type: 'preview', fileName: 'notes', sourceFileId: 'f', content: '' })
		];
		setLocal(storage, legacy);
		const blob = storage.getItem('files');
		const res = await sync.reconcilePlaygroundWithServer(deps());
		expect(res.source).toBe('migrated');
		expect(storage.getItem('files')).toBe(blob);
		expect(storage.getItem(sync.LEGACY_BACKUP_KEY)).toBe(blob);
		const pg = path.join(tmp, 'playground');
		expect(await fs.readFile(path.join(pg, 'notes.md'), 'utf8')).toBe('# md\n');
		expect(await fs.readFile(path.join(pg, 'notes.py'), 'utf8')).toBe('print(1)');
		expect(await fs.readFile(path.join(pg, 'notes.java'), 'utf8')).toBe('class A {}');
		const { entries } = await server.listEntries();
		expect(entries.find((e) => e.fileId === 'f')).toMatchObject({ language: 'markdown', isOpen: true });
		expect(entries.find((e) => e.fileId === 'pv')!.sourceFileId).toBe('f');

		// Simulate the page writing the split rows to the cache, then reload twice.
		setLocal(storage, res.entries);
		const manifest = await fs.readFile(path.join(pg, '.cojudge/manifest.json'), 'utf8');
		const again = await sync.reconcilePlaygroundWithServer(deps());
		expect(again.source).toBe('server');
		expect(again.split).toBeUndefined();
		expect(await fs.readFile(path.join(pg, '.cojudge/manifest.json'), 'utf8')).toBe(manifest);
	});

	it('demo site (server storage disabled): stays localStorage-only, nothing migrated', async () => {
		const local = [fe({ fileId: 'a' })];
		setLocal(storage, local);
		const blob = storage.getItem('files');
		const disabledFetch = async (_url: string, init?: RequestInit) => {
			if (init?.method === 'POST') throw new Error('must not POST when disabled');
			return new Response(JSON.stringify({ disabled: true, entries: [] }), { status: 403 });
		};
		const res = await sync.reconcilePlaygroundWithServer({ fetch: disabledFetch, storage });
		expect(res.source).toBe('disabled');
		expect(res.entries).toEqual(local);
		expect(storage.getItem('files')).toBe(blob);
		expect(storage.getItem(sync.MIGRATED_FLAG_KEY)).toBeNull();
	});

	it('server unreachable: falls back to the localStorage cache', async () => {
		const local = [fe({ fileId: 'a' })];
		setLocal(storage, local);
		offline = true;
		const res = await sync.reconcilePlaygroundWithServer(deps());
		expect(res.source).toBe('local-offline');
		expect(res.entries).toEqual(local);
	});

	it('merge after offline edits: newer wins, server-only entries are kept', async () => {
		await server.applyChanges({
			upserts: [fe({ fileId: 'a', content: 'server-old', lastUpdated: 1 }), fe({ fileId: 's', lastUpdated: 5 })]
		});
		sync.recordSynced(storage, [fe({ fileId: 'a', content: 'something else' })]);
		setLocal(storage, [fe({ fileId: 'a', content: 'local-new', lastUpdated: 10 }), fe({ fileId: 'l' })]);
		const res = await sync.reconcilePlaygroundWithServer(deps());
		expect(res.source).toBe('merged');
		const byId = Object.fromEntries((await server.listEntries()).entries.map((e) => [e.fileId, e.content]));
		expect(byId).toEqual({ a: 'local-new', l: 'content of l', s: 'content of s' });
	});

	it('cloud restore since last sync: local wins wholesale (server extras trashed, not lost)', async () => {
		await server.applyChanges({ upserts: [fe({ fileId: 'a', content: 'newer', lastUpdated: 99 }), fe({ fileId: 'x' })] });
		sync.recordSynced(storage, []);
		storage.setItem('cojudge-cloud-restore-complete', '12345');
		setLocal(storage, [fe({ fileId: 'a', content: 'restored', lastUpdated: 1 })]);
		const res = await sync.reconcilePlaygroundWithServer(deps());
		expect(res.source).toBe('local-restore');
		const { entries } = await server.listEntries();
		expect(entries.map((e) => [e.fileId, e.content])).toEqual([['a', 'restored']]);
		const trash = await fs.readdir(path.join(tmp, 'playground/.cojudge/trash'));
		expect(trash.length).toBe(1);
	});

	it('"Clear progress" (files key removed) does not bring server files back', async () => {
		setLocal(storage, [fe({ fileId: 'a' })]);
		await sync.reconcilePlaygroundWithServer(deps());
		storage.map.delete('files');
		const res = await sync.reconcilePlaygroundWithServer(deps());
		expect(res.entries).toEqual([]);
		expect((await server.listEntries()).entries).toEqual([]);
	});

	it('cloud sign-out that empties the playground does not resurrect server files', async () => {
		setLocal(storage, [fe({ fileId: 'a' })]);
		await sync.reconcilePlaygroundWithServer(deps());
		storage.setItem('cojudge-cloud-restore-complete', '777');
		storage.setItem('files', JSON.stringify({}));
		const res = await sync.reconcilePlaygroundWithServer(deps());
		expect(res.entries).toEqual([]);
		expect((await server.listEntries()).entries).toEqual([]);
	});

	it('runtime sync pushes only changed entries and retries after failure', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		try {
			const base = [fe({ fileId: 'a' }), fe({ fileId: 'b' })];
			await server.applyChanges({ upserts: base });
			const posted: unknown[] = [];
			const spy = async (url: string, init?: RequestInit) => {
				if (init?.method === 'POST') posted.push(JSON.parse(String(init.body)));
				return fetchFn(url, init);
			};
			const s = new sync.PlaygroundServerSync({ fetch: spy, storage }, base, 100);
			s.update([fe({ fileId: 'a', content: 'edit 1' }), base[1]]);
			s.update([fe({ fileId: 'a', content: 'edit 2' }), base[1]]);
			await vi.advanceTimersByTimeAsync(150);
			await s.flush();
			expect(posted).toHaveLength(1);
			expect((posted[0] as any).upserts.map((e: FileEntry) => e.content)).toEqual(['edit 2']);

			failPosts = 1;
			s.update([fe({ fileId: 'a', content: 'edit 2' })]); // delete b
			await vi.advanceTimersByTimeAsync(150);
			expect((await server.listEntries()).entries).toHaveLength(2);
			// Real disk I/O runs outside fake time: advance and poll.
			let entries: Array<{ fileId: string; content: string }> = [];
			for (let i = 0; i < 50 && entries.length !== 1; i++) {
				await vi.advanceTimersByTimeAsync(500);
				await new Promise((r) => setImmediate(r));
				entries = (await server.listEntries()).entries;
			}
			expect(entries.map((e) => [e.fileId, e.content])).toEqual([['a', 'edit 2']]);
		} finally {
			vi.useRealTimers();
		}
	});
});
