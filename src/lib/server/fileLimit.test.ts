import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { discoverCourses, loadProblemSummaries } from './courseCatalog';
import { withFileSlot } from './fileLimit';
import { clearTextFileCache } from './textFileCache';

const emfile = () => Object.assign(new Error('EMFILE: too many open files'), { code: 'EMFILE' });

describe('file handle limits', () => {
	let dir: string;
	beforeEach(async () => {
		dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cojudge-filelimit-'));
		clearTextFileCache();
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		clearTextFileCache();
		await fs.rm(dir, { recursive: true, force: true });
	});

	it('loads many problems without opening them all at once', async () => {
		await Promise.all(
			Array.from({ length: 300 }, async (_, i) => {
				await fs.mkdir(path.join(dir, `p${i}`));
				await fs.writeFile(
					path.join(dir, `p${i}`, 'metadata.json'),
					JSON.stringify({ id: `p${i}`, title: `P${i}`, difficulty: 'easy' })
				);
			})
		);
		const realReadFile = fs.readFile;
		let open = 0;
		let peak = 0;
		vi.spyOn(fs, 'readFile').mockImplementation((async (...args: Parameters<typeof fs.readFile>) => {
			peak = Math.max(peak, ++open);
			try {
				return await realReadFile(...args);
			} finally {
				open--;
			}
		}) as typeof fs.readFile);

		// Overlapping loads (hover preloads, several tabs) share the limit.
		const loads = await Promise.all([1, 2, 3].map(() => loadProblemSummaries(dir)));
		expect(loads.map((l) => l.length)).toEqual([300, 300, 300]);
		expect(peak).toBeLessThanOrEqual(32);
	});

	it('recovers when file handles run out briefly', async () => {
		await fs.mkdir(path.join(dir, 'blind75'));
		await fs.writeFile(path.join(dir, 'blind75', 'courseinfo.json'),
			JSON.stringify({ title: 'Blind 75', 'problems-of-category': {} }));
		vi.spyOn(fs, 'readdir').mockRejectedValueOnce(emfile());
		vi.spyOn(fs, 'readFile').mockRejectedValueOnce(emfile());
		expect((await discoverCourses(dir)).map((c) => c.id)).toEqual(['blind75']);
	});

	it('fails instead of reporting no courses when handles stay exhausted', async () => {
		vi.spyOn(fs, 'readdir').mockRejectedValue(emfile());
		await expect(discoverCourses(dir)).rejects.toMatchObject({ code: 'EMFILE' });
	});

	it('still treats a missing folder as empty', async () => {
		expect(await discoverCourses(path.join(dir, 'nope'))).toEqual([]);
	});

	it('releases its slot after errors', async () => {
		await Promise.allSettled(
			Array.from({ length: 100 }, () => withFileSlot(() => Promise.reject(new Error('x'))))
		);
		expect(await withFileSlot(async () => 'ok')).toBe('ok');
	});
});
