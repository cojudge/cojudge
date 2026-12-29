export type Engine = 'plugin' | 'docker';
export type RuntimeRow = {
    language: string;
    plugin: boolean;
    docker: boolean;
    unavailable: boolean;
    selected: Engine | null;
};

export const languageNames: Record<string, string> = {
    java: 'Java', sql: 'SQL', cpp: 'C++', python: 'Python', php: 'PHP',
    typescript: 'TypeScript', go: 'Go', csharp: 'C#', rust: 'Rust'
};

export function runtimeSelection(rows: RuntimeRow[]) {
    return rows.map(row => row.selected ?? '-').join(',');
}
