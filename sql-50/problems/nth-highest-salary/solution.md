### SQLite

```sql
SELECT (SELECT DISTINCT salary FROM Employee ORDER BY salary DESC LIMIT 1 OFFSET (SELECT n-1 FROM Params)) AS NthHighestSalary;
```
