import { duelsEnabled } from '$lib/server/duelsEnabled';
import { env } from '$env/dynamic/private';
import type { LayoutServerLoad } from './$types';
import { isExamModeEnabled, isExamTampered } from '$lib/server/examMode';
import { listThemes, themesCss } from '$lib/server/plugins';

export const load: LayoutServerLoad = async () => {
	// Installed theme packs. The CSS is injected with the HTML so a selected
	// theme paints correctly on the first frame, with no flash of the base.
	const themes = listThemes();
	return {
		duelsEnabled: duelsEnabled(),
		isDemoSite: env.IS_DEMO_SITE === 'true',
		isExamMode: isExamModeEnabled(),
		examTampered: isExamTampered(),
		themes,
		themesCss: themesCss(themes)
	};
};
