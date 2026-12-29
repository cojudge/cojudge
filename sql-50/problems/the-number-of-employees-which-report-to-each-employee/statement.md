Report every manager with at least one direct report: their direct report count and the average age of those reports, rounded to the nearest integer. Order by employee ID.

### Schema

```sql
Employees(employee_id INTEGER, name TEXT, reports_to INTEGER, age INTEGER)
```

Return columns: `employee_id`, `name`, `reports_count`, `average_age`. Row order matters. Use one SQLite statement.
