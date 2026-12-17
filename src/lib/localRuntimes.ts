/** Languages with an official runtime plugin (runs without Docker), by plugin id. */
export const LOCAL_RUNTIME_PLUGINS: Record<string, string> = {
    java: 'runtime-java',
    cpp: 'runtime-cpp',
    python: 'runtime-python',
    php: 'runtime-php',
    typescript: 'runtime-typescript'
};

/** Plugins page URL that opens Explore and highlights `pluginId`. */
export function exploreRuntimeUrl(pluginId: string): string {
    return `/plugins?tab=explore&highlight=${encodeURIComponent(pluginId)}`;
}
