import type { Dirent } from 'node:fs';
import fs from 'node:fs/promises';

/**
 * Bulk content reads (every problem's metadata, the seed scan) used to start
 * all at once. Node opens every file before it reads the first one, so a few
 * problem packs meant thousands of open files, and past the process limit
 * reads fail with EMFILE. Callers saw that as "file missing", so problems and
 * whole courses vanished from the home page at random.
 *
 * Only wrap single file operations: a wrapped call that waits for another
 * wrapped call could deadlock once every slot is taken.
 */
const MAX_OPEN_FILES = 32;
const RETRY_DELAYS_MS = [10, 25, 50, 100, 200, 400];

let active = 0;
const waiting: Array<() => void> = [];

/** The process or the system is out of file handles; says nothing about the file. */
export function isOutOfFileHandles(error: unknown): boolean {
	const code = (error as NodeJS.ErrnoException | null)?.code;
	return code === 'EMFILE' || code === 'ENFILE';
}

/** Run one file operation in a limited slot, retrying while handles are exhausted. */
export async function withFileSlot<T>(operation: () => Promise<T>): Promise<T> {
	// A finishing call hands its slot straight to the next waiter.
	if (active >= MAX_OPEN_FILES) await new Promise<void>((resolve) => waiting.push(resolve));
	else active++;
	try {
		for (let attempt = 0; ; attempt++) {
			try {
				return await operation();
			} catch (error) {
				if (!isOutOfFileHandles(error) || attempt >= RETRY_DELAYS_MS.length) throw error;
				await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
			}
		}
	} finally {
		const next = waiting.shift();
		if (next) next();
		else active--;
	}
}

/**
 * Directory entries, or [] when the directory is missing or unreadable.
 * Running out of file handles throws: it must not look like an empty folder.
 */
export async function readDirEntries(dir: string): Promise<Dirent[]> {
	try {
		return await withFileSlot(() => fs.readdir(dir, { withFileTypes: true }));
	} catch (error) {
		if (isOutOfFileHandles(error)) throw error;
		return [];
	}
}
