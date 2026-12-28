Use DELETE on Person to keep only the smallest ID per email. The judge checks the remaining table.

### Schema

```sql
Person(id INTEGER, email TEXT)
```

Resulting table: `id`, `email`. Any row order is accepted. Use one SQLite statement.
