// User-chosen background image (#257): picked from a local file and drawn as
// a click-through layer behind the app (cards and panels stay opaque). Device-local: the
// image lives in IndexedDB (too large for localStorage) and the opacity in
// localStorage. Not part of cloud sync or progress backups.
import { writable } from 'svelte/store';

// Plain check instead of $app/environment so the pure helpers stay unit-testable.
const browser = typeof window !== 'undefined' && typeof localStorage !== 'undefined';

export const BACKGROUND_OPACITY_MIN = 0.1;
export const BACKGROUND_OPACITY_MAX = 1;
export const BACKGROUND_OPACITY_DEFAULT = 0.5;
/** Larger files would bloat IndexedDB and slow down the first paint. */
export const BACKGROUND_MAX_BYTES = 10 * 1024 * 1024;
export const BACKGROUND_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

const SETTINGS_KEY = 'background-settings';
const DB_NAME = 'cojudge-background';
const STORE_NAME = 'background';
const RECORD_ID = 'current';

export type BackgroundState = {
    /** data: URL of the chosen image, or null for no background. */
    image: string | null;
    opacity: number;
};

export function normalizeBackgroundOpacity(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) return BACKGROUND_OPACITY_DEFAULT;
    return Math.min(BACKGROUND_OPACITY_MAX, Math.max(BACKGROUND_OPACITY_MIN, value));
}

/** Returns an error message, or null when the file can be used. */
export function validateBackgroundFile(file: { type: string; size: number }): string | null {
    if (!BACKGROUND_ACCEPT.split(',').includes(file.type)) return 'Choose a PNG, JPEG, WebP or GIF image.';
    if (file.size > BACKGROUND_MAX_BYTES) return 'Image is larger than 10 MB.';
    return null;
}

function readStoredOpacity(): number {
    try {
        return normalizeBackgroundOpacity(JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null')?.opacity);
    } catch {
        return BACKGROUND_OPACITY_DEFAULT;
    }
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise;
    const promise = new Promise<IDBDatabase>((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(new Error('IndexedDB is not available'));
            return;
        }
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
            if (!request.result.objectStoreNames.contains(STORE_NAME)) {
                request.result.createObjectStore(STORE_NAME);
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
    });
    dbPromise = promise;
    promise.catch(() => { dbPromise = null; });
    return promise;
}

async function idb<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await openDb();
    return new Promise<T>((resolve, reject) => {
        const request = fn(db.transaction(STORE_NAME, mode).objectStore(STORE_NAME));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

const backgroundImage = writable<BackgroundState>({
    image: null,
    opacity: browser ? readStoredOpacity() : BACKGROUND_OPACITY_DEFAULT
});

if (browser) {
    void idb<unknown>('readonly', (store) => store.get(RECORD_ID))
        .then((value) => {
            if (typeof value === 'string' && value.startsWith('data:image/')) {
                backgroundImage.update((state) => ({ ...state, image: value }));
            }
        })
        .catch(() => {
            // No IndexedDB (private mode etc.): simply no background.
        });
}

export function setBackgroundOpacity(opacity: number): void {
    const value = normalizeBackgroundOpacity(opacity);
    backgroundImage.update((state) => ({ ...state, opacity: value }));
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ opacity: value }));
    } catch {
        // Quota or disabled storage: keep the in-memory value.
    }
}

function readAsDataUrl(file: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
        reader.readAsDataURL(file);
    });
}

/** Stores the file as the background. Throws with a user-facing message. */
export async function setBackgroundImage(file: File): Promise<void> {
    const problem = validateBackgroundFile(file);
    if (problem) throw new Error(problem);
    const dataUrl = await readAsDataUrl(file);
    try {
        await idb('readwrite', (store) => store.put(dataUrl, RECORD_ID));
    } catch {
        throw new Error('Could not save the image in this browser.');
    }
    backgroundImage.update((state) => ({ ...state, image: dataUrl }));
}

export async function clearBackgroundImage(): Promise<void> {
    backgroundImage.update((state) => ({ ...state, image: null }));
    try {
        await idb('readwrite', (store) => store.delete(RECORD_ID));
    } catch {
        // Nothing stored.
    }
}

export default backgroundImage;
