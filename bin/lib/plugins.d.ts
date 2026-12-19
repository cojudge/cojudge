export interface PluginManifest {
	id: string;
	name: string;
	version: string;
	description: string;
	minCojudge?: string;
	homepage?: string;
	kind: 'problems' | 'runtime' | 'theme';
	/** Runtime plugins only. */
	language?: string;
	downloads?: Record<string, { url: string; sha256: string; bin: string }>;
	requires?: { id: string; source: string; for: string }[];
}
export interface InstalledPlugin extends PluginManifest {
	dir: string;
	source: string;
	enabled: boolean;
	installedAt: number;
	/** icon.png inside the installed plugin. */
	hasIcon?: boolean;
}
export interface EnabledPlugin {
	id: string;
	problems: string;
	courses: string;
	unprefixed: boolean;
}
export interface CatalogEntry {
	id: string;
	name: string;
	description: string;
	source: string;
	version: string;
	problems?: number;
	kind?: 'problems' | 'runtime' | 'theme';
	thumbnail?: string;
}
export interface ThemeSpec {
	base: 'dark' | 'light';
	label?: string;
	variables: Record<string, string>;
	editor: {
		base: 'vs' | 'vs-dark' | 'hc-black' | 'hc-light';
		rules: { token: string; foreground?: string; background?: string; fontStyle?: string }[];
		colors: Record<string, string>;
	};
}
export interface ThemePlugin extends ThemeSpec {
	id: string;
	name: string;
	label: string;
	version: string;
}
export interface IdOpts {
	userProblemsDir: string;
	bundledProblemsDir: string;
	plugins?: EnabledPlugin[];
}
export const MANIFEST: string;
export const STATE: string;
export const DEFAULT_INDEX_URL: string;
export function getPluginsDir(): string;
export const RUNTIME_LANGUAGES: string[];
export const RUNTIME_DIR: string;
export function platformKey(): string;
export function cojudgeVersion(): string | null;
export function compareVersions(a: string, b: string): number;
export function assertCompatible(manifest: PluginManifest, current?: string | null): void;
export function runtimeBinDir(language: string): string | null;
export function runtimePlugin(language: string): { id: string; name: string; enabled: boolean; bin: string; dir: string } | null;
export function runtimeEnv(language: string, pluginDir: string, binDir: string): NodeJS.ProcessEnv;
export function localRustcArgs(src: string, out: string, platform?: NodeJS.Platform, arch?: string): string[];
export function localCsharpProjectFiles(): Record<string, string>;
export const LOCAL_DOTNET_BUILD_ARGS: string[];
export function cleanDotnetBuildOutput(stdout: string, stderr: string): string;
export function validId(id: unknown): boolean;
export function validateManifest(m: unknown): PluginManifest;
export function listInstalled(): InstalledPlugin[];
export function getInstalled(id: string): InstalledPlugin | null;
export function setEnabled(id: string, enabled: boolean): InstalledPlugin;
export function uninstall(id: string): { id: string };
export const DISABLED_COURSES_FILE: string;
export function getDisabledCoursesPath(): string;
export function listDisabledCourses(): string[];
export function isCourseDisabled(id: string): boolean;
export function setCourseEnabled(id: string, enabled: boolean): { id: string; enabled: boolean };
export const ARCHIVE_RE: RegExp;
export const BUNDLE_EXT: string;
export const OFFLINE_DIR: string;
export const ICON_FILE: string;
export function parseSource(src: string): { kind: 'github'; owner: string; repo: string; ref?: string } | { kind: 'local' | 'archive'; path: string };
export function install(
	src: string,
	opts?: { log?: (msg: string) => void; signal?: AbortSignal; onProgress?: (p: object) => void; recordSource?: string }
): Promise<InstalledPlugin>;
export function pack(
	src: string,
	opts?: { outDir?: string; targets?: string[]; withRequires?: boolean; log?: (msg: string) => void; signal?: AbortSignal; onProgress?: (p: object) => void }
): Promise<string[]>;
export function upgrade(id: string, opts?: { log?: (msg: string) => void }): Promise<InstalledPlugin>;
export function fetchCatalog(): Promise<CatalogEntry[]>;
export const THEME_FILE: string;
export function validateTheme(t: unknown): ThemeSpec;
export function listThemes(): ThemePlugin[];
export function themesCss(themes?: ThemePlugin[]): string;
export function isValidSlug(s: unknown): boolean;
export function parseProblemId(id: unknown): { pluginId: string | null; slug: string } | null;
export function enabledPlugins(): EnabledPlugin[];
export function problemDirCandidates(id: string, opts: IdOpts): { user: string; bases: string[] } | null;
export function listProblemIds(opts: IdOpts): string[];
export function findProblemIdsBySlug(slug: string, opts: IdOpts): string[];
export function qualifyCourseEntry(entry: string, plugin: EnabledPlugin | null): string;
export function pluginForCourse(courseId: string, plugins?: EnabledPlugin[]): EnabledPlugin | null;
export function anyPluginForCourse(courseId: string): { id: string; courses: string } | null;
