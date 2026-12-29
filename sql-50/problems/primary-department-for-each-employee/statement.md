Report each employee with their primary department. Employees who belong to only one department report that department.

### Schema

```sql
Employee(employee_id INTEGER, department_id INTEGER, primary_flag TEXT)
```

Return columns: `employee_id`, `department_id`. Any row order is accepted. Use one SQLite statement.
