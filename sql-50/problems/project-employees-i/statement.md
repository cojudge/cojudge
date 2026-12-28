Calculate mean experience per project rounded to two decimals.

### Schema

```sql
Project(project_id INTEGER, employee_id INTEGER)
Employee(employee_id INTEGER, name TEXT, experience_years INTEGER)
```

Return columns: `project_id`, `average_years`. Any row order is accepted. Use one SQLite statement.
