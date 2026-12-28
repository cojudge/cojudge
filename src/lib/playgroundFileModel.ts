/**
 * Playground file model: one file = one language = one real file on disk.
 *
 * Older versions stored a "file" as several rows sharing one fileId, one per
 * language variant, with `lastLanguage` marking the visible one. Switching
 * language then hid the content until you switched back.
 * `splitLanguageVariants` converts such rows into independent sibling files.
 */
import type { FileEntry } from './stores/fileStore';
import type { ProgrammingLanguage } from './utils/util';

export const STARTER_CODE: Record<ProgrammingLanguage, string> = {
	java: `public class Main {
    public static void main(String[] args) {
        // your code goes here
    }
}`,
	python: `# your code goes here`,
	cpp: `#include <iostream>
using namespace std;

int main() {
    // your code goes here
    return 0;
}`,
	csharp: `using System;

class Program
{
    static void Main()
    {
        // your code goes here
    }
}`,
	rust: `fn main() {
    // your code goes here
}`,
	go: `package main

func main() {
    // your code goes here
}`,
	typescript: `// your code goes here`,
	php: `<?php
// your code goes here
echo "hello\\n";`,
	plaintext: ``,
	sql: ``,
	markdown: ``
};

export const LANGUAGE_FILE_EXTENSIONS: Record<ProgrammingLanguage, string> = {
	java: '.java',
	python: '.py',
	cpp: '.cpp',
	csharp: '.cs',
	rust: '.rs',
	go: '.go',
	typescript: '.ts',
	php: '.php',
	plaintext: '.txt',
	sql: '.sql',
	markdown: '.md'
};

const EXT_TO_LANGUAGE: Record<string, ProgrammingLanguage> = {
	'.java': 'java',
	'.py': 'python',
	'.cpp': 'cpp',
	'.cc': 'cpp',
	'.cxx': 'cpp',
	'.c': 'cpp',
	'.h': 'cpp',
	'.hpp': 'cpp',
	'.cs': 'csharp',
	'.rs': 'rust',
	'.go': 'go',
	'.ts': 'typescript',
	'.js': 'typescript',
	'.jsx': 'typescript',
	'.tsx': 'typescript',
	'.mjs': 'typescript',
	'.cjs': 'typescript',
	'.php': 'php',
	'.md': 'markdown',
	'.markdown': 'markdown',
	'.txt': 'plaintext'
};

/** Language implied by a known extension, or null. */
export function inferLanguageFromExtension(fileName: string): ProgrammingLanguage | null {
	const dot = fileName.lastIndexOf('.');
	if (dot === -1 || dot === fileName.length - 1) return null;
	return EXT_TO_LANGUAGE[fileName.slice(dot).toLowerCase()] ?? null;
}

/** Name without a known language extension. */
export function stripKnownExtension(fileName: string): string {
	const dot = fileName.lastIndexOf('.');
	if (dot > 0 && inferLanguageFromExtension(fileName)) return fileName.slice(0, dot);
	return fileName;
}

/** `<base><ext>` for the language, replacing a known extension if present. */
export function nameForLanguage(fileName: string, lang: ProgrammingLanguage): string {
	const base = stripKnownExtension((fileName || '').trim()) || 'untitled';
	return `${base}${LANGUAGE_FILE_EXTENSIONS[lang] ?? ''}`;
}

/** `notes.py` → `notes (2).py` → `notes (3).py` until not in `taken` (case-insensitive). */
export function dedupeName(name: string, taken: Set<string>): string {
	const dot = name.lastIndexOf('.');
	const base = dot > 0 ? name.slice(0, dot) : name;
	const ext = dot > 0 ? name.slice(dot) : '';
	for (let n = 1; ; n++) {
		const candidate = n === 1 ? name : `${base} (${n})${ext}`;
		if (!taken.has(candidate.toLowerCase())) return candidate;
	}
}

function normalize(content: string | undefined | null): string {
	return (content ?? '').replace(/\r\n/g, '\n').trim();
}

/** Empty or untouched starter code. */
export function isPristine(entry: Pick<FileEntry, 'content' | 'language'>): boolean {
	const c = normalize(entry.content);
	return c === '' || c === normalize(STARTER_CODE[entry.language as ProgrammingLanguage] ?? '');
}

const isEditorRow = (e: FileEntry) => !e.type || e.type === 'editor';

/** Deterministic id for a split-off variant: re-runs and two tabs agree. */
export function variantFileId(fileId: string, language: string): string {
	return `${fileId}-${language}`;
}

export type SplitReport = {
	/** fileIds that had more than one language row. */
	split: string[];
	/** New sibling files created: new fileId → original fileId. */
	created: Record<string, string>;
	/** Dropped empty/pristine rows: `${fileId}::${language}`. */
	dropped: string[];
};

/**
 * Convert legacy multi-language rows to one row per fileId. Content is
 * copied verbatim. Idempotent: input with one row per fileId is returned
 * unchanged (same array contents, same order).
 */
