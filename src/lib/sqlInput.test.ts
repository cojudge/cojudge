import { describe, expect, it } from 'vitest';
import { parseSqlInput } from './sqlInput';

const schema = { Person: ['id', 'name'], Address: ['id', 'city'] };

describe('parseSqlInput', () => {
	it('names tables and columns in schema order and keeps NULLs', () => {
		expect(parseSqlInput('{"Address": [], "Person": [[1, null], [2, "NULL"]]}', schema)).toEqual({
			tables: [
				{ name: 'Person', columns: ['id', 'name'], rows: [['1', null], ['2', 'NULL']] },
				{ name: 'Address', columns: ['id', 'city'], rows: [] }
			]
		});
	});

	it.each([
		['{"Person": [', 'not valid JSON'],
		['[]', 'Expected an object'],
		['{"Person": []}', '"Address" needs a list of rows'],
		['{"Person": [], "Address": [], "Other": []}', '"Other" is not a table'],
		['{"Person": [[1, "a"], [2]], "Address": []}', '"Person" row 2 needs 2 values: id, name']
	])('explains %s', (raw, message) => {
		expect(parseSqlInput(raw, schema)).toEqual({ error: expect.stringContaining(message) });
	});
});
