/** Languages with an official runtime plugin (runs without Docker), by plugin id. */
export const LOCAL_RUNTIME_PLUGINS: Record<string, string> = {
    java: 'runtime-java',
    sql: 'runtime-sqlite',
    cpp: 'runtime-cpp',
    python: 'runtime-python',
    php: 'runtime-php',
    typescript: 'runtime-typescript',
    go: 'runtime-go',
    csharp: 'runtime-csharp',
    rust: 'runtime-rust'
};

/** Plugins page URL that opens Explore and highlights `pluginId`. */
export function exploreRuntimeUrl(pluginId: string): string {
    return `/plugins?tab=explore&highlight=${encodeURIComponent(pluginId)}`;
}
