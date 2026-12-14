import { describe, expect, it } from 'vitest';
import type { FileEntry } from './stores/fileStore';
import {
	STARTER_CODE,
	convertFileLanguage,
	dedupeName,
	splitLanguageVariants,
	variantFileId
} from './playgroundFileModel';

const row = (over: Partial<FileEntry> & { fileId: string; language: string }): FileEntry => ({
	fileName: 'notes',
	content: '',
	isActive: false,
	...over
});

describe('splitLanguageVariants (legacy migration)', () => {
	const md = '# Notes\r\nexact  bytes\n\n![x](cojudge://image/abc)\n';
	const py = 'print("hi")\n';
	const java = 'class A {}\n';
	const legacy = (): FileEntry[] => [
		row({ fileId: 'dir', type: 'folder', fileName: 'Algo', language: '' }),
		row({
			fileId: 'f', parentId: 'dir', order: 3, language: 'markdown', content: md, lastLanguage: 'python',
			isOpen: true, isActive: true, lastUpdated: 10
		}),
		row({
			fileId: 'f', parentId: 'dir', order: 3, language: 'python', content: py, lastLanguage: 'python',
			isOpen: true, isActive: true, shareId: 'share1', lastUpdated: 5
		}),
		row({ fileId: 'f', parentId: 'dir', order: 3, language: 'java', content: java, lastLanguage: 'python', lastUpdated: 7 }),
		row({ fileId: 'f', parentId: 'dir', order: 3, language: 'cpp', content: STARTER_CODE.cpp, lastLanguage: 'python' }),
		row({ fileId: 'f', parentId: 'dir', order: 3, language: 'go', content: '', lastLanguage: 'python' }),
		row({ fileId: 'pv', type: 'preview', fileName: 'notes', sourceFileId: 'f', language: 'markdown' }),
		row({ fileId: 'other', fileName: 'notes.java', parentId: 'dir', language: 'java', content: 'x' })
	];

	it('splits markdown+python+java into 3 files with byte-identical content', () => {
		const { entries, report } = splitLanguageVariants(legacy());
		const files = entries.filter((e) => e.parentId === 'dir' && e.fileId !== 'other');
		expect(files.map((e) => [e.fileId, e.fileName, e.language, e.content])).toEqual([
			['f', 'notes', 'python', py],
			[variantFileId('f', 'markdown'), 'notes.md', 'markdown', md],
			// notes.java is taken by another file in the same folder.
			[variantFileId('f', 'java'), 'notes (2).java', 'java', java]
		]);
		expect(report.split).toEqual(['f']);
		expect(report.dropped.sort()).toEqual(['f::cpp', 'f::go']);
	});

	it('the lastLanguage variant keeps fileId, open/active state, order and shareId', () => {
		const { entries } = splitLanguageVariants(legacy());
		const primary = entries.find((e) => e.fileId === 'f')!;
		expect(primary).toMatchObject({ language: 'python', isOpen: true, isActive: true, order: 3, shareId: 'share1' });
		const sibling = entries.find((e) => e.fileId === variantFileId('f', 'markdown'))!;
		expect(sibling).toMatchObject({ isOpen: false, isActive: false, parentId: 'dir' });
		expect(sibling.shareId).toBeUndefined();
		expect(sibling.order!).toBeGreaterThan(3);
		expect(sibling.order!).toBeLessThan(4);
	});

	it('falls back to the most recently updated non-empty variant when lastLanguage is empty', () => {
		const rows = legacy().map((e) => (e.fileId === 'f' ? { ...e, lastLanguage: 'go' } : e));
		const primary = splitLanguageVariants(rows).entries.find((e) => e.fileId === 'f')!;
		expect(primary.language).toBe('markdown');
		expect(primary.content).toBe(md);
	});

	it('repoints preview tabs at the file now holding the markdown', () => {
		const { entries } = splitLanguageVariants(legacy());
		const pv = entries.find((e) => e.fileId === 'pv')!;
		expect(pv.sourceFileId).toBe(variantFileId('f', 'markdown'));
		expect(entries.find((e) => e.fileId === pv.sourceFileId)!.content).toBe(md);
	});

	it('keeps a file whose variants are all empty as one empty file', () => {
		const rows = [row({ fileId: 'e', language: 'java', content: STARTER_CODE.java }), row({ fileId: 'e', language: 'python', content: '' })];
		const { entries } = splitLanguageVariants(rows);
		expect(entries).toHaveLength(1);
		expect(entries[0].fileId).toBe('e');
	});

	it('re-running is a no-op', () => {
		const once = splitLanguageVariants(legacy()).entries;
		const twice = splitLanguageVariants(once);
		expect(twice.entries).toBe(once);
		expect(twice.report.split).toEqual([]);
	});
});

describe('convertFileLanguage', () => {
	it('keeps the content and renames the extension', () => {
		const files = [row({ fileId: 'a', fileName: 'solve.py', language: 'python', content: 'print(1)' })];
		const next = convertFileLanguage(files, 'a', 'java', { now: 1 });
		expect(next[0]).toMatchObject({ fileName: 'solve.java', language: 'java', content: 'print(1)', lastLanguage: 'java' });
	});

	it('swaps in the new starter when the file is pristine', () => {
		const files = [row({ fileId: 'a', fileName: 'Main.java', language: 'java', content: STARTER_CODE.java })];
		expect(convertFileLanguage(files, 'a', 'python')[0].content).toBe(STARTER_CODE.python);
	});

	it('uses the live editor buffer and a collision suffix', () => {
		const files = [
			row({ fileId: 'a', fileName: 'x.py', language: 'python', content: 'old' }),
			row({ fileId: 'b', fileName: 'x.md', language: 'markdown', content: 'm' }),
			row({ fileId: 'p', type: 'preview', fileName: 'x.py', sourceFileId: 'a', language: 'markdown' })
		];
		const next = convertFileLanguage(files, 'a', 'markdown', { content: 'typed' });
		expect(next[0]).toMatchObject({ fileName: 'x (2).md', content: 'typed' });
		expect(next[2].fileName).toBe('x (2).md');
	});

	it('dedupeName suffixes deterministically', () => {
		expect(dedupeName('notes.py', new Set(['notes.py', 'notes (2).py']))).toBe('notes (3).py');
		expect(dedupeName('Notes.PY', new Set(['notes.py']))).toBe('Notes (2).PY');
	});
});
