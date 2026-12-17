/**
 * Themes: the three built-ins plus any installed theme pack.
 *
 * A theme pack (plugin kind "theme") ships `theme.json`: a base (dark/light),
 * CSS variable overrides and a Monaco theme. The app only reads validated
 * data, so no CSS or JS from a plugin ever runs. Adding a theme no longer
 * means editing this file, app.css, app.html, the editor and the pickers.
 */
import { writable } from 'svelte/store';
import userSettingsStorage, { type ThemeBase } from '$lib/stores/userSettingsStorage';

export type { ThemeBase };

export interface MonacoThemeSpec {
	base: 'vs' | 'vs-dark' | 'hc-black' | 'hc-light';
	rules: {
		token: string;
		foreground?: string;
		background?: string;
		fontStyle?: string;
	}[];
	colors: Record<string, string>;
}

/** An installed, enabled theme pack as sent by the server. */
export interface ThemePlugin {
	id: string;
	name: string;
	label: string;
	version: string;
	base: ThemeBase;
	variables: Record<string, string>;
	editor: MonacoThemeSpec;
}

/** Built-ins in picker order; packs are appended after these. */
export const BUILTIN_THEME_IDS = ['light', 'dark', 'warm'] as const;
export type BuiltinThemeId = (typeof BUILTIN_THEME_IDS)[number];

/** Labels for the built-ins; packs carry their own `label`. */
export const BUILTIN_THEME_LABELS: Record<BuiltinThemeId, string> = {
	light: 'Light',
	dark: 'Dark',
	warm: 'Dark (Warm)'
};

export const BUILTIN_THEME_BASES: Record<BuiltinThemeId, ThemeBase> = {
	light: 'light',
	dark: 'dark',
	warm: 'dark'
};

/** Editor colours for the built-ins (the CSS side lives in app.css). */
export const BUILTIN_THEME_SPECS: Record<BuiltinThemeId, MonacoThemeSpec> = {
	light: {
		base: 'vs',
		rules: [
			{ token: 'comment', foreground: '66cc00' },
			{ token: 'keyword', foreground: 'd48f43' },
			{ token: 'number', foreground: '047857' },
			{ token: 'string', foreground: 'b45309' }
		],
		colors: {
			'editor.background': '#f8fafc',
			'editor.foreground': '#1f2937',
			'editorGutter.background': '#f1f5f9',
			'editorLineNumber.foreground': '#94a3b8',
			'editorLineNumber.activeForeground': '#475569',
			'editorCursor.foreground': '#d48f43',
			'editor.selectionBackground': '#d48f4330',
			'editor.lineHighlightBackground': '#f1f5f9'
		}
	},
	dark: {
		base: 'vs-dark',
		rules: [
			{ token: 'comment', foreground: 'b2ff66' },
			{ token: 'keyword', foreground: 'd48f43' },
			{ token: 'number', foreground: '8aac55' },
			{ token: 'string', foreground: 'ce9178' }
		],
		colors: {
			'editor.background': '#1a1b1e',
			'editor.foreground': '#f0f0f0',
			'editorGutter.background': '#1a1b1e',
			'editorLineNumber.foreground': '#858585',
			'editorLineNumber.activeForeground': '#c5c5c5',
			'editorCursor.foreground': '#42c882',
			'editor.selectionBackground': '#ffffff20',
			'editor.lineHighlightBackground': '#ffffff10'
		}
	},
	warm: {
		base: 'vs-dark',
		rules: [
			{ token: 'comment', foreground: 'b2ff66' },
			{ token: 'keyword', foreground: 'd48f43' },
			{ token: 'number', foreground: '8aac55' },
			{ token: 'string', foreground: 'ce9178' }
		],
		colors: {
			'editor.background': '#3a302e',
			'editor.foreground': '#f0f0f0',
			'editorGutter.background': '#3a302e',
			'editorLineNumber.foreground': '#858585',
			'editorLineNumber.activeForeground': '#c5c5c5',
			'editorCursor.foreground': '#42c882',
			'editor.selectionBackground': '#ffffff20',
			'editor.lineHighlightBackground': '#ffffff10'
		}
	}
};

/** Installed theme packs, filled from the root layout's server data. */
export const themePlugins = writable<ThemePlugin[]>([]);

export function isBuiltinTheme(id: string | undefined | null): id is BuiltinThemeId {
	return !!id && (BUILTIN_THEME_IDS as readonly string[]).includes(id);
}

/** Display label for a theme choice (falls back to the id). */
export function themeLabel(id: string, plugins: ThemePlugin[]): string {
	if (isBuiltinTheme(id)) return BUILTIN_THEME_LABELS[id];
	return plugins.find((p) => p.id === id)?.label || id;
}

/** Whether the choice sits on a dark base (plugin themes carry their own). */
export function themeBaseOf(id: string, plugins: ThemePlugin[]): ThemeBase {
	if (isBuiltinTheme(id)) return BUILTIN_THEME_BASES[id];
	return plugins.find((p) => p.id === id)?.base || 'dark';
}

/**
 * The theme actually in effect for a stored choice. When the selected pack
 * is disabled or uninstalled it is absent from `plugins`, so the app paints
 * its stored base instead — labels and picker values must show that base
 * builtin rather than the missing id (a blank select, a raw id in menus).
 * The stored choice itself is left alone, so re-enabling the pack (or
 * reinstalling it) restores it everywhere.
 */
export function effectiveTheme(id: string, base: ThemeBase | undefined, plugins: ThemePlugin[]): string {
	if (isBuiltinTheme(id) || plugins.some((p) => p.id === id)) return id;
	return base === 'light' ? 'light' : 'dark';
}

/** Every choice the pickers offer, built-ins first, then packs by name. */
export function themeChoices(plugins: ThemePlugin[]): { id: string; label: string }[] {
	return [
		...BUILTIN_THEME_IDS.map((id) => ({ id, label: BUILTIN_THEME_LABELS[id] })),
		...plugins.map((p) => ({ id: p.id, label: p.label }))
	];
}

/** The theme after `current` in the picker order (wraps around). */
export function nextTheme(current: string, plugins: ThemePlugin[]): { id: string; label: string } {
	const all = themeChoices(plugins);
	const i = all.findIndex((t) => t.id === current);
	return all[(i + 1) % all.length] ?? all[0];
}

/** Monaco theme id for a choice; falls back to dark when a pack is gone. */
export function monacoThemeId(id: string, plugins: ThemePlugin[] = []): string {
	if (isBuiltinTheme(id) || plugins.some((p) => p.id === id)) return `custom-${id}`;
	return 'custom-dark';
}

/**
 * Persist `theme` (and the base needed to paint before the plugin list is
 * loaded, e.g. in app.html). `themeBase` also lets a disabled pack fall back
 * to the right dark/light palette instead of snapping to light.
 */
export function selectTheme(id: string, plugins: ThemePlugin[]): void {
	userSettingsStorage.update((s) => ({ ...s, theme: id, themeBase: themeBaseOf(id, plugins) }));
}
