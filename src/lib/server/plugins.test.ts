import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

async function writeJson(file: string, value: unknown) {
	await fs.mkdir(path.dirname(file), { recursive: true });
	await fs.writeFile(file, JSON.stringify(value));
}

async function makeProblem(dir: string, id: string, title: string) {
	await writeJson(path.join(dir, 'metadata.json'), { id, title, difficulty: 'Easy' });
}

/** A plugin source folder (what a GitHub repo would contain). */
async function makePack(root: string, id: string, opts: { unprefixed?: boolean; problems: string[]; course: string[]; courseId?: string }) {
	const dir = path.join(root, id);
	await writeJson(path.join(dir, 'cojudge-plugin.json'), {
		id,
		name: id,
		version: '1.0.0',
		...(opts.unprefixed ? { unprefixedIds: true } : {})
	});
	for (const slug of opts.problems) await makeProblem(path.join(dir, 'problems', slug), slug, `${id} ${slug}`);
	await writeJson(path.join(dir, 'courses', opts.courseId ?? `${id}-course`, 'courseinfo.json'), {
		title: `${id} course`,
		'category-order': ['all'],
		'problems-of-category': { all: opts.course }
	});
	return dir;
}

describe('plugins', () => {
	let tmp: string;
	let bundled: string;
	let originalEnv: NodeJS.ProcessEnv;

	beforeEach(async () => {
		tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'cojudge-plugins-'));
		bundled = path.join(tmp, 'bundled');
		originalEnv = { ...process.env };
		process.env.COJUDGE_CONTENT_DIR = path.join(tmp, 'user');
		delete process.env.COJUDGE_PLUGINS_DIR;
		vi.spyOn(process, 'cwd').mockReturnValue(bundled);
		await makeProblem(path.join(bundled, 'problems', 'two-sum'), 'two-sum', 'Core Two Sum');
		await makeProblem(path.join(bundled, 'problems', 'core-only'), 'core-only', 'Core Only');
		vi.resetModules();
	});

	afterEach(async () => {
		process.env = originalEnv;
		vi.restoreAllMocks();
		vi.resetModules();
		await fs.rm(tmp, { recursive: true, force: true });
	});

	it('keeps same-slug problems from different packs apart', async () => {
		const plugins = await import('./plugins');
		const google = await makePack(path.join(tmp, 'src'), 'google-prep', {
			problems: ['two-sum', 'g-only'],
			course: ['two-sum', 'g-only', 'core-only']
		});
		const ms = await makePack(path.join(tmp, 'src'), 'ms-prep', {
			problems: ['two-sum'],
			course: ['two-sum', 'google-prep/g-only']
		});
		await plugins.install(google);
		await plugins.install(ms);

		const cp = await import('./contentPaths');
		const ids = await cp.listProblemSlugs();
		expect(ids).toEqual(['core-only', 'google-prep/g-only', 'google-prep/two-sum', 'ms-prep/two-sum', 'two-sum']);

		// Each id reads its own pack's copy; the bare id stays core's.
		const title = async (id: string) => JSON.parse(await cp.readProblemFile(id, 'metadata.json')).title;
		expect(await title('two-sum')).toBe('Core Two Sum');
		expect(await title('google-prep/two-sum')).toBe('google-prep two-sum');
		expect(await title('ms-prep/two-sum')).toBe('ms-prep two-sum');

		// Courses resolve bare entries to their own pack first, then core;
		// fully qualified cross-pack references are kept.
		const { loadAllCourses, loadAllProblemSummaries } = await import('./courseCatalog');
		const courses = await loadAllCourses();
		const mapping = (id: string) => courses.find((c) => c.id === id)!.info['problems-of-category'].all;
		expect(mapping('google-prep-course')).toEqual(['google-prep/two-sum', 'google-prep/g-only', 'core-only']);
		expect(mapping('ms-prep-course')).toEqual(['ms-prep/two-sum', 'google-prep/g-only']);

		// Summaries carry the full id even though metadata says `two-sum`.
		const summaries = await loadAllProblemSummaries();
		expect(summaries.filter((s) => s.title.endsWith('two-sum') || s.title === 'Core Two Sum').map((s) => s.id).sort())
			.toEqual(['google-prep/two-sum', 'ms-prep/two-sum', 'two-sum']);
	});

	it('user edits of a prefixed plugin problem live under problems/@<plugin>/', async () => {
		const plugins = await import('./plugins');
		await plugins.install(await makePack(path.join(tmp, 'src'), 'google-prep', { problems: ['two-sum'], course: ['two-sum'] }));
		const cp = await import('./contentPaths');
		const userCopy = path.join(tmp, 'user', 'problems', '@google-prep', 'two-sum');
		await makeProblem(userCopy, 'two-sum', 'Edited');
		expect(await cp.resolveProblemDir('google-prep/two-sum')).toBe(userCopy);
		expect(await cp.getProblemSource('google-prep/two-sum')).toBe('modified');
		// The `@` folder is not a core problem.
		expect(await cp.listProblemSlugs()).not.toContain('@google-prep');
	});

	it('unprefixed packs keep bare ids; core wins collisions', async () => {
		const plugins = await import('./plugins');
		await plugins.install(
			await makePack(path.join(tmp, 'src'), 'legacy', { unprefixed: true, problems: ['two-sum', 'old'], course: ['old', 'two-sum'] })
		);
		const cp = await import('./contentPaths');
		expect(await cp.listProblemSlugs()).toEqual(['core-only', 'old', 'two-sum']);
		expect(JSON.parse(await cp.readProblemFile('two-sum', 'metadata.json')).title).toBe('Core Two Sum');
		expect(await cp.resolveProblemDir('legacy/old')).toContain('@invalid');
	});

	it('disable hides content, enable restores it, uninstall removes it', async () => {
		const plugins = await import('./plugins');
		await plugins.install(await makePack(path.join(tmp, 'src'), 'google-prep', { problems: ['g-only'], course: ['g-only'] }));
		const cp = await import('./contentPaths');
		expect(await cp.listCourseIds()).toContain('google-prep-course');
		plugins.setEnabled('google-prep', false);
		expect(await cp.listCourseIds()).not.toContain('google-prep-course');
		expect(await cp.listProblemSlugs()).not.toContain('google-prep/g-only');
		plugins.setEnabled('google-prep', true);
		expect(await cp.listProblemSlugs()).toContain('google-prep/g-only');
		plugins.uninstall('google-prep');
		expect(plugins.listInstalled()).toEqual([]);
	});

	it('hiding a built-in course removes its tab but keeps its problems, and the last set cannot be hidden', async () => {
		const plugins = await import('./plugins');
		const cp = await import('./contentPaths');
		const { loadAllCourses, loadCoreCourses, selectCourse, setCoreCourseEnabled } = await import('./courseCatalog');
		const courseInfo = (title: string) => ({
			title,
			description: '',
			'category-order': ['all'],
			'problems-of-category': { all: ['two-sum'] }
		});
		await writeJson(path.join(bundled, 'courses', 'blind75', 'courseinfo.json'), courseInfo('Blind 75'));
		await writeJson(path.join(bundled, 'courses', 'nc150', 'courseinfo.json'), courseInfo('NeetCode 150'));

		expect((await loadAllCourses()).map((c) => c.id)).toEqual(['blind75', 'nc150']);
		expect(await loadCoreCourses()).toEqual([
			{ id: 'blind75', title: 'Blind 75', description: '', problems: 1, enabled: true },
			{ id: 'nc150', title: 'NeetCode 150', description: '', problems: 1, enabled: true }
		]);

		// Hide Blind 75: its tab goes, Nc150 becomes the selection even when
		// Blind 75 is requested (stale cookie/link), problems stay listed.
		await expect(setCoreCourseEnabled('blind75', false)).resolves.toMatchObject({ id: 'blind75', enabled: false });
		const visible = await loadAllCourses();
		expect(visible.map((c) => c.id)).toEqual(['nc150']);
		expect(selectCourse(visible, 'blind75')?.id).toBe('nc150');
		expect(await cp.listCourseIds()).toEqual(['nc150']);
		expect(await cp.listProblemSlugs()).toContain('two-sum');
		expect(plugins.listDisabledCourses()).toEqual(['blind75']);
		expect(plugins.isCourseDisabled('blind75')).toBe(true);

		// The last visible set refuses to hide, and stays on.
		await expect(setCoreCourseEnabled('nc150', false)).rejects.toThrow(/at least one problem set/);
		expect((await loadCoreCourses()).find((c) => c.id === 'nc150')?.enabled).toBe(true);

		await expect(setCoreCourseEnabled('nope', true)).rejects.toThrow(/Unknown built-in problem set/);
		expect(() => plugins.setCourseEnabled('../blind75', false)).toThrow(/Invalid course id/);

		// Re-enabling restores the tab (and the state file goes away).
		await setCoreCourseEnabled('blind75', true);
		expect((await loadAllCourses()).map((c) => c.id)).toEqual(['blind75', 'nc150']);
		await expect(fs.access(path.join(tmp, 'user', plugins.DISABLED_COURSES_FILE))).rejects.toMatchObject({ code: 'ENOENT' });
	});

	it('with every built-in set hidden by hand, no courses are visible but they can be listed and restored', async () => {
		const plugins = await import('./plugins');
		const { loadAllCourses, loadCoreCourses, setCoreCourseEnabled } = await import('./courseCatalog');
		const courseInfo = (title: string) => ({ title, 'problems-of-category': { all: ['two-sum'] } });
		await writeJson(path.join(bundled, 'courses', 'blind75', 'courseinfo.json'), courseInfo('Blind 75'));
		await writeJson(path.join(bundled, 'courses', 'nc150', 'courseinfo.json'), courseInfo('NeetCode 150'));

		// The low-level write has no guard (the API/CLI add it); this is the
		// hand-edited state file the home empty state exists for.
		plugins.setCourseEnabled('blind75', false);
		plugins.setCourseEnabled('nc150', false);
		expect(await loadAllCourses()).toEqual([]);
		expect((await loadCoreCourses()).map((c) => [c.id, c.enabled])).toEqual([
			['blind75', false],
			['nc150', false]
		]);

		await setCoreCourseEnabled('nc150', true);
		expect((await loadAllCourses()).map((c) => c.id)).toEqual(['nc150']);

		// A malformed state file counts as "nothing hidden", never an error.
		await fs.writeFile(path.join(tmp, 'user', plugins.DISABLED_COURSES_FILE), '{not json');
		expect(plugins.listDisabledCourses()).toEqual([]);
		expect((await loadAllCourses()).map((c) => c.id)).toEqual(['blind75', 'nc150']);
	});

	it.each(['a fresh install', 'an in-place upgrade'])('uses only the current Windows bundle after %s', async (scenario) => {
		const upgrade = scenario === 'an in-place upgrade';
		const { ensureUserContentSeeded, __resetEnsureMemoForTests } = await import('./contentPaths');
		const plugins = await import('./plugins');
		const { loadAllCourses, loadAllProblemSummaries } = await import('./courseCatalog');
		const user = path.join(tmp, 'user');
		const courseInfo = (title: string, slug: string) => ({ title, 'problems-of-category': { all: [slug] } });
		const basicCourse = path.join('courses', 'basic50', 'courseinfo.json');
		const leetcodeCourse = path.join('courses', 'leetcode-1000', 'courseinfo.json');
		const legacyProblem = path.join('problems', 'archive-only');

		if (upgrade) {
			await writeJson(path.join(bundled, basicCourse), courseInfo('Old Basic 50', 'intro'));
			await writeJson(path.join(bundled, leetcodeCourse), courseInfo('Old LeetCode 1000', 'archive-only'));
			await makeProblem(path.join(bundled, 'problems', 'intro'), 'intro', 'Old Intro');
			await makeProblem(path.join(bundled, legacyProblem), 'archive-only', 'Old Archive Problem');
			await fs.writeFile(path.join(bundled, legacyProblem, 'solution.md'), 'Original solution');
			await ensureUserContentSeeded();
			await fs.writeFile(path.join(user, legacyProblem, 'solution.md'), 'My edits');
			await plugins.install(await makePack(path.join(tmp, 'src'), 'leetcode-1000', {
				unprefixed: true, problems: ['archive-only'], course: ['archive-only'], courseId: 'leetcode-1000'
			}));
			await plugins.install(await makePack(path.join(tmp, 'src'), 'basic-50', {
				unprefixed: true, problems: ['intro'], course: ['intro'], courseId: 'basic50'
			}));
			plugins.setEnabled('basic-50', false);
		}

		// Simulate NSIS laying down the new payload without uninstalling the old one.
		const installedBackend = upgrade ? bundled : path.join(tmp, 'fresh-backend');
		vi.mocked(process.cwd).mockReturnValue(installedBackend);
		const current = path.join(installedBackend, 'bundled-content');
		await makeProblem(path.join(current, 'problems', 'two-sum'), 'two-sum', 'Current Two Sum');
		await writeJson(path.join(current, 'courses', 'blind75', 'courseinfo.json'), courseInfo('Blind 75', 'two-sum'));
		__resetEnsureMemoForTests();
		await ensureUserContentSeeded();

		expect((await loadAllCourses()).map(({ id, info }) => [id, info.title])).toEqual(upgrade
			? [['blind75', 'Blind 75'], ['leetcode-1000', 'leetcode-1000 course']]
			: [['blind75', 'Blind 75']]);
		expect((await loadAllProblemSummaries()).map(({ id, title }) => [id, title])).toEqual(upgrade
			? [['archive-only', 'leetcode-1000 archive-only'], ['two-sum', 'Current Two Sum']]
			: [['two-sum', 'Current Two Sum']]);
		if (upgrade) {
			await expect(fs.access(path.join(user, basicCourse))).rejects.toMatchObject({ code: 'ENOENT' });
			await expect(fs.access(path.join(user, leetcodeCourse))).rejects.toMatchObject({ code: 'ENOENT' });
			await expect(fs.readFile(path.join(user, legacyProblem, 'solution.md'), 'utf8')).resolves.toBe('My edits');
			expect(plugins.getInstalled('basic-50')).toMatchObject({ enabled: false });
			await expect(fs.access(path.join(bundled, basicCourse))).resolves.toBeUndefined();
			plugins.setEnabled('basic-50', true);
			expect((await loadAllCourses()).find(({ id }) => id === 'basic50')?.info.title).toBe('basic-50 course');
			expect((await loadAllProblemSummaries()).find(({ id }) => id === 'intro')?.title).toBe('basic-50 intro');
		}
	});

	it('parses install sources and rejects bad ones', async () => {
		const { parseSource, parseProblemId } = await import('./plugins');
		expect(parseSource('cojudge/leetcode-1000')).toEqual({ kind: 'github', owner: 'cojudge', repo: 'leetcode-1000', ref: undefined });
		expect(parseSource('https://github.com/cojudge/leetcode-1000.git')).toMatchObject({ owner: 'cojudge', repo: 'leetcode-1000' });
		expect(parseSource('github.com/a/b@v1.2.0')).toMatchObject({ owner: 'a', repo: 'b', ref: 'v1.2.0' });
		expect(() => parseSource('https://evil.example/a/b/c')).toThrow();
		expect(parseProblemId('../x')).toBeNull();
		expect(parseProblemId('a/b/c')).toBeNull();
	});

	/** Gzipped tarball of a pack dir, with the single-top-level layout GitHub uses. */
	async function tarballOfPack(dir: string): Promise<Buffer> {
		const tgz = path.join(path.dirname(dir), 'pack.tar.gz');
		execFileSync('tar', ['-czf', tgz, '-C', path.dirname(dir), path.basename(dir)]);
		return fs.readFile(tgz);
	}

	/** Stub fetch so a GitHub install downloads `buf` in two chunks. */
	function stubGithubDownload(buf: Buffer) {
		const chunks = [buf.subarray(0, 8), buf.subarray(8)];
		vi.stubGlobal('fetch', async (url: string) => {
			const u = String(url);
			if (u.endsWith('/releases/latest')) {
				return new Response(
					JSON.stringify({ tag_name: 'v1.0.0', tarball_url: 'https://codeload.example/pack.tar.gz' }),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				);
			}
			if (u === 'https://codeload.example/pack.tar.gz') {
				const stream = new ReadableStream({
					start(c) {
						for (const ch of chunks) c.enqueue(ch);
						c.close();
					}
				});
				return new Response(stream, { status: 200, headers: { 'content-length': String(buf.length) } });
			}
			throw new Error(`unexpected fetch ${u}`);
		});
	}

	it('reports staging progress for a local install', async () => {
		const plugins = await import('./plugins');
		const events: any[] = [];
		const dir = await makePack(path.join(tmp, 'src'), 'google-prep', {
			problems: ['a-problem', 'b-problem', 'c-problem'],
			course: ['a-problem']
		});
		await (plugins.install as any)(dir, { onProgress: (p: any) => events.push(p) });
		// 3 problems + 1 course entry are staged one at a time.
		const stage = events.filter((p) => p.phase === 'stage');
		expect(stage[0]).toMatchObject({ current: 0, total: 4, fraction: 0 });
		expect(stage.at(-1)).toMatchObject({ current: 4, total: 4, fraction: 1 });
		expect(events.at(-1)).toMatchObject({ phase: 'done', fraction: 1 });
		expect(plugins.getInstalled('google-prep')).toBeTruthy();
	});

	it('cancelling during staging keeps the previously installed version', async () => {
		const plugins = await import('./plugins');
		const dir = await makePack(path.join(tmp, 'src'), 'google-prep', { problems: ['two-sum'], course: ['two-sum'] });
		await plugins.install(dir);

		// Same pack id, different content: abort as soon as staging starts.
		const dir2 = await makePack(path.join(tmp, 'src2'), 'google-prep', { problems: ['two-sum'], course: ['two-sum'] });
		await makeProblem(path.join(dir2, 'problems', 'two-sum'), 'two-sum', 'New Title');
		const controller = new AbortController();
		await expect(
			(plugins.install as any)(dir2, {
				signal: controller.signal,
				onProgress: (p: any) => {
					if (p.phase === 'stage') controller.abort();
				}
			})
		).rejects.toMatchObject({ name: 'AbortError', message: /cancelled/ });

		const installedDir = plugins.getInstalled('google-prep')!.dir;
		const meta = JSON.parse(await fs.readFile(path.join(installedDir, 'problems', 'two-sum', 'metadata.json'), 'utf8'));
		expect(meta.title).toBe('google-prep two-sum');
	});

	it('reports download progress for a GitHub install', async () => {
		const plugins = await import('./plugins');
		const dir = await makePack(path.join(tmp, 'src'), 'google-prep', { problems: ['two-sum'], course: ['two-sum'] });
		const buf = await tarballOfPack(dir);
		process.env.GH_TOKEN = 'test-token';
		stubGithubDownload(buf);
		try {
			const events: any[] = [];
			await (plugins.install as any)('cojudge/google-prep', { onProgress: (p: any) => events.push(p) });
			const downloads = events.filter((p) => p.phase === 'download');
			expect(downloads.length).toBeGreaterThan(0);
			expect(downloads.at(-1)).toMatchObject({ received: buf.length, total: buf.length, fraction: 1 });
			expect(events.map((p) => p.phase)).toContain('extract');
			expect(plugins.getInstalled('google-prep')).toBeTruthy();
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('cancelling mid-download installs nothing', async () => {
		const plugins = await import('./plugins');
		const dir = await makePack(path.join(tmp, 'src'), 'google-prep', { problems: ['two-sum'], course: ['two-sum'] });
		const buf = await tarballOfPack(dir);
		process.env.GH_TOKEN = 'test-token';
		stubGithubDownload(buf);
		try {
			const controller = new AbortController();
			await expect(
				(plugins.install as any)('cojudge/google-prep', {
					signal: controller.signal,
					onProgress: (p: any) => {
						if (p.phase === 'download' && p.received > 0) controller.abort();
					}
				})
			).rejects.toMatchObject({ name: 'AbortError', message: /cancelled/ });
			expect(plugins.getInstalled('google-prep')).toBeNull();
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('rejects plugins containing symlinks', async () => {
		const plugins = await import('./plugins');
		const dir = await makePack(path.join(tmp, 'src'), 'sneaky', { problems: ['p'], course: ['p'] });
		await fs.symlink('/etc/passwd', path.join(dir, 'problems', 'p', 'statement.md'));
		await expect(plugins.install(dir)).rejects.toThrow(/symlink/);
	});

	it('installs a runtime plugin: downloads, verifies and unpacks this platform\'s build', async () => {
		const plugins = await import('./plugins');
		const { createHash } = await import('node:crypto');
		// Fake toolchain archive: jdk-x/bin/javac
		const build = path.join(tmp, 'build');
		await fs.mkdir(path.join(build, 'jdk-x', 'bin'), { recursive: true });
		await fs.writeFile(path.join(build, 'jdk-x', 'bin', 'javac'), '#!/bin/sh\n');
		const tgz = path.join(tmp, 'jdk.tar.gz');
		execFileSync('tar', ['-czf', tgz, '-C', build, 'jdk-x']);
		const bytes = await fs.readFile(tgz);
		const sha256 = createHash('sha256').update(bytes).digest('hex');

		const src = path.join(tmp, 'src', 'runtime-java');
		const manifest = (sum: string) => ({
			id: 'runtime-java', name: 'Java runtime', version: '25.0.5', kind: 'runtime', language: 'java',
			downloads: { [plugins.platformKey()]: { url: 'https://example.test/jdk.tar.gz', sha256: sum, bin: 'jdk-x/bin' } }
		});
		const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(new Uint8Array(bytes)));

		await writeJson(path.join(src, 'cojudge-plugin.json'), manifest('0'.repeat(64)));
		await expect(plugins.install(src)).rejects.toThrow(/checksum mismatch/);
		expect(plugins.runtimeBinDir('java')).toBeNull();

		await writeJson(path.join(src, 'cojudge-plugin.json'), manifest(sha256));
		const installed = await plugins.install(src);
		expect(installed?.kind).toBe('runtime');
		expect(fetchMock).toHaveBeenCalledWith('https://example.test/jdk.tar.gz', expect.anything());
		const bin = plugins.runtimeBinDir('java');
		expect(bin).toBe(path.join(plugins.getPluginsDir(), 'runtime-java', 'runtime', 'jdk-x', 'bin'));

		plugins.setEnabled('runtime-java', false);
		expect(plugins.runtimeBinDir('java')).toBeNull();
	});

	it('rejects malformed runtime manifests', async () => {
		const { validateManifest } = await import('./plugins');
		const base = { id: 'rt', name: 'rt', version: '1.0.0', kind: 'runtime', language: 'java' };
		const dl = { url: 'https://x.test/a.tgz', sha256: 'a'.repeat(64), bin: 'jdk/bin' };
		expect(() => validateManifest({ ...base, kind: 'weird' })).toThrow(/kind/);
		expect(() => validateManifest({ ...base, language: 'cobol', downloads: { 'linux-x64': dl } })).toThrow(/needs a newer Cojudge.*not cobol/);
		expect(() => validateManifest({ ...base, downloads: { 'linux-x64': { ...dl, url: 'http://x.test/a' } } })).toThrow(/https/);
		expect(() => validateManifest({ ...base, downloads: { 'linux-x64': { ...dl, bin: '../../etc' } } })).toThrow(/relative/);
		expect(() => validateManifest({ ...base, downloads: { 'linux-x64': { ...dl, sha256: 'nope' } } })).toThrow(/sha256/);
		expect(validateManifest({ id: 'p', name: 'p', version: '1.0.0' }).kind).toBe('problems');
	});

	it('installs theme packs and exposes them with their CSS', async () => {
		const plugins = await import('./plugins');
		const src = path.join(tmp, 'src', 'theme-neon');
		await writeJson(path.join(src, 'cojudge-plugin.json'), {
			id: 'theme-neon', name: 'Neon', version: '1.0.0', kind: 'theme'
		});
		await writeJson(path.join(src, 'theme.json'), {
			base: 'dark',
			label: 'Neon',
			variables: { '--color-bg': '#06070f', '--color-primary': '#00f0ff' },
			editor: {
				rules: [{ token: 'keyword', foreground: '#ff2bd6', fontStyle: 'italic' }],
				colors: { 'editor.background': '#06070f' }
			}
		});
		const installed = await plugins.install(src);
		expect(installed?.kind).toBe('theme');

		const themes = plugins.listThemes();
		expect(themes.map((t) => t.id)).toEqual(['theme-neon']);
		expect(themes[0]).toMatchObject({ label: 'Neon', base: 'dark' });
		// Monaco rule colours drop the '#'; editor colours keep it.
		expect(themes[0].editor.rules[0]).toEqual({ token: 'keyword', foreground: 'ff2bd6', fontStyle: 'italic' });
		expect(plugins.themesCss(themes)).toContain(
			':root[data-theme][data-palette="theme-neon"]{--color-bg:#06070f;--color-primary:#00f0ff}'
		);

		// Disabled or uninstalled packs stop being offered (and their CSS).
		plugins.setEnabled('theme-neon', false);
		expect(plugins.listThemes()).toEqual([]);
		expect(plugins.themesCss()).toBe('');
		plugins.uninstall('theme-neon');
		expect(plugins.listThemes()).toEqual([]);
	});

	it('rejects theme packs without a valid theme.json', async () => {
		const plugins = await import('./plugins');
		const src = path.join(tmp, 'src', 'theme-broken');
		await writeJson(path.join(src, 'cojudge-plugin.json'), { id: 'theme-broken', name: 'Broken', version: '1.0.0', kind: 'theme' });
		await expect(plugins.install(src)).rejects.toThrow(/needs theme\.json/);

		// A value that would escape the generated rule is refused outright.
		await writeJson(path.join(src, 'theme.json'), { base: 'dark', variables: { '--color-bg': 'red;} body{display:none' } });
		await expect(plugins.install(src)).rejects.toThrow(/plain colour/);

		await writeJson(path.join(src, 'theme.json'), { base: 'neon', variables: {} });
		await expect(plugins.install(src)).rejects.toThrow(/base must be/);
	});

	it('refuses a theme pack that reuses a built-in theme id', async () => {
		const plugins = await import('./plugins');
		const src = path.join(tmp, 'src', 'warm');
		await writeJson(path.join(src, 'cojudge-plugin.json'), { id: 'warm', name: 'Warm', version: '1.0.0', kind: 'theme' });
		await writeJson(path.join(src, 'theme.json'), { base: 'dark', variables: {} });
		await expect(plugins.install(src)).rejects.toThrow(/built-in theme id/);
	});

	it('validates theme data and the manifest kind', async () => {
		const { validateTheme, validateManifest } = await import('./plugins');
		expect(validateManifest({ id: 't', name: 'T', version: '1.0.0', kind: 'theme' }).kind).toBe('theme');
		expect(() => validateManifest({ id: 't', name: 'T', version: '1.0.0', kind: 'weird' })).toThrow(/unknown kind/);
		expect(validateTheme({ base: 'light', variables: {}, editor: {} })).toMatchObject({ base: 'light', editor: { base: 'vs' } });
		expect(() => validateTheme({ base: 'light', variables: { '--font-sans': 'x' } })).toThrow(/not a Cojudge theme variable/);
		expect(() => validateTheme({ base: 'dark', editor: { base: 'solarized' } })).toThrow(/editor\.base/);
		expect(() => validateTheme({ base: 'dark', editor: { colors: { 'editor.background': 'black' } } })).toThrow(/hex colour/);
		expect(() => validateTheme({ base: 'dark', editor: { rules: [{ token: 'a', foreground: 'zzz' }] } })).toThrow(/hex colour/);
	});

	it('lists theme packs from the catalog without offering them as problem packs', async () => {
		const plugins = await import('./plugins');
		const index = path.join(tmp, 'index.json');
		await writeJson(index, {
			plugins: [{ id: 'google-prep', name: 'Google Prep', source: 'cojudge/google-prep', thumbnail: 'https://example.com/g.png' }],
			themes: [{ id: 'theme-neon', name: 'Neon', source: 'cojudge/theme-neon', thumbnail: 'javascript:alert(1)' }]
		});
		vi.stubEnv('COJUDGE_PLUGIN_INDEX', index);
		const entries = await plugins.fetchCatalog();
		expect(entries.map((e) => [e.id, e.kind])).toEqual([
			['google-prep', 'problems'],
			['theme-neon', 'theme']
		]);
		// Thumbnails pass through only as plain http(s) URLs.
		expect(entries[0].thumbnail).toBe('https://example.com/g.png');
		expect(entries[1].thumbnail).toBeUndefined();
	});

	it('refuses plugins that need a newer Cojudge', async () => {
		const { assertCompatible, compareVersions } = await import('./plugins');
		expect(compareVersions('0.12.1', '0.13.0')).toBe(-1);
		expect(compareVersions('0.13.0', '0.13')).toBe(0);
		expect(compareVersions('1.0.0', '0.99.9')).toBe(1);
		const m = { id: 'x', name: 'X', version: '1.0.0', description: '', kind: 'problems' as const, minCojudge: '0.13.0' };
		expect(() => assertCompatible(m, '0.12.1')).toThrow(/needs Cojudge 0.13.0/);
		expect(() => assertCompatible(m, '0.13.0')).not.toThrow();
		expect(() => assertCompatible(m, null)).not.toThrow();
	});

	it('installs SQLite for a problem pack and rejects arbitrary dependency sources', async () => {
		const plugins = await import('./plugins');
		const src = path.join(tmp, 'src', 'sql-50');
		const pack = { id: 'sql-50', name: 'SQL 50', version: '1.0.0' };
		const dependency = { id: 'runtime-sqlite', source: 'cojudge/runtime-sqlite' };
		expect(() => plugins.validateManifest({ ...pack, requires: [{ ...dependency, source: './local' }] })).toThrow(/official/);
		await writeJson(path.join(src, 'cojudge-plugin.json'), { ...pack, requires: [dependency] });
		const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
		const logs: string[] = [];
		await plugins.install(src, { log: message => logs.push(message) });
		expect(fetchMock.mock.calls.some(([url]) => String(url).includes('python-build-standalone'))).toBe(true);
		expect(logs.some(message => message.includes('could not install runtime-sqlite'))).toBe(true);
		expect(plugins.getInstalled('sql-50')?.enabled).toBe(true);
	});

	it('installs runtime requirements alongside and survives a failed warm-up', async () => {
		const plugins = await import('./plugins');
		const { createHash } = await import('node:crypto');
		const pack = async (top: string, exe: string, name: string) => {
			const build = path.join(tmp, `build-${top}`);
			await fs.mkdir(path.join(build, top, 'bin'), { recursive: true });
			await fs.writeFile(path.join(build, top, 'bin', exe), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
			const file = path.join(tmp, name);
			execFileSync('tar', [name.endsWith('.xz') ? '-cJf' : '-czf', file, '-C', build, top]);
			const bytes = await fs.readFile(file);
			return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
		};
		const jdk = await pack('jdk-x', 'javac', 'jdk.tar.gz');
		const zig = await pack('zig-x', 'zig', 'zig.tar.xz');
		vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) =>
			new Response(new Uint8Array(String(url).includes('zig') ? zig.bytes : jdk.bytes)));

		const javaSrc = path.join(tmp, 'src', 'runtime-java');
		await writeJson(path.join(javaSrc, 'cojudge-plugin.json'), {
			id: 'runtime-java', name: 'Java', version: '1.0.0', kind: 'runtime', language: 'java',
			downloads: { [plugins.platformKey()]: { url: 'https://x.test/jdk.tar.gz', sha256: jdk.sha256, bin: 'jdk-x/bin' } }
		});
		const cppSrc = path.join(tmp, 'src', 'runtime-cpp');
		await writeJson(path.join(cppSrc, 'cojudge-plugin.json'), {
			id: 'runtime-cpp', name: 'C++', version: '1.0.0', kind: 'runtime', language: 'cpp',
			requires: [{ id: 'runtime-java', source: javaSrc, for: 'grading' }],
			downloads: { [plugins.platformKey()]: { url: 'https://x.test/zig.tar.xz', sha256: zig.sha256, bin: 'zig-x/bin' } }
		});

		const logs: string[] = [];
		await plugins.install(cppSrc, { log: (m: string) => logs.push(m) } as any);
		// .tar.xz unpacked, the grader came along, and the fake zig's failing warm-up only warned.
		expect(plugins.runtimeBinDir('cpp')).toMatch(/zig-x[\\/]bin$/);
		expect(plugins.runtimeBinDir('java')).toMatch(/jdk-x[\\/]bin$/);
		expect(logs.some((l) => /warm-up failed/.test(l))).toBe(true);
		expect(logs.some((l) => /also needs runtime-java/.test(l))).toBe(true);

		// Already installed requirements are left alone (no second download).
		const calls = (globalThis.fetch as any).mock.calls.length;
		await plugins.install(cppSrc);
		expect((globalThis.fetch as any).mock.calls.length).toBe(calls + 1);
	});
});

describe('runtimeEnv', () => {
	it('strips host toolchain settings and user site-packages', async () => {
		const { runtimeEnv } = await import('../../../bin/lib/plugins.js');
		const keys = ['JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS', 'CLASSPATH', 'CPATH', 'C_INCLUDE_PATH', 'CPLUS_INCLUDE_PATH', 'LIBRARY_PATH'];
		for (const k of keys) vi.stubEnv(k, 'host');
		try {
			for (const lang of ['java', 'cpp', 'python', 'php', 'typescript', 'go', 'csharp', 'rust']) {
				const env = runtimeEnv(lang, '/p', '/p/bin');
				for (const k of keys) expect(env[k], `${lang} ${k}`).toBeUndefined();
				expect(env.PATH?.startsWith('/p/bin')).toBe(true);
			}
			expect(runtimeEnv('python', '/p', '/p/bin').PYTHONNOUSERSITE).toBe('1');
		} finally {
			vi.unstubAllEnvs();
		}
	});

	it('keeps host PHP ini and Node options out of PHP and Bun runs', async () => {
		const { runtimeEnv } = await import('../../../bin/lib/plugins.js');
		for (const k of ['PHPRC', 'PHP_INI_SCAN_DIR', 'NODE_OPTIONS', 'NODE_PATH']) vi.stubEnv(k, 'host');
		try {
			const php = runtimeEnv('php', '/p', '/p/bin');
			expect(php.PHPRC).toBeUndefined();
			expect(php.PHP_INI_SCAN_DIR).toBeUndefined();
			const ts = runtimeEnv('typescript', '/p', '/p/bin');
			expect(ts.NODE_OPTIONS).toBeUndefined();
			expect(ts.NODE_PATH).toBeUndefined();
			expect(ts.BUN_RUNTIME_TRANSPILER_CACHE_PATH).toBe('0');
		} finally {
			vi.unstubAllEnvs();
		}
	});
	it('keeps host Go settings out and never downloads in Go runs', async () => {
		const { runtimeEnv } = await import('../../../bin/lib/plugins.js');
		const path = await import('path');
		for (const k of ['GOROOT', 'GOFLAGS', 'GOOS', 'GOARCH', 'GOTOOLCHAIN', 'GOPROXY']) vi.stubEnv(k, 'host');
		try {
			const go = runtimeEnv('go', '/p', '/p/runtime/go/bin');
			expect(go.GOROOT).toBeUndefined();
			expect(go.GOFLAGS).toBeUndefined();
			expect(go.GOOS).toBeUndefined();
			expect(go.GOARCH).toBeUndefined();
			expect(go.GOTOOLCHAIN).toBe('local');
			expect(go.GOPROXY).toBe('off');
			expect(go.GOENV).toBe('off');
			expect(go.CGO_ENABLED).toBe('0');
			expect(go.GOCACHE).toBe(path.join('/p', 'cache', 'go-build'));
		} finally {
			vi.unstubAllEnvs();
		}
	});
	it('keeps C# runs on the plugin SDK, offline and without build servers', async () => {
		const { runtimeEnv } = await import('../../../bin/lib/plugins.js');
		const path = await import('path');
		for (const k of ['DOTNET_INSTALL_DIR', 'MSBuildSDKsPath', 'NUGET_PACKAGES']) vi.stubEnv(k, 'host');
		try {
			const cs = runtimeEnv('csharp', '/p', '/p/runtime');
			expect(cs.DOTNET_ROOT).toBe('/p/runtime');
			expect(cs.DOTNET_INSTALL_DIR).toBeUndefined();
			expect(cs.MSBuildSDKsPath).toBeUndefined();
			expect(cs.NUGET_PACKAGES).toBe(path.join('/p', 'cache', 'nuget'));
			expect(cs.DOTNET_CLI_HOME).toBe(path.join('/p', 'cache', 'dotnet-home'));
			expect(cs.DOTNET_MULTILEVEL_LOOKUP).toBe('0');
			expect(cs.DOTNET_CLI_TELEMETRY_OPTOUT).toBe('1');
			expect(cs.MSBUILDDISABLENODEREUSE).toBe('1');
		} finally {
			vi.unstubAllEnvs();
		}
	});
	it('writes a C# project that pins LangVersion 12 and has no package sources', async () => {
		const { localCsharpProjectFiles, LOCAL_DOTNET_BUILD_ARGS } = await import('../../../bin/lib/plugins.js');
		const files = localCsharpProjectFiles();
		expect(files['app.csproj']).toContain('<LangVersion>12</LangVersion>');
		expect(files['nuget.config']).toContain('<clear />');
		expect(LOCAL_DOTNET_BUILD_ARGS).toContain('-nodeReuse:false');
	});
	it('cleans local C# compiler output for display', async () => {
		const { cleanDotnetBuildOutput } = await import('../../../bin/lib/plugins.js');
		expect(cleanDotnetBuildOutput("Solution.cs(8,5): error CS0103: The name 'x' does not exist [/tmp/cojudge-run-a/app.csproj]\nBuild FAILED.\n    6 Warning(s)\n", ''))
			.toBe("Solution.cs(8,5): error CS0103: The name 'x' does not exist");
	});
	it('keeps host Rust settings out of Rust runs', async () => {
		const { runtimeEnv } = await import('../../../bin/lib/plugins.js');
		for (const k of ['RUSTFLAGS', 'RUSTC_WRAPPER', 'RUSTUP_TOOLCHAIN']) vi.stubEnv(k, 'host');
		try {
			const rs = runtimeEnv('rust', '/p', '/p/runtime/rust/bin');
			expect(rs.RUSTFLAGS).toBeUndefined();
			expect(rs.RUSTC_WRAPPER).toBeUndefined();
			expect(rs.RUSTUP_TOOLCHAIN).toBeUndefined();
		} finally {
			vi.unstubAllEnvs();
		}
	});
	it('links Rust with the bundled linker on every OS', async () => {
		const { localRustcArgs } = await import('../../../bin/lib/plugins.js');
		const linux = localRustcArgs('main.rs', 'main', 'linux', 'x64');
		expect(linux).toEqual(expect.arrayContaining(['--edition', '2021', '-O', '--target', 'x86_64-unknown-linux-musl', 'linker=rust-lld']));
		expect(localRustcArgs('main.rs', 'main', 'linux', 'arm64')).toContain('aarch64-unknown-linux-musl');
		expect(localRustcArgs('main.rs', 'main.exe', 'win32', 'x64')).toEqual(expect.arrayContaining(['linker=rust-lld', 'link-self-contained=yes']));
		const mac = localRustcArgs('main.rs', 'main', 'darwin', 'arm64');
		expect(mac).toContain('linker=cojudge-cc');
		expect(mac).not.toContain('--target');
	});
});
