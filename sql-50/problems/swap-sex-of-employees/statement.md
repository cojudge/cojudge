Use one UPDATE to exchange f and m in Salary.sex while preserving every other field. The judge checks the resulting table.

### Schema

```sql
Salary(id INTEGER, name TEXT, sex TEXT, salary INTEGER)
```

Resulting table: `id`, `name`, `sex`, `salary`. Any row order is accepted. Use one SQLite statement.
