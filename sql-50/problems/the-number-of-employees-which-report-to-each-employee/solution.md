### SQLite

```sql
SELECT e.employee_id,e.name,count(r.employee_id) AS reports_count,round(avg(r.age)) AS average_age FROM Employees e JOIN Employees r ON r.reports_to=e.employee_id GROUP BY e.employee_id ORDER BY e.employee_id;
```
