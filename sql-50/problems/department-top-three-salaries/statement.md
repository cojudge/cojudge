In each department include all employees among its highest 3 distinct salary level(s), including ties.

### Schema

```sql
Employee(id INTEGER, name TEXT, salary INTEGER, departmentId INTEGER)
Department(id INTEGER, name TEXT)
```

Return columns: `Department`, `Employee`, `salary`. Any row order is accepted. Use one SQLite statement.
