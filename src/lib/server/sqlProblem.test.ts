import { describe, expect, it, vi } from 'vitest';
import { judgeSql, sqliteAvailable } from './sqlProblem';

vi.mock('./contentPaths', () => ({
    resolveProblemFile: (slug: string, file: string) => `sql-50/problems/${slug}/${file}`,
}));

describe('SQLite judging', () => {
    it('detects a missing interpreter and recovers when it becomes available', async () => {
        vi.stubEnv('PATH', '');
        vi.stubEnv('COJUDGE_PLUGINS_DIR', '/nonexistent');
        try {
            expect(await sqliteAvailable()).toBe(false);
        } finally {
            vi.unstubAllEnvs();
        }
        expect(await sqliteAvailable()).toBe(true);
    });

    it('keeps duplicates and NULLs but ignores unordered row order', async () => {
        const cases = [{ tables: { Customer: [[1, 'Z', null], [2, 'A', 1], [3, 'A', 1]] } }];
        const run = (code: string) => judgeSql('find-customer-referee', 'sql', code, cases);
        expect((await run('SELECT name FROM Customer ORDER BY name'))[0].isCorrect).toBe(true);
        expect((await run('SELECT DISTINCT name FROM Customer'))[0].isCorrect).toBe(false);
        expect((await run('SELECT name FROM Customer WHERE referee_id <> 2'))[0].isCorrect).toBe(false);
    });

    it('checks ordering and aliases', async () => {
        const run = (code: string) => judgeSql('article-views-i', 'sql', code);
        expect((await run('SELECT 4 AS id UNION ALL SELECT 1'))[0].isCorrect).toBe(false);
        expect((await run('SELECT 1 AS wrong UNION ALL SELECT 4'))[0].isCorrect).toBe(false);
    });

    it.each(['DELETE FROM Person', 'PRAGMA database_list', "ATTACH ':memory:' AS other", 'SELECT 1; SELECT 2'])('rejects %s', async code => {
        const [result] = await judgeSql('combine-two-tables', 'sql', code);
        expect(result.error).toBeTruthy();
    });

    it('checks mutations against a fresh table per case', async () => {
        const run = (code: string) => judgeSql('swap-sex-of-employees', 'sql', code);
        expect((await run("UPDATE Salary SET sex=CASE sex WHEN 'm' THEN 'f' ELSE 'm' END")).every(row => row.isCorrect)).toBe(true);
        expect((await run('DELETE FROM Salary'))[0].error).toBeTruthy();
    });

    it('returns result tables that keep NULLs, separators and large integers intact', async () => {
        const [result] = await judgeSql('combine-two-tables', 'sql',
            "SELECT NULL AS a, 'NULL' AS b, 'x | y' AS c, 9007199254740993 AS d");
        expect(result.outputTable).toEqual({ columns: ['a', 'b', 'c', 'd'], rows: [[null, 'NULL', 'x | y', '9007199254740993']] });
        expect(result.correctTable?.columns).toEqual(['firstName', 'lastName', 'city', 'state']);

        const [empty] = await judgeSql('combine-two-tables', 'sql', 'SELECT 1 AS a WHERE 0');
        expect(empty.outputTable).toEqual({ columns: ['a'], rows: [] });

        const [failed] = await judgeSql('combine-two-tables', 'sql', 'SELEC 1');
        expect(failed.outputTable).toBeNull();
    });

    it('names input tables and columns, and leaves out input that does not fit the schema', async () => {
        const run = async (tables: unknown) => (await judgeSql('combine-two-tables', 'sql', 'SELEC 1', [{ tables }]))[0];
        const valid = await run('{"Person": [[1, "Fox", null]], "Address": []}');
        expect(valid.inputTables).toEqual([
            { name: 'Person', columns: ['personId', 'lastName', 'firstName'], rows: [['1', 'Fox', null]] },
            { name: 'Address', columns: ['addressId', 'personId', 'city', 'state'], rows: [] }
        ]);
        for (const bad of ['not json', '{"Person": []}', '{"Person": [[1]], "Address": []}']) {
            const result = await run(bad);
            expect(result.error).toBeTruthy();
            expect(result.inputTables).toBeNull();
        }
    });
});
