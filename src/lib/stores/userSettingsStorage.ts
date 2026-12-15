import { browser } from '$app/environment';
import type { ProgrammingLanguage } from '$lib/utils/util';
import { writable } from 'svelte/store';
import { writeProgressStorageItem } from '$lib/progressBackup';

export type ThemeChoice = 'dark' | 'warm' | 'light';

export const THEME_CHOICES: readonly ThemeChoice[] = ['light', 'warm', 'dark'];

/** Warm is a dark palette too; use this instead of comparing against 'dark'. */
export function isDarkTheme(theme: ThemeChoice | undefined | null): boolean {
    return theme === 'dark' || theme === 'warm';
}

export type ActivePanel = 'explorer' | 'search' | null;

export type EditorIndentation = '2-spaces' | '4-spaces' | 'tab';

export interface UserSettings {
    preferredLanguage: ProgrammingLanguage;
    playgroundPreferredLanguage: ProgrammingLanguage;
    editorFontSize: number;
    theme: ThemeChoice;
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
    const rawTheme = (input?.theme ?? defaultUserSettings.theme) as ThemeChoice;
    const theme: ThemeChoice = THEME_CHOICES.includes(rawTheme) ? rawTheme : 'light';
    const vimMode = input?.vimMode === 'on' ? 'on' : 'off';
    const editorIndentation = normalizeEditorIndentation(input?.editorIndentation);
    const isSidebarOpen = typeof input?.isSidebarOpen === 'boolean' ? input.isSidebarOpen : defaultUserSettings.isSidebarOpen;
    const validPanels: ActivePanel[] = ['explorer', 'search', null];
    const activePanel = validPanels.includes(input?.activePanel as ActivePanel) ? input.activePanel as ActivePanel : defaultUserSettings.activePanel;
    const autoHideActivityBar = typeof input?.autoHideActivityBar === 'boolean' ? input.autoHideActivityBar : defaultUserSettings.autoHideActivityBar;
    return { preferredLanguage, playgroundPreferredLanguage, editorFontSize, theme, vimMode, editorIndentation, isSidebarOpen, activePanel, autoHideActivityBar };
}

// Load initial settings from localStorage if available
const initialSettings: UserSettings = browser
    ? normalizeUserSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'))
    : defaultUserSettings;

const userSettingsStorage = writable<UserSettings>(initialSettings);

function applyTheme(theme: ThemeChoice) {
    const root = document.documentElement;
    // data-theme stays dark/light so existing [data-theme='dark'] selectors
    // cover both dark palettes; data-palette selects the warm variant.
    root.dataset.theme = isDarkTheme(theme) ? 'dark' : 'light';
    if (theme === 'warm') root.dataset.palette = 'warm';
    else delete root.dataset.palette;
}

// Persist changes to localStorage in the browser
if (browser) {
    applyTheme(initialSettings.theme);
    userSettingsStorage.subscribe((value) => {
        if (!writeProgressStorageItem(localStorage, STORAGE_KEY, JSON.stringify(value))) return;
        applyTheme(value.theme);
    });
}

export default userSettingsStorage;
