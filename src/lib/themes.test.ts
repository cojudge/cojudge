import { describe, expect, it, vi } from 'vitest';

// themes.ts pulls in the settings store, which touches the browser at import
// time; the helpers under test are pure.
vi.mock('$app/environment', () => ({ browser: false }));

import {
	BUILTIN_THEME_IDS,
	effectiveTheme,
	isBuiltinTheme,
	monacoThemeId,
	nextTheme,
	themeBaseOf,
	themeChoices,
	themeLabel,
	type ThemePlugin
} from './themes';

const neon: ThemePlugin = {
	id: 'theme-neon',
	name: 'Neon',
	label: 'Neon',
	version: '1.0.0',
	base: 'dark',
	variables: { '--color-bg': '#06070f' },
	editor: { base: 'vs-dark', rules: [], colors: {} }
};

const paper: ThemePlugin = { ...neon, id: 'theme-paper', name: 'Paper', label: 'Paper', base: 'light' };

describe('theme choices', () => {
	it('lists the built-ins in picker order, then installed packs', () => {
		expect(themeChoices([]).map((c) => c.id)).toEqual(['light', 'dark', 'warm']);
		expect(themeChoices([neon, paper]).map((c) => c.id)).toEqual(['light', 'dark', 'warm', 'theme-neon', 'theme-paper']);
		expect(themeChoices([neon])[3]).toEqual({ id: 'theme-neon', label: 'Neon' });
	});

	it('cycles through every choice and wraps around', () => {
		const all = themeChoices([neon]);
		const seen = [];
		let current = 'light';
		for (let i = 0; i < all.length; i++) {
			current = nextTheme(current, [neon]).id;
			seen.push(current);
		}
		expect(seen).toEqual(['dark', 'warm', 'theme-neon', 'light']);
	});

	it('starts from the first choice when the current one is unknown', () => {
		expect(nextTheme('missing-theme', []).id).toBe('light');
	});
});

describe('theme labels and bases', () => {
	it('knows the built-ins', () => {
		expect(isBuiltinTheme('warm')).toBe(true);
		expect(isBuiltinTheme('theme-neon')).toBe(false);
		expect(themeLabel('warm', [])).toBe('Dark (Warm)');
		expect(themeBaseOf('light', [])).toBe('light');
		expect(themeBaseOf('dark', [])).toBe('dark');
		expect(themeBaseOf('warm', [])).toBe('dark');
	});

	it('uses a pack label and base', () => {
		expect(themeLabel('theme-neon', [neon, paper])).toBe('Neon');
		expect(themeBaseOf('theme-paper', [neon, paper])).toBe('light');
	});

	it('falls back sensibly when the pack is gone', () => {
		// The choice is still stored on a machine without the pack: label falls
		// back to the id and the palette to dark, so the app stays readable.
		expect(themeLabel('theme-neon', [])).toBe('theme-neon');
		expect(themeBaseOf('theme-neon', [])).toBe('dark');
	});

	it('reports the effective theme when the selected pack is gone', () => {
		// Built-ins and installed packs are in effect as stored.
		expect(effectiveTheme('warm', 'dark', [])).toBe('warm');
		expect(effectiveTheme('theme-neon', 'dark', [neon])).toBe('theme-neon');
		expect(effectiveTheme('theme-paper', 'light', [neon, paper])).toBe('theme-paper');
		// Disabled/uninstalled pack: fall back to the stored base builtin so
		// pickers and labels never show the missing id.
		expect(effectiveTheme('theme-neon', 'dark', [])).toBe('dark');
		expect(effectiveTheme('theme-paper', 'light', [])).toBe('light');
		expect(effectiveTheme('theme-paper', undefined, [])).toBe('dark');
	});

	it('only ever reports dark or light as a base', () => {
		for (const id of BUILTIN_THEME_IDS) expect(['dark', 'light']).toContain(themeBaseOf(id, []));
		for (const plugin of [neon, paper]) expect(['dark', 'light']).toContain(themeBaseOf(plugin.id, [neon, paper]));
	});
});

describe('editor themes', () => {
	it('maps built-ins and installed packs to their Monaco theme', () => {
		expect(monacoThemeId('light', [])).toBe('custom-light');
		expect(monacoThemeId('warm', [])).toBe('custom-warm');
		expect(monacoThemeId('theme-neon', [neon])).toBe('custom-theme-neon');
	});

	it('falls back to the dark editor theme when a pack is missing', () => {
		expect(monacoThemeId('theme-neon', [])).toBe('custom-dark');
	});
});
