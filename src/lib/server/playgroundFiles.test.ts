import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Mod = typeof import('./playgroundFiles');

const entry = (over: Record<string, unknown>) => ({
	fileName: 'note',
	content: '',
	language: 'markdown',
	isActive: false,
	...over
});

describe('playgroundFiles', () => {
	let tmp: string;
	let originalEnv: NodeJS.ProcessEnv;
	let mod: Mod;
	let root: string;

	beforeEach(async () => {
		tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'cojudge-pgfs-'));
		originalEnv = { ...process.env };
		process.env.COJUDGE_CONTENT_DIR = tmp;
		vi.resetModules();
		mod = await import('./playgroundFiles');
		root = path.join(tmp, 'playground');
	});

	afterEach(async () => {
		process.env = originalEnv;
		await fs.rm(tmp, { recursive: true, force: true });
	});

	it('honours COJUDGE_CONTENT_DIR and writes real files with extensions', async () => {
		await mod.applyChanges({
			upserts: [
				entry({ fileId: 'f1', fileName: 'notes', content: '# hi' }),
				entry({ fileId: 'f2', fileName: 'Main.java', language: 'java', content: 'class Main {}' }),
				entry({ fileId: 'f3', fileName: 'Main.py', language: 'python', content: 'print(1)' }),
				entry({ fileId: 'f4', fileName: 'Main', language: 'python', content: 'print(2)' })
			]
		});
		expect(await fs.readFile(path.join(root, 'notes.md'), 'utf8')).toBe('# hi');
		expect(await fs.readFile(path.join(root, 'Main.java'), 'utf8')).toBe('class Main {}');
		expect(await fs.readFile(path.join(root, 'Main.py'), 'utf8')).toBe('print(1)');
		// Name collision on disk gets a deterministic suffix.
		expect(await fs.readFile(path.join(root, 'Main (2).py'), 'utf8')).toBe('print(2)');
		const { entries } = await mod.listEntries();
		expect(entries.map((e) => e.content)).toEqual(['# hi', 'class Main {}', 'print(1)', 'print(2)']);
	});

	it('writes atomically: no temp files are left and failed writes keep the old file', async () => {
		await mod.applyChanges({ upserts: [entry({ fileId: 'f1', content: 'v1' })] });
		await mod.applyChanges({ upserts: [entry({ fileId: 'f1', content: 'v2' })] });
		const names = await fs.readdir(root);
		expect(names.filter((n) => n.endsWith('.tmp'))).toEqual([]);
		expect(await fs.readFile(path.join(root, 'note.md'), 'utf8')).toBe('v2');

		// Make the target dir read-only so the temp file cannot be created.
		await fs.chmod(root, 0o555);
		try {
			await expect(mod.applyChanges({ upserts: [entry({ fileId: 'f1', content: 'v3' })] })).rejects.toThrow();
		} finally {
			await fs.chmod(root, 0o755);
		}
		expect(await fs.readFile(path.join(root, 'note.md'), 'utf8')).toBe('v2');
		expect((await mod.listEntries()).entries[0].content).toBe('v2');
	});

	it('rejects path traversal in fileId, parentId and resolved paths', async () => {
		for (const fileId of ['../evil', '..', 'a/b', 'a\\b', '']) {
			await expect(mod.applyChanges({ upserts: [entry({ fileId })] })).rejects.toThrow(/Invalid fileId/);
		}
		await expect(mod.applyChanges({ upserts: [entry({ fileId: 'ok', parentId: '../x' })] })).rejects.toThrow(
			/Invalid parentId/
		);
		expect(() => mod.resolveInside(root, '../outside')).toThrow(/escapes/);
		expect(() => mod.resolveInside(root, '/etc/passwd')).toThrow(/escapes/);
	});

	it('sanitises names so they stay inside the playground dir', async () => {
		await mod.applyChanges({
			upserts: [
				entry({ fileId: 'd', type: 'folder', fileName: '..', language: '' }),
				entry({ fileId: 'f', fileName: '../../escape', parentId: 'd', content: 'x' }),
				entry({ fileId: 'm', fileName: '.cojudge', type: 'folder', language: '' })
			]
		});
		expect(await fs.readFile(path.join(root, 'untitled', '.._.._escape.md'), 'utf8')).toBe('x');
		expect((await fs.stat(path.join(root, '_cojudge'))).isDirectory()).toBe(true);
		expect(await fs.readdir(tmp)).toEqual(['playground']);
	});

	it('maps folders to directories and moves files on folder rename / move / swap', async () => {
		await mod.applyChanges({
			upserts: [
				entry({ fileId: 'd1', type: 'folder', fileName: 'algo', language: '' }),
				entry({ fileId: 'd2', type: 'folder', fileName: 'graphs', parentId: 'd1', language: '' }),
				entry({ fileId: 'a', fileName: 'a', parentId: 'd2', content: 'A' }),
				entry({ fileId: 'b', fileName: 'b', content: 'B' })
			]
		});
		expect(await fs.readFile(path.join(root, 'algo/graphs/a.md'), 'utf8')).toBe('A');

		const patch = async (fileId: string, change: Record<string, unknown>) => {
			const e = (await mod.listEntries()).entries.find((x) => x.fileId === fileId)!;
			await mod.applyChanges({ upserts: [{ ...e, ...change }] });
		};
		await patch('d1', { fileName: 'algorithms' });
		expect(await fs.readFile(path.join(root, 'algorithms/graphs/a.md'), 'utf8')).toBe('A');
		await expect(fs.access(path.join(root, 'algo'))).rejects.toThrow();

		await patch('b', { parentId: 'd1' });
		expect(await fs.readFile(path.join(root, 'algorithms/b.md'), 'utf8')).toBe('B');

		// Swap names a <-> b in one batch (same dir).
		const { entries } = await mod.listEntries();
		const a = entries.find((e) => e.fileId === 'a')!;
		const b = entries.find((e) => e.fileId === 'b')!;
		await mod.applyChanges({ upserts: [{ ...a, parentId: 'd1' }] });
		await mod.applyChanges({
			upserts: [
				{ ...a, parentId: 'd1', fileName: 'b' },
				{ ...b, fileName: 'a' }
			]
		});
		expect(await fs.readFile(path.join(root, 'algorithms/a.md'), 'utf8')).toBe('B');
		expect(await fs.readFile(path.join(root, 'algorithms/b.md'), 'utf8')).toBe('A');
	});

	it('stores preview / whiteboard content under .cojudge and moves deletes to trash', async () => {
		await mod.applyChanges({
			upserts: [
				entry({ fileId: 'w', type: 'whiteboard', fileName: 'Board', language: 'plaintext', content: '{"s":1}' }),
				entry({ fileId: 'p', type: 'preview', fileName: 'Preview', sourceFileId: 'n', content: '' }),
				entry({ fileId: 'n', fileName: 'gone', content: 'bye' })
			]
		});
		const { entries } = await mod.listEntries();
		expect(entries.find((e) => e.fileId === 'w')!.content).toBe('{"s":1}');
		expect(entries.find((e) => e.fileId === 'p')!.sourceFileId).toBe('n');

		expect((await mod.applyChanges({ deletes: ['n'] })).deleted).toBe(1);
		await expect(fs.access(path.join(root, 'gone.md'))).rejects.toThrow();
		const trash = path.join(root, '.cojudge', 'trash');
		const [stamp] = await fs.readdir(trash);
		expect(await fs.readFile(path.join(trash, stamp, 'gone.md'), 'utf8')).toBe('bye');
	});

	it('import mode only adds missing keys (idempotent)', async () => {
		await mod.applyChanges({ upserts: [entry({ fileId: 'x', content: 'server' })] });
		const res = await mod.applyChanges({
			mode: 'import',
			upserts: [entry({ fileId: 'x', content: 'stale' }), entry({ fileId: 'y', content: 'new' })]
		});
		expect(res).toMatchObject({ written: 1, skipped: 1 });
		const byId = Object.fromEntries((await mod.listEntries()).entries.map((e) => [e.fileId, e.content]));
		expect(byId).toEqual({ x: 'server', y: 'new' });
	});

	it('surfaces edits made directly on disk', async () => {
		await mod.applyChanges({ upserts: [entry({ fileId: 'x', content: 'v1', lastUpdated: 1000 })] });
		const file = path.join(root, 'note.md');
		await fs.writeFile(file, 'edited on disk');
		const later = new Date(Date.now() + 5000);
		await fs.utimes(file, later, later);
		const [e] = (await mod.listEntries()).entries;
		expect(e.content).toBe('edited on disk');
		expect(e.lastUpdated).toBeGreaterThan(1000);
	});
	it('is disabled on the public demo site and when opted out', async () => {
		expect(mod.isPlaygroundServerStorageEnabled()).toBe(true);
		process.env.IS_DEMO_SITE = 'true';
		expect(mod.isPlaygroundServerStorageEnabled()).toBe(false);
		delete process.env.IS_DEMO_SITE;
		process.env.COJUDGE_PLAYGROUND_SERVER_FILES = 'off';
		expect(mod.isPlaygroundServerStorageEnabled()).toBe(false);
	});
	it('resolveEntryPath maps files and folders to their on-disk paths', async () => {
		await mod.applyChanges({
			upserts: [
				entry({ fileId: 'd', type: 'folder', fileName: 'Algo', language: '' }),
				entry({ fileId: 'f', fileName: 'notes.md', parentId: 'd', content: 'x' }),
				entry({ fileId: 'p', type: 'preview', fileName: 'notes.md', sourceFileId: 'f' })
			]
		});
		expect(await mod.resolveEntryPath('f')).toEqual({ path: path.join(root, 'Algo', 'notes.md'), isFolder: false });
		expect(await mod.resolveEntryPath('d')).toEqual({ path: path.join(root, 'Algo'), isFolder: true });
		expect(await mod.resolveEntryPath('p')).toBeNull();
		expect(await mod.resolveEntryPath('missing')).toBeNull();
		await expect(mod.resolveEntryPath('../etc')).rejects.toThrow(/Invalid fileId/);
	});
});
