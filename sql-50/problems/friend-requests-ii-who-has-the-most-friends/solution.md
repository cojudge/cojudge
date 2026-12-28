### SQLite

```sql
SELECT id,count(*) AS num FROM (SELECT requester_id id FROM RequestAccepted UNION ALL SELECT accepter_id FROM RequestAccepted) GROUP BY id ORDER BY num DESC LIMIT 1;
```
