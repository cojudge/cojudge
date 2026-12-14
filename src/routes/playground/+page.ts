import { browser } from '$app/environment';
import { initPlaygroundServerFiles } from '$lib/stores/playgroundServerFiles';
import type { PageLoad } from './$types';

export const load: PageLoad = async () => {
	if (!browser) return {};
	// Never block the page for long: fall back to the localStorage cache.
	await Promise.race([initPlaygroundServerFiles(), new Promise((r) => setTimeout(r, 4000))]);
	return {};
};
