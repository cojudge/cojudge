import { get } from 'svelte/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { writeProgressStorageItem } from './progressBackup';
import { markSaved, saveStatus } from './stores/saveStatus';

const failing = (name: string) => ({
	setItem: () => {
		throw Object.assign(new Error('nope'), { name });
	}
});

describe('writing progress when browser storage is full', () => {
	beforeEach(() => {
		saveStatus.set('idle');
		vi.spyOn(console, 'warn').mockImplementation(() => {});
	});

	it('reports the failure instead of throwing into the page', () => {
		expect(writeProgressStorageItem(failing('QuotaExceededError'), 'testcases', '{}')).toBe(false);
		expect(get(saveStatus)).toBe('failed');
	});

	it('does not let an earlier pending save claim "saved" afterwards', () => {
		saveStatus.set('saving');
		writeProgressStorageItem(failing('QuotaExceededError'), 'files', '{}');
		markSaved();
		expect(get(saveStatus)).toBe('failed');
	});

	it('still throws unrelated errors', () => {
		expect(() => writeProgressStorageItem(failing('SecurityError'), 'files', '{}')).toThrow('nope');
	});

	it('writes normally when there is room', () => {
		const setItem = vi.fn();
		expect(writeProgressStorageItem({ setItem }, 'files', '{}')).toBe(true);
		expect(setItem).toHaveBeenCalledWith('files', '{}');
	});
});
