### SQLite

```sql
SELECT d.name AS Department,e.name AS Employee,salary FROM (SELECT *,dense_rank() OVER (PARTITION BY departmentId ORDER BY salary DESC) AS pos FROM Employee) e JOIN Department d ON d.id=e.departmentId WHERE pos<=3;
```
