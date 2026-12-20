import { afterEach, describe, expect, it, vi } from 'vitest';
import { claimDraft, draftPrefix, readDraft } from './whiteboardDraft';
import { isProgressStorageKey } from './progressBackup';

const draft = { x: 12, y: 35, elementId: 'shape', originalValue: 'old', value: 'new' };

describe('whiteboard drafts', () => {
	afterEach(() => { vi.unstubAllGlobals(); });

	it('isolates shared boards and keeps drafts out of cloud snapshots', () => {
		const main = draftPrefix('cojudge-whiteboard-v1');
		const shared = draftPrefix('cojudge-whiteboard-v1:share:abc');
		expect(shared.startsWith(main)).toBe(false);
		for (const key of [main, shared]) expect(isProgressStorageKey(key + 'id', { cloud: true })).toBe(false);
	});

	it('restores new notes and edits, including a cleared label', () => {
		for (const edit of [draft, { ...draft, value: '' }, { ...draft, elementId: null, originalValue: '' }]) {
			expect(readDraft(JSON.stringify(edit))).toEqual(edit);
		}
	});

	it('ignores missing, corrupt, unchanged and invalid drafts', () => {
		for (const raw of [null, '{', 'null', '{}', JSON.stringify({ ...draft, x: null }),
			JSON.stringify({ ...draft, value: 'old' })]) expect(readDraft(raw)).toBeNull();
	});

	it('keeps a live draft locked until its editor closes', async () => {
		const held = new Set<string>();
		vi.stubGlobal('navigator', { locks: {
			async request(key: string, options: LockOptions, callback: (lock: object | null) => unknown) {
				expect(options.ifAvailable).toBe(true);
				if (held.has(key)) return callback(null);
				held.add(key);
				await callback({});
				held.delete(key);
			}
		} });
		const open = vi.fn(() => true);
		const close = claimDraft('draft', open);
		claimDraft('draft', open);
		expect(open).toHaveBeenCalledTimes(1);
		close();
		await Promise.resolve();
		claimDraft('draft', open)();
		expect(open).toHaveBeenCalledTimes(2);
	});
});
