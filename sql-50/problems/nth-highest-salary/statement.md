The single row of Params supplies a positive N. Return the Nth largest distinct salary, or NULL when fewer than N exist. Use a query instead of a stored function.

### Schema

```sql
Employee(id INTEGER, salary INTEGER)
Params(n INTEGER)
```

Return columns: `NthHighestSalary`. Any row order is accepted. Use one SQLite statement.