export function splitLanguageVariants(entries: FileEntry[]): { entries: FileEntry[]; report: SplitReport } {
	const report: SplitReport = { split: [], created: {}, dropped: [] };
	const groups = new Map<string, FileEntry[]>();
	for (const e of entries) {
		if (!isEditorRow(e)) continue;
		const g = groups.get(e.fileId);
		if (g) g.push(e);
		else groups.set(e.fileId, [e]);
	}
	if (![...groups.values()].some((g) => g.length > 1)) return { entries, report };

	// Names already used per folder (case-insensitive), for collision suffixes.
	const takenByFolder = new Map<string, Set<string>>();
	const taken = (parentId: string | null | undefined) => {
		const k = parentId ?? '';
		if (!takenByFolder.has(k)) takenByFolder.set(k, new Set());
		return takenByFolder.get(k)!;
	};
	for (const e of entries) {
		if (e.type === 'preview') continue;
		const g = groups.get(e.fileId);
		if (g && g.length > 1) continue; // decided below
		taken(e.parentId).add(e.fileName.toLowerCase());
	}

	const replacement = new Map<string, FileEntry[]>(); // original fileId → new rows
	const markdownHolder = new Map<string, string>(); // original fileId → fileId holding markdown
	const emitted = new Set<string>();

	for (const [fileId, rows] of groups) {
		if (rows.length < 2) continue;
		report.split.push(fileId);
		const meaningful = rows.filter((r) => !isPristine(r));
		for (const r of rows) if (isPristine(r)) report.dropped.push(`${fileId}::${r.language}`);

		const byRecency = [...meaningful].sort((a, b) => (b.lastUpdated ?? 0) - (a.lastUpdated ?? 0));
		const last = rows.find((r) => r.lastLanguage)?.lastLanguage;
		const primary =
			meaningful.find((r) => r.language === last) ??
			byRecency[0] ??
			// Nothing meaningful at all: keep the shown (or first) row as an empty file.
			rows.find((r) => r.language === last) ??
			rows[0];
		if (!meaningful.includes(primary)) report.dropped = report.dropped.filter((d) => d !== `${fileId}::${primary.language}`);

		const parentTaken = taken(primary.parentId);
		const keepName =
			!inferLanguageFromExtension(primary.fileName) ||
			inferLanguageFromExtension(primary.fileName) === primary.language;
		const primaryName = dedupeName(
			keepName ? primary.fileName : nameForLanguage(primary.fileName, primary.language as ProgrammingLanguage),
			parentTaken
		);
		parentTaken.add(primaryName.toLowerCase());
		const out: FileEntry[] = [{ ...primary, fileName: primaryName, lastLanguage: primary.language }];

		const others = meaningful.filter((r) => r !== primary).sort((a, b) => byRecency.indexOf(a) - byRecency.indexOf(b));
		others.forEach((r, i) => {
			const id = variantFileId(fileId, r.language);
			const name = dedupeName(nameForLanguage(primary.fileName, r.language as ProgrammingLanguage), parentTaken);
			parentTaken.add(name.toLowerCase());
			report.created[id] = fileId;
			const { shareId: _s, lastSharedContent: _l, ...rest } = r;
			out.push({
				...rest,
				fileId: id,
				fileName: name,
				lastLanguage: r.language,
				parentId: primary.parentId ?? null,
				order: typeof primary.order === 'number' ? primary.order + (i + 1) / 1000 : primary.order,
				isOpen: false,
				isActive: false
			});
		});
		const md = out.find((r) => r.language === 'markdown');
		if (md) markdownHolder.set(fileId, md.fileId);
		replacement.set(fileId, out);
	}

	const result: FileEntry[] = [];
	for (const e of entries) {
		const rep = isEditorRow(e) ? replacement.get(e.fileId) : undefined;
		if (rep) {
			if (!emitted.has(e.fileId)) {
				emitted.add(e.fileId);
				result.push(...rep);
			}
			continue;
		}
		if (e.type === 'preview' && e.sourceFileId && markdownHolder.has(e.sourceFileId)) {
			result.push({ ...e, sourceFileId: markdownHolder.get(e.sourceFileId) });
			continue;
		}
		result.push(e);
	}
	return { entries: result, report };
}

/**
 * Switch one file's language: keep its content (unless it is empty or the
 * pristine starter, which is swapped for the new starter) and rename the
 * extension. Returns the new entries array (input not mutated).
 */
export function convertFileLanguage(
	entries: FileEntry[],
	fileId: string,
	lang: ProgrammingLanguage,
	opts: { content?: string; fileName?: string; now?: number } = {}
): FileEntry[] {
	const row = entries.find((e) => e.fileId === fileId && isEditorRow(e));
	const now = opts.now ?? Date.now();
	const baseName = opts.fileName ?? row?.fileName ?? 'untitled';
	const taken = new Set(
		entries
			.filter((e) => e.fileId !== fileId && e.type !== 'preview' && (e.parentId ?? null) === (row?.parentId ?? null))
			.map((e) => e.fileName.toLowerCase())
	);
	// An explicit name that already carries this language's extension (e.g.
	// a rename to notes.markdown) is kept as typed.
	const desired =
		opts.fileName && inferLanguageFromExtension(opts.fileName) === lang ? opts.fileName : nameForLanguage(baseName, lang);
	const newName = dedupeName(desired, taken);
	if (!row) return entries;
	const content = opts.content ?? row.content;
	const nextContent = isPristine({ content, language: row.language }) ? STARTER_CODE[lang] ?? '' : content;
	return entries.map((e) => {
		if (e.fileId === fileId && isEditorRow(e)) {
			return { ...e, language: lang, lastLanguage: lang, fileName: newName, content: nextContent, lastUpdated: now };
		}
		if (e.type === 'preview' && e.sourceFileId === fileId) return { ...e, fileName: newName };
		return e;
	});
}
