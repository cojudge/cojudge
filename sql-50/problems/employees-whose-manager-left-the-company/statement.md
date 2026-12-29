Find employees earning strictly less than 30000 whose manager has left the company (their manager ID has no row in Employees). Order by employee ID.

### Schema

```sql
Employees(employee_id INTEGER, name TEXT, manager_id INTEGER, salary INTEGER)
```

Return columns: `employee_id`. Row order matters. Use one SQLite statement.
