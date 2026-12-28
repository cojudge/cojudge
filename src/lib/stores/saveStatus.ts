import { writable } from 'svelte/store';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'failed';

export const saveStatus = writable<SaveStatus>('idle');

let timeout: any;

/** Finish a save, unless a later write failed in the meantime. */
export function markSaved() {
    saveStatus.update((status) => (status === 'saving' ? 'saved' : status));
}

export function triggerSave() {
    saveStatus.set('saving');
    if (timeout) clearTimeout(timeout);
    timeout = setTimeout(() => {
        markSaved();
    }, 500);
}
