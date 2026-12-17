import { browser } from '$app/environment';
import type { ProgrammingLanguage } from '$lib/utils/util';
import { writable } from 'svelte/store';
import { writeProgressStorageItem } from '$lib/progressBackup';

/**
 * A theme choice: a built-in id or the id of an installed theme pack
 * (`kind: "theme"` plugin, validated as a plugin id).
 */
export type ThemeChoice = string;

export type ThemeBase = 'dark' | 'light';

/** Built-in themes, in picker order. Packs are appended after these. */
export const THEME_CHOICES = ['light', 'dark', 'warm'] as const;

/** Plugin ids double as theme ids (lowercase letters, digits and dashes). */
const PLUGIN_THEME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function isThemeId(value: unknown): value is ThemeChoice {
    if (typeof value !== 'string') return false;
    return (THEME_CHOICES as readonly string[]).includes(value) || PLUGIN_THEME_RE.test(value);
}

/** Themes with a light base; every other choice is dark. */
export function builtinThemeBase(theme: ThemeChoice): ThemeBase {
    return theme === 'light' ? 'light' : 'dark';
}

/**
 * Warm is a dark palette too; theme packs carry their own base, stored as
 * `themeBase` so it is known before the plugin list has loaded.
 */
export function isDarkTheme(theme: ThemeChoice | undefined | null, themeBase?: ThemeBase): boolean {
    if (theme === 'light') return false;
    if (theme === 'dark' || theme === 'warm') return true;
    return themeBase !== 'light';
}

export type ActivePanel = 'explorer' | 'search' | null;

export type EditorIndentation = '2-spaces' | '4-spaces' | 'tab';

export interface UserSettings {
    preferredLanguage: ProgrammingLanguage;
    playgroundPreferredLanguage: ProgrammingLanguage;
    editorFontSize: number;
    theme: ThemeChoice;
    /** Base palette of `theme`; lets plugin themes paint before their CSS is known. */
    themeBase: ThemeBase;
    vimMode: 'off' | 'on';
    editorIndentation: EditorIndentation;
    isSidebarOpen: boolean;
    activePanel: ActivePanel;
    autoHideActivityBar: boolean;
}

export function indentationToMonaco(indentation: EditorIndentation): { tabSize: number; insertSpaces: boolean } {
    if (indentation === '2-spaces') return { tabSize: 2, insertSpaces: true };
    if (indentation === 'tab') return { tabSize: 4, insertSpaces: false };
    return { tabSize: 4, insertSpaces: true };
}

const STORAGE_KEY = 'user-settings';

export const defaultUserSettings: UserSettings = {
    preferredLanguage: 'java',
    playgroundPreferredLanguage: 'java',
    editorFontSize: 14,
    theme: 'light',
    themeBase: 'light',
    vimMode: 'off',
    editorIndentation: '4-spaces',
    isSidebarOpen: true,
    activePanel: 'explorer',
    autoHideActivityBar: false,
};

export function normalizeEditorIndentation(input: unknown): EditorIndentation {
    if (input === '2-spaces' || input === '4-spaces' || input === 'tab') return input;
    return defaultUserSettings.editorIndentation;
}

export function normalizeUserSettings(input: any): UserSettings {
    const preferredLanguage = (input?.preferredLanguage ?? defaultUserSettings.preferredLanguage) as ProgrammingLanguage;
    const playgroundPreferredLanguage = (input?.playgroundPreferredLanguage ?? defaultUserSettings.playgroundPreferredLanguage) as ProgrammingLanguage;
    const rawSize = input?.editorFontSize;
    const size = typeof rawSize === 'number' ? rawSize : defaultUserSettings.editorFontSize;
    const editorFontSize = Math.min(24, Math.max(12, size));
    const rawTheme = input?.theme;
    const theme: ThemeChoice = isThemeId(rawTheme) ? rawTheme : defaultUserSettings.theme;
    const rawBase = input?.themeBase;
    const themeBase: ThemeBase = rawBase === 'light' || rawBase === 'dark' ? rawBase : builtinThemeBase(theme);
    const vimMode = input?.vimMode === 'on' ? 'on' : 'off';
    const editorIndentation = normalizeEditorIndentation(input?.editorIndentation);
    const isSidebarOpen = typeof input?.isSidebarOpen === 'boolean' ? input.isSidebarOpen : defaultUserSettings.isSidebarOpen;
    const validPanels: ActivePanel[] = ['explorer', 'search', null];
    const activePanel = validPanels.includes(input?.activePanel as ActivePanel) ? input.activePanel as ActivePanel : defaultUserSettings.activePanel;
    const autoHideActivityBar = typeof input?.autoHideActivityBar === 'boolean' ? input.autoHideActivityBar : defaultUserSettings.autoHideActivityBar;
    return { preferredLanguage, playgroundPreferredLanguage, editorFontSize, theme, themeBase, vimMode, editorIndentation, isSidebarOpen, activePanel, autoHideActivityBar };
}

// Load initial settings from localStorage if available
const initialSettings: UserSettings = browser
    ? normalizeUserSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'))
    : defaultUserSettings;

const userSettingsStorage = writable<UserSettings>(initialSettings);

function applyTheme(theme: ThemeChoice, themeBase?: ThemeBase) {
    const root = document.documentElement;
    // data-theme stays dark/light so existing [data-theme='dark'] selectors
    // cover every dark palette; data-palette selects the variant (warm, or an
    // installed theme pack) and its CSS is injected from theme.json.
    const mode = isDarkTheme(theme, themeBase) ? 'dark' : 'light';
    root.dataset.theme = mode;
    if (theme === 'light' || theme === 'dark') delete root.dataset.palette;
    else root.dataset.palette = theme;
    syncNativeWindowTheme(mode);
}

let nativeWindowTheme: 'dark' | 'light' | null = null;

/**
 * Desktop app: match the native window chrome (Windows title bar, macOS
 * traffic-light contrast) to the theme instead of the OS appearance.
 */
function syncNativeWindowTheme(mode: 'dark' | 'light') {
    if (mode === nativeWindowTheme) return;
    if (!(window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__) return;
    nativeWindowTheme = mode;
    void import('@tauri-apps/api/window')
        .then(({ getCurrentWindow }) => getCurrentWindow().setTheme(mode))
        .catch(() => {
            // Older desktop builds lack the permission; the OS appearance stays.
        });
}

// Persist changes to localStorage in the browser
if (browser) {
    applyTheme(initialSettings.theme, initialSettings.themeBase);
    userSettingsStorage.subscribe((value) => {
        // Apply even while a cloud restore defers the write: otherwise a
        // stuck restore leaves theme changes invisible until reload.
        applyTheme(value.theme, value.themeBase);
        // A throwing setItem (quota exceeded) must not escape: Svelte would
        // skip every later subscriber, freezing labels like "Theme: …".
        try {
            writeProgressStorageItem(localStorage, STORAGE_KEY, JSON.stringify(value));
        } catch (error) {
            console.warn('Could not save settings to localStorage', error);
        }
    });
}

export default userSettingsStorage;
