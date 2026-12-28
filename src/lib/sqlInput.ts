/** Column names per table, in schema order. */
export type SqlTableColumns = Record<string, string[]>;
export type NamedSqlTable = { name: string; columns: string[]; rows: (string | null)[][] };

/** Turn a test case's JSON rows into named tables, or explain what does not fit the schema. */
export function parseSqlInput(raw: unknown, schema: SqlTableColumns): { tables: NamedSqlTable[] } | { error: string } {
	let value = raw;
	if (typeof raw === 'string') {
		try {
			value = JSON.parse(raw);
		} catch (error) {
			return { error: `This is not valid JSON yet. ${error instanceof Error ? error.message : ''}`.trim() };
		}
	}
	if (value === null || typeof value !== 'object' || Array.isArray(value)) {
		return { error: 'Expected an object with one list of rows per table.' };
	}
	const input = value as Record<string, unknown>;
	const unknown = Object.keys(input).find((name) => !Object.hasOwn(schema, name));
	if (unknown !== undefined) return { error: `"${unknown}" is not a table in this problem.` };

	const tables: NamedSqlTable[] = [];
	for (const [name, columns] of Object.entries(schema)) {
		const rows = Object.hasOwn(input, name) ? input[name] : undefined;
		if (!Array.isArray(rows)) return { error: `"${name}" needs a list of rows.` };
		const bad = rows.findIndex((row) => !Array.isArray(row) || row.length !== columns.length);
		if (bad !== -1) {
			return { error: `"${name}" row ${bad + 1} needs ${columns.length} values: ${columns.join(', ')}.` };
		}
		tables.push({
			name,
			columns,
			rows: (rows as unknown[][]).map((row) =>
				row.map((cell) => (cell === null ? null : typeof cell === 'object' ? JSON.stringify(cell) : String(cell)))
			)
		});
	}
	return { tables };
}
