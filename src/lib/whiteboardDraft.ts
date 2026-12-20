export type TextDraft = {
	originalValue: string;
	elementId: string | null;
	x: number;
	y: number;
	value: string;
};

// Keep drafts outside the cloud-synced whiteboard key prefixes.
export function draftPrefix(board: string): string {
	return `cojudge-text-draft:${encodeURIComponent(board)}:`;
}

export function readDraft(raw: string | null): TextDraft | null {
	if (!raw) return null;
	try {
		const draft = JSON.parse(raw);
		if (typeof draft?.value !== 'string' || typeof draft.originalValue !== 'string' ||
			draft.value === draft.originalValue || !Number.isFinite(draft.x) || !Number.isFinite(draft.y) ||
			!(draft.elementId === null || typeof draft.elementId === 'string')) return null;
		return draft;
	} catch {
		return null;
	}
}

// A live editor holds its draft lock. Closing the tab also releases it after a crash.
export function claimDraft(key: string, open: (release: () => void) => boolean): () => void {
	let release: () => void = () => {};
	let cancelled = false;
	const close = () => {
		cancelled = true;
		release();
	};
	if (navigator.locks) {
		void navigator.locks.request(key, { ifAvailable: true }, (lock) => {
			if (!lock || cancelled || !open(close)) return;
			return new Promise<void>((resolve) => { release = resolve; });
		}).catch(() => { if (!cancelled) open(close); });
	} else {
		open(close);
	}
	return close;
}
