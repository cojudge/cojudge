import json
import re
import sqlite3
import sys
from collections import Counter
from contextlib import closing


def identifier(name):
    if not re.fullmatch(r'[A-Za-z_]\w*', name):
        raise ValueError('Invalid table or column name')
    return f'"{name}"'


def execute(spec, tables, query):
    with closing(sqlite3.connect(':memory:')) as database:
        database.execute('pragma temp_store=memory')
        database.execute('pragma hard_heap_limit=33554432')
        database.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, 100000)
        database.setlimit(sqlite3.SQLITE_LIMIT_SQL_LENGTH, 50000)
        database.setlimit(sqlite3.SQLITE_LIMIT_COLUMN, 100)
        database.setlimit(sqlite3.SQLITE_LIMIT_ATTACHED, 0)
        database.set_progress_handler(lambda: True, 2000000)
        if set(tables) != set(spec['schema']):
            raise ValueError('Provide rows for every table in the schema')
        for name, columns in spec['schema'].items():
            fields = ','.join(identifier(key) + ' ' + {'i': 'integer', 's': 'text', 'r': 'real'}[kind]
                              for key, kind in columns.items())
            table = identifier(name)
            database.execute(f'create table {table} ({fields})')
            marks = ','.join('?' for key in columns)
            database.executemany(f'insert into {table} values ({marks})', tables[name])
        mutation = spec.get('mutation')
        allowed = {sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_RECURSIVE}

        def authorize(action, name, detail, source, trigger):
            if action in allowed or (action == sqlite3.SQLITE_FUNCTION and detail not in ('load_extension', 'writefile', 'readfile')):
                return sqlite3.SQLITE_OK
            if mutation and name == mutation['table'] and action == {'delete': sqlite3.SQLITE_DELETE, 'update': sqlite3.SQLITE_UPDATE}[mutation['op']]:
                return sqlite3.SQLITE_OK
            return sqlite3.SQLITE_DENY

        database.set_authorizer(authorize)
        cursor = database.execute(query)
        if mutation:
            if cursor.rowcount < 0:
                raise ValueError('Expected a ' + mutation['op'].upper() + ' statement')
            cursor = database.execute('select * from ' + identifier(mutation['table']))
        if not cursor.description:
            raise ValueError('Expected a query returning rows')
        columns = [field[0] for field in cursor.description]
        rows = []
        size = sum(map(len, columns))
        for row in cursor:
            size += len(json.dumps(row))
            if size > 50000 or len(rows) >= 1000:
                raise ValueError('Result too large')
            rows.append(row)
        return columns, rows


def display(result):
    columns, rows = result
    return '\n'.join(' | '.join('NULL' if cell is None else str(cell) for cell in row) for row in [columns, *rows])


def table(result):
    # Text cells: JavaScript would round integers above 2**53.
    columns, rows = result
    return dict(columns=columns, rows=[[None if cell is None else str(cell) for cell in row] for row in rows])


def grade(spec, case):
    raw = case['tables']
    result = dict(tables=raw if isinstance(raw, str) else json.dumps(raw), logs='', error=None,
                  isCorrect=False, correctAnswer='', output=None, outputTable=None, correctTable=None, inputTables=None)
    try:
        tables = json.loads(raw) if isinstance(raw, str) else raw
        if spec['custom']:
            expected = execute(spec, tables, spec['reference'])
        else:
            expected = spec['columns'], list(map(tuple, case['expected']))
        # Custom rows were checked against the schema by the reference query above.
        result['inputTables'] = [dict(name=name, **table((list(columns), tables[name])))
                                 for name, columns in spec['schema'].items()]
        result['correctAnswer'] = display(expected)
        result['correctTable'] = table(expected)
        actual = execute(spec, tables, spec['code'])
        result['output'] = display(actual)
        result['outputTable'] = table(actual)
        normalize = list if spec.get('ordered') else Counter
        result['isCorrect'] = ([key.lower() for key in actual[0]] == [key.lower() for key in expected[0]]
                               and normalize(actual[1]) == normalize(expected[1]))
    except (ValueError, TypeError, KeyError, OverflowError, sqlite3.Error) as error:
        result['error'] = str(error)
    return result


if __name__ == '__main__':
    problem = json.load(sys.stdin)
    print(json.dumps([grade(problem, case) for case in problem['tests']]))
