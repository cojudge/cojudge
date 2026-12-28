### SQLite

```sql
SELECT max(num) AS num FROM (SELECT num FROM MyNumbers GROUP BY num HAVING count(*)=1);
```
