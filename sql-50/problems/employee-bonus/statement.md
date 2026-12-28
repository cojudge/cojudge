Include staff with no bonus record or a bonus strictly below 1000.

### Schema

```sql
Employee(empId INTEGER, name TEXT, supervisor INTEGER, salary INTEGER)
Bonus(empId INTEGER, bonus INTEGER)
```

Return columns: `name`, `bonus`. Any row order is accepted. Use one SQLite statement.
