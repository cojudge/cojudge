### SQLite

```sql
SELECT email AS Email FROM Person GROUP BY email HAVING count(*)>1;
```
