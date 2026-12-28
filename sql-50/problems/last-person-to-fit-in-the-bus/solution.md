### SQLite

```sql
SELECT person_name FROM (SELECT *,sum(weight) OVER (ORDER BY turn) total FROM Queue) WHERE total<=1000 ORDER BY turn DESC LIMIT 1;
```
