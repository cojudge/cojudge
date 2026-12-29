### SQLite

```sql
SELECT 'Low Salary' AS category,count(*) AS accounts_count FROM Accounts WHERE income<20000 UNION ALL SELECT 'Average Salary',count(*) FROM Accounts WHERE income BETWEEN 20000 AND 50000 UNION ALL SELECT 'High Salary',count(*) FROM Accounts WHERE income>50000;
```
